use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use reqwest::{Method, StatusCode, header::HeaderMap};
use secrecy::{ExposeSecret, SecretString};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use zis_model::{GITHUB_HOST, RateBudget};

use crate::error::{GhError, GhResult, GqlError, now_ms};

#[derive(Debug, Clone)]
pub struct Host {
    pub name: String,
    pub api: String,
    pub graphql: String,
    pub web: String,
    pub uploads: Option<String>,
}

impl Host {
    pub fn new(name: &str) -> Self {
        let name =
            name.trim().trim_start_matches("https://").trim_start_matches("http://").trim_end_matches('/');
        let name = if name.is_empty() { GITHUB_HOST } else { name };
        if name == GITHUB_HOST || name == "api.github.com" {
            Host {
                name: GITHUB_HOST.into(),
                api: "https://api.github.com".into(),
                graphql: "https://api.github.com/graphql".into(),
                web: "https://github.com".into(),
                uploads: Some("https://uploads.github.com".into()),
            }
        } else if let Some(sub) = name.strip_suffix(".ghe.com") {
            let sub = sub.trim_start_matches("api.");
            Host {
                name: format!("{sub}.ghe.com"),
                api: format!("https://api.{sub}.ghe.com"),
                graphql: format!("https://api.{sub}.ghe.com/graphql"),
                web: format!("https://{sub}.ghe.com"),
                uploads: Some(format!("https://uploads.{sub}.ghe.com")),
            }
        } else {
            Host {
                name: name.to_string(),
                api: format!("https://{name}/api/v3"),
                graphql: format!("https://{name}/api/graphql"),
                web: format!("https://{name}"),
                uploads: None,
            }
        }
    }

    pub fn custom(name: &str, api: &str, graphql: &str, web: &str) -> Self {
        Host {
            name: name.into(),
            api: api.into(),
            graphql: graphql.into(),
            web: web.into(),
            uploads: Some(api.into()),
        }
    }

