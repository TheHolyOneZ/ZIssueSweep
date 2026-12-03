use serde::Deserialize;
use serde_json::json;

use crate::{
    client::Host,
    error::{GhError, GhResult},
};

pub const DEVICE_SCOPES: &str = "repo read:org notifications";

pub const DEVICE_FLOW_OFF: &str = "Device Flow is turned off for this OAuth App. Open the app's settings on GitHub, tick Enable Device Flow and press Update application.";
pub const UNKNOWN_CLIENT: &str =
    "GitHub doesn't know that Client ID. Copy it again from the top of your OAuth App's page.";

#[derive(Debug, Clone, Deserialize)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: i64,
    pub interval: i64,
}

#[derive(Debug, Clone)]
pub enum DevicePoll {
    Pending,
    SlowDown(i64),
    Token(String),
    Expired,
    Denied,
}

pub async fn device_start(http: &reqwest::Client, host: &Host, client_id: &str) -> GhResult<DeviceCode> {
    let resp = http
        .post(format!("{}/login/device/code", host.web))
        .header("Accept", "application/json")
        .json(&json!({ "client_id": client_id, "scope": DEVICE_SCOPES }))
        .send()
        .await
        .map_err(|e| GhError::Network(e.to_string()))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| GhError::Network(e.to_string()))?;
    #[derive(Deserialize)]
    struct Err {
        error: Option<String>,
        error_description: Option<String>,
    }
    if let Ok(Err { error: Some(e), error_description }) = serde_json::from_str::<Err>(&text) {
        return Err(GhError::Validation(match e.as_str() {
            "device_flow_disabled" => DEVICE_FLOW_OFF.into(),
            "incorrect_client_credentials" | "unauthorized_client" | "invalid_client" => {
                UNKNOWN_CLIENT.into()
            }
            _ => error_description.unwrap_or(e),
        }));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(GhError::Validation(UNKNOWN_CLIENT.into()));
    }
    if !status.is_success() {
        return Err(GhError::Server(status.as_u16(), "GitHub refused the sign-in request".into()));
    }
    serde_json::from_str(&text).map_err(|e| GhError::Decode(e.to_string()))
}

pub async fn device_poll(
    http: &reqwest::Client,
    host: &Host,
    client_id: &str,
    device_code: &str,
) -> GhResult<DevicePoll> {
    #[derive(Deserialize)]
    struct R {
        access_token: Option<String>,
        error: Option<String>,
        interval: Option<i64>,
    }
    let resp = http
        .post(format!("{}/login/oauth/access_token", host.web))
        .header("Accept", "application/json")
        .json(&json!({
            "client_id": client_id,
            "device_code": device_code,
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
        }))
        .send()
        .await
        .map_err(|e| GhError::Network(e.to_string()))?;
    let r: R = resp.json().await.map_err(|e| GhError::Decode(e.to_string()))?;
    if let Some(token) = r.access_token {
        return Ok(DevicePoll::Token(token));
    }
    Ok(match r.error.as_deref() {
        Some("authorization_pending") => DevicePoll::Pending,
        Some("slow_down") => DevicePoll::SlowDown(r.interval.unwrap_or(10)),
        Some("expired_token") => DevicePoll::Expired,
        Some("access_denied") => DevicePoll::Denied,
        Some(other) => return Err(GhError::Validation(format!("Sign-in failed: {other}"))),
        None => DevicePoll::Pending,
    })
}
