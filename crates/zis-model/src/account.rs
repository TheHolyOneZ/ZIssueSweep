use serde::{Deserialize, Serialize};

use crate::{AccountId, Millis};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum AccountKind {
    Oauth,
    Pat,
    Gh,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum TokenStorage {
    Keychain,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RateBudget {
    pub remaining: i64,
    pub limit: i64,
    pub reset_at: Millis,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: AccountId,
    pub host: String,
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
    pub kind: AccountKind,
    pub scopes: Vec<String>,
    pub notifications_ok: bool,
    pub enabled: bool,
    pub storage: TokenStorage,
    pub last_error: Option<String>,
    pub signed_out: bool,
    pub rate: Option<RateBudget>,
    pub position: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AccountPatch {
    pub enabled: Option<bool>,
    pub position: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OauthClient {
    pub host: String,
    pub client_id: Option<String>,
    pub bundled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowStart {
    pub flow_id: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_at: Millis,
    pub interval_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(tag = "status", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum DeviceFlowPoll {
    Pending,
    SlowDown { interval_secs: i64 },
    Done { account: Account },
    Expired,
    Denied,
}
