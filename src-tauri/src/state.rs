use std::{
    collections::{BTreeMap, HashMap},
    path::PathBuf,
    sync::{Arc, Mutex},
};

use secrecy::{ExposeSecret, SecretString};
use tokio_util::sync::CancellationToken;
use zis_github::{GhError, GithubClient, Host};
use zis_model::{Account, AccountId, AccountKind, ApiError, ApiResult, ErrorKind, OauthClient};
use zis_store::{NewAccount, Store};
use zis_sync::Engine;

use crate::vault::Vault;

pub struct DeviceFlow {
    pub host: String,
    pub client_id: String,
    pub device_code: String,
    pub expires_at: i64,
}

pub struct AppState {
    pub store: Store,
    pub engine: Arc<Engine>,
    pub vault: Vault,
    pub data_dir: PathBuf,
    pub flows: Mutex<HashMap<String, DeviceFlow>>,
}

const OAUTH_CLIENTS: &str = "oauth_clients";

pub fn bundled_client_id() -> Option<String> {
    [option_env!("ZIS_GITHUB_CLIENT_ID").map(str::to_string), std::env::var("ZIS_GITHUB_CLIENT_ID").ok()]
        .into_iter()
        .flatten()
        .map(|s| s.trim().to_string())
        .find(|s| !s.is_empty())
}

pub fn clean_client_id(raw: &str) -> ApiResult<String> {
    let id = raw.trim();
    if id.len() == 40 && id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(ApiError::validation(
            "That's a client secret. ZIssueSweep only needs the Client ID, the shorter code at the top of the page.",
        ));
    }
    if id.starts_with("Iv") {
        return Err(ApiError::validation(
            "That's the Client ID of a GitHub App. ZIssueSweep needs an OAuth App, its Client ID starts with Ov.",
        ));
    }
    if !(16..=40).contains(&id.len()) || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '.') {
        return Err(ApiError::validation(
            "That doesn't look like a Client ID. Copy the code shown under Client ID on your OAuth App's page.",
        ));
    }
    Ok(id.to_string())
}

pub fn gh_available() -> bool {
    let mut cmd = std::process::Command::new("gh");
    cmd.arg("--version").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.status().map(|s| s.success()).unwrap_or(false)
}

