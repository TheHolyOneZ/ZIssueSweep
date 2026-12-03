use serde::{Deserialize, Serialize};

use crate::{CloseReason, ItemSummary, Millis, Scope};

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SavedView {
    pub id: String,
    pub name: String,
    pub query: String,
    pub icon: String,
    pub scope: Scope,
    pub position: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "by", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum BoardGroup {
    Labels { names: Vec<String> },
    Assignee,
    Milestone,
    State,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub id: String,
    pub name: String,
    pub scope: Scope,
    pub query: String,
    pub group: BoardGroup,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BoardColumn {
    pub key: String,
    pub title: String,
    pub color: Option<String>,
    pub total: i64,
    pub items: Vec<ItemSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BoardData {
    pub board: Board,
    pub columns: Vec<BoardColumn>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BoardMove {
    pub item_id: i64,
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub body: String,
    pub shortcut: Option<String>,
    pub position: i64,
    pub updated_at: Millis,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum RuleTrigger {
    NewItem,
    AnyUpdate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "action", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RuleAction {
    MarkRead,
    Snooze { hours: i64 },
    MuteRepo,
    Notify,
    AddLabel { name: String },
    Assign { login: String },
    Close { reason: CloseReason },
    Plan { in_days: i64, hide: bool },
}

impl RuleAction {
    pub fn is_remote(&self) -> bool {
        matches!(self, RuleAction::AddLabel { .. } | RuleAction::Assign { .. } | RuleAction::Close { .. })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub scope: Scope,
    pub query: String,
    pub trigger: RuleTrigger,
    pub actions: Vec<RuleAction>,
    pub fire_count: i64,
    pub last_fired_at: Option<Millis>,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RuleDryRun {
    pub count: i64,
    pub sample: Vec<ItemSummary>,
    pub error: Option<String>,
}
