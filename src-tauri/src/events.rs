use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_specta::Event;
use zis_model::{AccountId, ChangeReason, ItemId, OpStatus, SyncReport, SyncState};

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct SyncStateEvent {
    pub state: SyncState,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct SyncFinishedEvent {
    pub report: SyncReport,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct ItemsChangedEvent {
    pub seq: i64,
    pub reason: ChangeReason,
    pub ids: Vec<ItemId>,
    pub removed: Vec<ItemId>,
    pub details: Vec<ItemId>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct CountsChangedEvent {
    pub seq: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct DomainsChangedEvent {
    pub domains: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct OpEvent {
    pub op: OpStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct RulesFiredEvent {
    pub rule_id: String,
    pub rule_name: String,
    pub item_ids: Vec<ItemId>,
    pub paused: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct AuthInvalidEvent {
    pub account_id: AccountId,
    pub login: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct NavigateEvent {
    pub item_id: Option<ItemId>,
    pub section: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct NoticeEvent {
    pub title: String,
    pub body: String,
    pub item_id: Option<ItemId>,
    pub section: Option<String>,
}
