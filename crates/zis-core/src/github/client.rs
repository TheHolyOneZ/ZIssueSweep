use std::time::Duration;

use reqwest::{Client, Method, Response, StatusCode, header};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::error::{Error, Result};

const USER_AGENT: &str = concat!("ZIssueSweep/", env!("CARGO_PKG_VERSION"));
const MAX_ATTEMPTS: u32 = 4;
const MAX_WAIT_SECS: u64 = 60;

#[derive(Debug, Clone, Deserialize)]
pub struct GqlError {
    pub message: String,
    #[serde(rename = "type")]
    pub kind: Option<String>,
    #[serde(default)]
    pub path: Vec<Value>,
}

impl GqlError {
    pub fn alias(&self) -> Option<&str> {
        self.path.first().and_then(Value::as_str)
    }
}

#[derive(Deserialize)]
struct GqlEnvelope<T> {
    data: Option<T>,
    #[serde(default)]
    errors: Vec<GqlError>,
}

#[derive(Clone)]
pub struct GitHub {
    http: Client,
    token: String,
    rest_url: String,
    graphql_url: String,
}

impl std::fmt::Debug for GitHub {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GitHub").field("rest_url", &self.rest_url).finish_non_exhaustive()
    }
}

impl GitHub {
    pub fn new(token: impl Into<String>) -> Result<Self> {
        Self::with_endpoints(token, "https://api.github.com", "https://api.github.com/graphql")
    }

    pub fn with_endpoints(
        token: impl Into<String>,
        rest_url: impl Into<String>,
        graphql_url: impl Into<String>,
    ) -> Result<Self> {
        let http = Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(45))
            .connect_timeout(Duration::from_secs(15))
            .build()?;
        Ok(Self {
            http,
            token: token.into(),
            rest_url: rest_url.into().trim_end_matches('/').to_string(),
            graphql_url: graphql_url.into(),
        })
    }

    pub async fn graphql_partial<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Value,
    ) -> Result<(Option<T>, Vec<GqlError>)> {
        let body = json!({ "query": query, "variables": variables });
        let response = self.execute(Method::POST, &self.graphql_url, Some(&body), false).await?;
        let envelope: GqlEnvelope<T> = response.json().await?;
        if let Some(limited) = envelope
            .errors
            .iter()
            .find(|e| e.kind.as_deref() == Some("RATE_LIMITED"))
        {
            return Err(Error::RateLimited { reset_at: limited.message.clone() });
        }
        Ok((envelope.data, envelope.errors))
    }

    pub async fn graphql<T: DeserializeOwned>(&self, query: &str, variables: Value) -> Result<T> {
        let (data, errors) = self.graphql_partial::<T>(query, variables).await?;
        if !errors.is_empty() {
            if errors.iter().any(|e| e.kind.as_deref() == Some("NOT_FOUND")) && data.is_none() {
                return Err(Error::NotFound(errors[0].message.clone()));
            }
            return Err(Error::GraphQl(errors.into_iter().map(|e| e.message).collect()));
        }
        data.ok_or_else(|| Error::Other("GitHub returned no data".into()))
    }

    pub async fn rest<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<T> {
        let url = format!("{}{}", self.rest_url, path);
        let response = self.execute(method, &url, body, false).await?;
        Ok(response.json().await?)
    }

    pub async fn rest_empty(&self, method: Method, path: &str, body: Option<&Value>) -> Result<()> {
        let url = format!("{}{}", self.rest_url, path);
        self.execute(method, &url, body, false).await?;
        Ok(())
    }

    pub async fn render_markdown(&self, text: &str, context: Option<&str>) -> Result<String> {
        let url = format!("{}/markdown", self.rest_url);
        let mut body = json!({ "text": text, "mode": "gfm" });
        if let Some(context) = context {
            body["context"] = Value::String(context.to_string());
        }
        let response = self.execute(Method::POST, &url, Some(&body), true).await?;
        Ok(response.text().await?)
    }

    async fn execute(
        &self,
        method: Method,
        url: &str,
        body: Option<&Value>,
        accept_html: bool,
    ) -> Result<Response> {
        let mut attempt = 0;
        loop {
            attempt += 1;
            let mut request = self
                .http
                .request(method.clone(), url)
                .bearer_auth(&self.token)
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header(
                    header::ACCEPT,
                    if accept_html { "text/html" } else { "application/vnd.github+json" },
                );
            if let Some(body) = body {
                request = request.json(body);
            }
            let response = match request.send().await {
                Ok(response) => response,
                Err(err) if attempt < MAX_ATTEMPTS && (err.is_timeout() || err.is_connect()) => {
                    backoff(attempt).await;
                    continue;
                }
                Err(err) => return Err(err.into()),
            };
            let status = response.status();
            if status.is_success() {
                return Ok(response);
            }
            match classify(status, &response) {
                Outcome::Unauthorized => return Err(Error::Unauthorized),
                Outcome::Wait(secs) if attempt < MAX_ATTEMPTS => {
                    tokio::time::sleep(Duration::from_secs(secs.min(MAX_WAIT_SECS))).await;
                    continue;
                }
                Outcome::Retry if attempt < MAX_ATTEMPTS => {
                    backoff(attempt).await;
                    continue;
                }
                Outcome::Exhausted(reset_at) => return Err(Error::RateLimited { reset_at }),
                _ => {}
            }
            let text = response.text().await.unwrap_or_default();
            let message = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string))
                .unwrap_or(text);
            if message.to_lowercase().contains("secondary rate limit") && attempt < MAX_ATTEMPTS {
                tokio::time::sleep(Duration::from_secs(20 * u64::from(attempt))).await;
                continue;
            }
            return Err(Error::Status { status: status.as_u16(), message });
        }
    }
}

enum Outcome {
    Unauthorized,
    Wait(u64),
    Retry,
    Exhausted(String),
    Fail,
}

fn classify(status: StatusCode, response: &Response) -> Outcome {
    let headers = response.headers();
    let get = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
    match status {
        StatusCode::UNAUTHORIZED => Outcome::Unauthorized,
        StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            if let Some(secs) = get("retry-after").and_then(|v| v.parse::<u64>().ok()) {
                return Outcome::Wait(secs.max(1));
            }
            if get("x-ratelimit-remaining").as_deref() == Some("0") {
                let reset = get("x-ratelimit-reset")
                    .and_then(|v| v.parse::<i64>().ok())
                    .and_then(|ts| chrono::DateTime::from_timestamp(ts, 0))
                    .map(|dt| dt.to_rfc3339())
                    .unwrap_or_default();
                return Outcome::Exhausted(reset);
            }
            Outcome::Fail
        }
        StatusCode::BAD_GATEWAY | StatusCode::SERVICE_UNAVAILABLE | StatusCode::GATEWAY_TIMEOUT => {
            Outcome::Retry
        }
        _ => Outcome::Fail,
    }
}

async fn backoff(attempt: u32) {
    tokio::time::sleep(Duration::from_millis(600 * 2u64.pow(attempt))).await;
}