    pub fn is_dotcom(&self) -> bool {
        self.name == GITHUB_HOST
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Priority {
    Interactive,
    Mutation,
    Signals,
    Sync,
    Reconcile,
    Hydrate,
    Backfill,
}

impl Priority {
    fn floor(self) -> f64 {
        match self {
            Priority::Interactive | Priority::Mutation => 0.0,
            Priority::Signals => 0.02,
            Priority::Sync => 0.10,
            Priority::Reconcile => 0.25,
            Priority::Hydrate => 0.35,
            Priority::Backfill => 0.50,
        }
    }
}

#[derive(Debug, Default)]
struct GovState {
    remaining: Option<i64>,
    limit: Option<i64>,
    reset_at: Option<i64>,
    cooldown_until: i64,
    strikes: u32,
    last_mutation: i64,
}

#[derive(Debug)]
pub struct Governor {
    state: Mutex<GovState>,
    queries: Semaphore,
    mutations: tokio::sync::Mutex<()>,
}

impl Default for Governor {
    fn default() -> Self {
        Governor {
            state: Mutex::new(GovState::default()),
            queries: Semaphore::new(2),
            mutations: tokio::sync::Mutex::new(()),
        }
    }
}

impl Governor {
    pub fn budget(&self) -> Option<RateBudget> {
        let s = self.state.lock().ok()?;
        Some(RateBudget { remaining: s.remaining?, limit: s.limit?, reset_at: s.reset_at? })
    }

    fn check(&self, p: Priority, est: i64) -> GhResult<()> {
        let s = self.state.lock().map_err(|_| GhError::Cancelled)?;
        let now = now_ms();
        if s.cooldown_until > now && p > Priority::Mutation {
            return Err(GhError::Deferred { until: s.cooldown_until });
        }
        if let (Some(remaining), Some(limit), Some(reset)) = (s.remaining, s.limit, s.reset_at)
            && reset > now
        {
            let floor = (limit as f64 * p.floor()) as i64;
            if remaining - est <= floor {
                return if remaining <= 0 {
                    Err(GhError::RateLimited { reset_at: reset })
                } else {
                    Err(GhError::Deferred { until: reset })
                };
            }
        }
        Ok(())
    }

    fn cooldown(&self) -> i64 {
        self.state.lock().map(|s| s.cooldown_until).unwrap_or(0)
    }

    fn record(&self, remaining: Option<i64>, limit: Option<i64>, reset_at: Option<i64>) {
        if let Ok(mut s) = self.state.lock() {
            if remaining.is_some() {
                s.remaining = remaining;
            }
            if limit.is_some() {
                s.limit = limit;
            }
            if reset_at.is_some() {
                s.reset_at = reset_at;
            }
            s.strikes = 0;
        }
    }

    fn penalize(&self, retry_after_ms: Option<u64>) -> u64 {
        let mut s = self.state.lock().expect("governor lock");
        s.strikes = (s.strikes + 1).min(6);
        let wait = retry_after_ms.unwrap_or(60_000 * 2u64.pow(s.strikes - 1)).min(15 * 60_000);
        s.cooldown_until = now_ms() + wait as i64;
        wait
    }
}

#[derive(Debug, Clone)]
pub struct GqlResponse<T> {
    pub data: Option<T>,
    pub errors: Vec<GqlError>,
}

#[derive(Debug, Clone)]
pub struct RestResponse<T> {
    pub body: Option<T>,
    pub status: u16,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub poll_interval: Option<i64>,
    pub link_next: Option<String>,
    pub scopes: Option<Vec<String>>,
}

#[derive(Clone)]
pub struct GithubClient {
    http: reqwest::Client,
    pub host: Arc<Host>,
    token: Arc<SecretString>,
    pub governor: Arc<Governor>,
    pub caps: Arc<Mutex<Caps>>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Caps {
    pub probed: bool,
    pub sub_issues: bool,
    pub issue_types: bool,
    pub closable: bool,
}

impl Caps {
    pub fn modern() -> Self {
        Caps { probed: true, sub_issues: true, issue_types: true, closable: true }
    }
}

pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("ZIssueSweep/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(45))
        .connect_timeout(Duration::from_secs(15))
        .build()
        .expect("http client")
}

fn header_i64(h: &HeaderMap, name: &str) -> Option<i64> {
    h.get(name)?.to_str().ok()?.parse().ok()
}

fn header_str(h: &HeaderMap, name: &str) -> Option<String> {
    h.get(name)?.to_str().ok().map(str::to_string)
}

fn next_link(h: &HeaderMap) -> Option<String> {
    let link = header_str(h, "link")?;
    link.split(',').find_map(|part| {
        let mut pieces = part.split(';');
        let url = pieces.next()?.trim().trim_start_matches('<').trim_end_matches('>');
        pieces.any(|p| p.trim() == r#"rel="next""#).then(|| url.to_string())
    })
}

impl GithubClient {
    pub fn new(http: reqwest::Client, host: Host, token: SecretString) -> Self {
        let caps = if host.is_dotcom() { Caps::modern() } else { Caps::default() };
        GithubClient {
            http,
            host: Arc::new(host),
            token: Arc::new(token),
            governor: Arc::new(Governor::default()),
            caps: Arc::new(Mutex::new(caps)),
        }
    }

    pub fn caps(&self) -> Caps {
        self.caps.lock().map(|c| *c).unwrap_or_default()
    }

    fn apply_headers(&self, req: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let req = req
            .bearer_auth(self.token.expose_secret())
            .header("X-GitHub-Api-Version", "2022-11-28")
            .header("GraphQL-Features", "sub_issues,issue_types");
        if self.host.is_dotcom() { req.header("X-Github-Next-Global-ID", "1") } else { req }
    }

    fn observe(&self, headers: &HeaderMap) {
        let remaining = header_i64(headers, "x-ratelimit-remaining");
        let limit = header_i64(headers, "x-ratelimit-limit");
        let reset = header_i64(headers, "x-ratelimit-reset").map(|s| s * 1000);
        let resource = header_str(headers, "x-ratelimit-resource");
        if resource.as_deref().is_none_or(|r| r == "graphql") {
            self.governor.record(remaining, limit, reset);
        }
    }

    async fn classify(&self, status: StatusCode, headers: &HeaderMap, body: &str) -> GhError {
        let message = serde_json::from_str::<Value>(body)
            .ok()
            .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(str::to_string))
            .unwrap_or_else(|| body.chars().take(200).collect());
        match status.as_u16() {
            401 => GhError::Unauthorized,
            403 | 429 => {
                if let Some(after) = header_i64(headers, "retry-after") {
                    let wait = self.governor.penalize(Some(after as u64 * 1000));
                    return GhError::Secondary { retry_after_ms: wait };
                }
                if header_i64(headers, "x-ratelimit-remaining") == Some(0) {
                    let reset = header_i64(headers, "x-ratelimit-reset")
                        .map(|s| s * 1000)
                        .unwrap_or(now_ms() + 60_000);
                    self.governor.record(Some(0), None, Some(reset));
                    return GhError::RateLimited { reset_at: reset };
                }
                if message.to_lowercase().contains("secondary rate limit") || status.as_u16() == 429 {
                    let wait = self.governor.penalize(None);
                    return GhError::Secondary { retry_after_ms: wait };
                }
                let sso = header_str(headers, "x-github-sso")
                    .and_then(|v| v.split("url=").nth(1).map(|u| u.trim().to_string()));
                GhError::Forbidden { message, sso_url: sso }
            }
            404 | 410 => GhError::NotFound(message),
            422 => GhError::Validation(message),
            code => GhError::Server(code, message),
        }
    }

    async fn wait_for_cooldown(&self, cancel: &CancellationToken) -> GhResult<()> {
        let until = self.governor.cooldown();
        let now = now_ms();
        if until > now {
            tokio::select! {
                _ = cancel.cancelled() => return Err(GhError::Cancelled),
                _ = tokio::time::sleep(Duration::from_millis((until - now) as u64)) => {}
            }
        }
        Ok(())
    }

    pub async fn graphql<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Value,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<GqlResponse<T>> {
        let is_mutation = query.trim_start().starts_with("mutation");
        self.governor.check(priority, if is_mutation { 1 } else { 5 })?;
        let _mutation_guard = if is_mutation {
            let guard = self.governor.mutations.lock().await;
            let wait = self.governor.state.lock().map(|s| s.last_mutation + 1000 - now_ms()).unwrap_or(0);
            if wait > 0 {
                tokio::time::sleep(Duration::from_millis(wait as u64)).await;
            }
            Some(guard)
        } else {
            None
        };
        let _permit = if is_mutation {
            None
        } else {
            Some(self.governor.queries.acquire().await.map_err(|_| GhError::Cancelled)?)
        };
        let body = json!({ "query": query, "variables": variables });
        let mut attempt = 0u32;
        loop {
            if priority > Priority::Mutation {
                self.wait_for_cooldown(cancel).await?;
            }
            let req = self.apply_headers(self.http.post(&self.host.graphql)).json(&body);
            let sent = tokio::select! {
                _ = cancel.cancelled() => return Err(GhError::Cancelled),
                r = req.send() => r,
            };
            if is_mutation && let Ok(mut s) = self.governor.state.lock() {
                s.last_mutation = now_ms();
            }
            let resp = match sent {
                Ok(r) => r,
                Err(e) if is_mutation => {
                    return Err(if e.is_timeout() {
                        GhError::Timeout { maybe_applied: true }
                    } else if e.is_connect() {
                        GhError::Network(e.to_string())
                    } else {
                        GhError::Timeout { maybe_applied: true }
                    });
                }
                Err(e) if (e.is_timeout() || e.is_connect()) && attempt < 3 => {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(600 * 2u64.pow(attempt))).await;
                    continue;
                }
                Err(e) => {
                    return Err(if e.is_timeout() {
                        GhError::Timeout { maybe_applied: false }
                    } else {
                        GhError::Network(e.to_string())
                    });
                }
            };
            let status = resp.status();
            let headers = resp.headers().clone();
            self.observe(&headers);
            let text = resp.text().await.map_err(|e| GhError::Network(e.to_string()))?;
            if !status.is_success() {
                let err = self.classify(status, &headers, &text).await;
                if !is_mutation && matches!(err, GhError::Server(502..=504, _)) && attempt < 3 {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(800 * 2u64.pow(attempt))).await;
                    continue;
                }
                return Err(err);
            }
            #[derive(serde::Deserialize)]
            struct Envelope {
                data: Option<Value>,
                #[serde(default)]
                errors: Vec<GqlError>,
            }
            let env: Envelope = serde_json::from_str(&text).map_err(|e| GhError::Decode(e.to_string()))?;
            if let Some(rate) = env.data.as_ref().and_then(|d| d.get("rateLimit")) {
                let reset = rate.get("resetAt").and_then(|v| v.as_str()).and_then(crate::types::ts);
                self.governor.record(
                    rate.get("remaining").and_then(Value::as_i64),
                    rate.get("limit").and_then(Value::as_i64),
                    reset,
                );
            }
            if let Some(limited) = env.errors.iter().find(|e| e.kind.as_deref() == Some("RATE_LIMITED")) {
                let _ = limited;
                let reset = self.governor.budget().map(|b| b.reset_at).unwrap_or(now_ms() + 60_000);
                return Err(GhError::RateLimited { reset_at: reset });
            }
            if env.data.is_none() || env.data.as_ref().is_some_and(Value::is_null) {
                if env.errors.iter().any(|e| e.kind.as_deref() == Some("NOT_FOUND")) && env.errors.len() == 1
                {
                    return Err(GhError::NotFound(env.errors[0].message.clone()));
                }
                return Err(GhError::GraphQl(env.errors));
            }
            let data = env
                .data
                .map(serde_json::from_value::<T>)
                .transpose()
                .map_err(|e| GhError::Decode(e.to_string()))?;
            return Ok(GqlResponse { data, errors: env.errors });
        }
    }

    pub async fn gql_data<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Value,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<T> {
        let resp = self.graphql::<T>(query, variables, priority, cancel).await?;
        match resp.data {
            Some(d) if resp.errors.is_empty() || !query.trim_start().starts_with("mutation") => Ok(d),
            _ => Err(GhError::GraphQl(resp.errors)),
        }
    }

    pub(crate) async fn upload<T: DeserializeOwned>(
        &self,
        url: reqwest::Url,
        bytes: Vec<u8>,
        timeout: Duration,
        cancel: &CancellationToken,
    ) -> GhResult<T> {
        let req = self
            .apply_headers(self.http.post(url))
            .header("Accept", "application/vnd.github+json")
            .header("Content-Type", "application/octet-stream")
            .timeout(timeout)
            .body(bytes);
        let resp = tokio::select! {
            _ = cancel.cancelled() => return Err(GhError::Cancelled),
            r = req.send() => r,
        }
        .map_err(|e| {
            if e.is_timeout() {
                GhError::Timeout { maybe_applied: false }
            } else {
                GhError::Network(e.to_string())
            }
        })?;
        let status = resp.status();
        let headers = resp.headers().clone();
        let text = resp.text().await.map_err(|e| GhError::Network(e.to_string()))?;
        if !status.is_success() {
            return Err(self.classify(status, &headers, &text).await);
        }
        serde_json::from_str(&text).map_err(|e| GhError::Decode(e.to_string()))
    }

    pub async fn rest<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        accept: Option<&str>,
        if_modified_since: Option<&str>,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<RestResponse<T>> {
        let is_write = method != Method::GET;
        self.governor.check(priority, 1)?;
        let url =
            if path.starts_with("http") { path.to_string() } else { format!("{}{}", self.host.api, path) };
        let mut attempt = 0;
        loop {
            let mut req = self.apply_headers(self.http.request(method.clone(), &url));
            req = req.header("Accept", accept.unwrap_or("application/vnd.github+json"));
            if let Some(ims) = if_modified_since {
                req = req.header("If-Modified-Since", ims);
            }
            if let Some(b) = &body {
                req = req.json(b);
            }
            let sent = tokio::select! {
                _ = cancel.cancelled() => return Err(GhError::Cancelled),
                r = req.send() => r,
            };
            let resp = match sent {
                Ok(r) => r,
                Err(e) if is_write => {
                    return Err(if e.is_connect() {
                        GhError::Network(e.to_string())
                    } else {
                        GhError::Timeout { maybe_applied: true }
                    });
                }
                Err(e) if attempt < 3 && (e.is_timeout() || e.is_connect()) => {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(600 * 2u64.pow(attempt))).await;
                    continue;
                }
                Err(e) => return Err(GhError::Network(e.to_string())),
            };
            let status = resp.status();
            let headers = resp.headers().clone();
            self.observe(&headers);
            let meta = |body: Option<T>| RestResponse {
                body,
                status: status.as_u16(),
                etag: header_str(&headers, "etag"),
                last_modified: header_str(&headers, "last-modified"),
                poll_interval: header_i64(&headers, "x-poll-interval"),
                link_next: next_link(&headers),
                scopes: header_str(&headers, "x-oauth-scopes")
                    .map(|s| s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect()),
            };
            if status == StatusCode::NOT_MODIFIED || status == StatusCode::NO_CONTENT {
                return Ok(meta(None));
            }
            let text = resp.text().await.map_err(|e| GhError::Network(e.to_string()))?;
            if !status.is_success() {
                let err = self.classify(status, &headers, &text).await;
                if !is_write && matches!(err, GhError::Server(502..=504, _)) && attempt < 3 {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(800 * 2u64.pow(attempt))).await;
                    continue;
                }
                return Err(err);
            }
            if text.trim().is_empty() {
                return Ok(meta(None));
            }
            let parsed = if accept.is_some_and(|a| a.contains("html") || a.contains("diff")) {
                serde_json::from_value(Value::String(text)).map_err(|e| GhError::Decode(e.to_string()))?
            } else {
                serde_json::from_str(&text).map_err(|e| GhError::Decode(e.to_string()))?
            };
            return Ok(meta(Some(parsed)));
        }
    }
}