pub fn gh_token(host: &str, login: Option<&str>) -> ApiResult<String> {
    let mut cmd = std::process::Command::new("gh");
    cmd.args(["auth", "token", "--hostname", host]);
    if let Some(login) = login {
        cmd.args(["--user", login]);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().map_err(|_| ApiError::validation("The GitHub CLI (gh) isn't installed"))?;
    if !out.status.success() {
        return Err(ApiError::validation(format!(
            "gh isn't signed in to {host}. Run `gh auth login` first."
        )));
    }
    let token = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if token.is_empty() {
        return Err(ApiError::validation("gh returned an empty token"));
    }
    Ok(token)
}

impl AppState {
    async fn saved_clients(&self) -> ApiResult<BTreeMap<String, String>> {
        let raw = self.store.kv(OAUTH_CLIENTS).await.map_err(ApiError::from)?;
        Ok(raw.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default())
    }

    pub async fn oauth_client(&self, host: &str) -> ApiResult<OauthClient> {
        let host = Host::new(host).name;
        if let Some(id) = self.saved_clients().await?.remove(&host) {
            return Ok(OauthClient { host, client_id: Some(id), bundled: false });
        }
        let bundled = if host == zis_model::GITHUB_HOST { bundled_client_id() } else { None };
        Ok(OauthClient { bundled: bundled.is_some(), client_id: bundled, host })
    }

    pub async fn set_oauth_client(&self, host: &str, client_id: Option<&str>) -> ApiResult<OauthClient> {
        let host = Host::new(host).name;
        let mut saved = self.saved_clients().await?;
        match client_id.map(clean_client_id).transpose()? {
            Some(id) => saved.insert(host.clone(), id),
            None => saved.remove(&host),
        };
        let json = serde_json::to_string(&saved).map_err(|e| ApiError::other(e.to_string()))?;
        self.store.set_kv(OAUTH_CLIENTS, json).await.map_err(ApiError::from)?;
        self.oauth_client(&host).await
    }

    pub async fn sign_in(&self, host: &str, token: String, kind: AccountKind) -> ApiResult<Account> {
        let token = SecretString::from(token.trim().to_string());
        let h = Host::new(host);
        let client = GithubClient::new(self.engine.http().clone(), h.clone(), token.clone());
        let viewer = client.viewer(&CancellationToken::new()).await.map_err(|e| match e {
            GhError::Unauthorized => {
                ApiError::new(ErrorKind::Unauthorized, "GitHub didn't accept that token")
            }
            other => other.into(),
        })?;
        let existing =
            self.store.find_account(h.name.clone(), viewer.node_id.clone()).await.map_err(ApiError::from)?;
        let secret_ref = existing
            .as_ref()
            .map(|a| a.secret_ref.clone())
            .unwrap_or_else(|| format!("acct-{}", uuid::Uuid::new_v4()));
        let storage = self.vault.save(&secret_ref, &token)?;
        let account = self
            .store
            .upsert_account(NewAccount {
                host: h.name.clone(),
                user_node_id: viewer.node_id,
                login: viewer.login.clone(),
                name: viewer.name,
                avatar_url: viewer.avatar_url,
                kind,
                scopes: viewer.scopes,
                secret_ref,
                storage,
            })
            .await
            .map_err(ApiError::from)?;
        self.engine.attach(account.id, &h.name, &viewer.login, token);
        self.engine.resume_outbox().await;
        self.engine.kick();
        Ok(account)
    }

    pub async fn renew_from_gh(&self, id: AccountId) -> bool {
        let Ok(account) = self.store.account(id).await else { return false };
        if account.kind != AccountKind::Gh || !account.enabled {
            return false;
        }
        let Ok(secrets) = self.store.account_secrets().await else { return false };
        let saved = secrets
            .iter()
            .find(|s| s.id == id)
            .and_then(|s| self.vault.load(&s.secret_ref, s.storage))
            .map(|t| t.expose_secret().to_string());
        let (host, login) = (account.host.clone(), account.login.clone());
        let found = tokio::task::spawn_blocking(move || {
            gh_token(&host, Some(&login)).or_else(|_| gh_token(&host, None))
        })
        .await;
        let Ok(Ok(token)) = found else { return false };
        if saved.as_deref() == Some(token.as_str()) {
            return false;
        }
        let client = GithubClient::new(
            self.engine.http().clone(),
            Host::new(&account.host),
            SecretString::from(token.clone()),
        );
        match client.viewer(&CancellationToken::new()).await {
            Ok(v) if v.login.eq_ignore_ascii_case(&account.login) => {
                self.sign_in(&account.host, token, AccountKind::Gh).await.is_ok()
            }
            _ => false,
        }
    }

    pub async fn attach_all(&self) {
        let Ok(secrets) = self.store.account_secrets().await else { return };
        for s in secrets.into_iter().filter(|s| s.enabled) {
            match self.vault.load(&s.secret_ref, s.storage) {
                Some(token) => {
                    self.engine.attach(s.id, &s.host, &s.login, token);
                }
                None => {
                    let _ = self
                        .store
                        .set_account_status(s.id, "unauthorized", Some("The saved token is missing".into()))
                        .await;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::clean_client_id;

    #[test]
    fn client_ids_are_checked() {
        assert_eq!(clean_client_id("  Ov23liAbCdEfGhIjKlMn \n").unwrap(), "Ov23liAbCdEfGhIjKlMn");
        assert_eq!(clean_client_id("0123456789abcdef0123").unwrap(), "0123456789abcdef0123");
        let secret = clean_client_id("0123456789abcdef0123456789abcdef01234567").unwrap_err();
        assert!(secret.message.contains("client secret"));
        assert!(clean_client_id("Iv23liAbCdEfGhIjKlMn").unwrap_err().message.contains("GitHub App"));
        assert!(clean_client_id("short").is_err());
        assert!(clean_client_id("https://github.com/settings/applications/1").is_err());
    }
}
