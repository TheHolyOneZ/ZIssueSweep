use serde::{Deserialize, Serialize};

use crate::{AccountId, ItemId, ItemKind, ItemRef, Millis, RateBudget, RepoId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SyncPhase {
    Idle,
    Discover,
    Probe,
    Fetch,
    Reconcile,
    History,
    Prefetch,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    pub running: bool,
    pub full: bool,
    pub phase: SyncPhase,
    pub account_id: Option<AccountId>,
    pub done: i64,
    pub total: i64,
    pub current: Option<String>,
    pub started_at: Option<Millis>,
    pub next_at: Option<Millis>,
    pub last: Option<SyncReport>,
    pub last_error: Option<String>,
    pub budgets: Vec<AccountBudget>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AccountBudget {
    pub account_id: AccountId,
    pub rate: RateBudget,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncIssue {
    pub repo: Option<String>,
    pub account_id: Option<AccountId>,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub started_at: Millis,
    pub finished_at: Millis,
    pub full: bool,
    pub repos_checked: i64,
    pub repos_fetched: i64,
    pub items_touched: i64,
    pub new_items: i64,
    pub new_comments: i64,
    pub history_loaded: i64,
    pub errors: Vec<SyncIssue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    NewItem,
    NewComment,
    Closed,
    Reopened,
    Merged,
    Labeled,
    Assigned,
    ReviewRequested,
    ReviewSubmitted,
    ChecksFailed,
    RuleFired,
}

impl ChangeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ChangeKind::NewItem => "newItem",
            ChangeKind::NewComment => "newComment",
            ChangeKind::Closed => "closed",
            ChangeKind::Reopened => "reopened",
            ChangeKind::Merged => "merged",
            ChangeKind::Labeled => "labeled",
            ChangeKind::Assigned => "assigned",
            ChangeKind::ReviewRequested => "reviewRequested",
            ChangeKind::ReviewSubmitted => "reviewSubmitted",
            ChangeKind::ChecksFailed => "checksFailed",
            ChangeKind::RuleFired => "ruleFired",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "newItem" => ChangeKind::NewItem,
            "newComment" => ChangeKind::NewComment,
            "closed" => ChangeKind::Closed,
            "reopened" => ChangeKind::Reopened,
            "merged" => ChangeKind::Merged,
            "labeled" => ChangeKind::Labeled,
            "assigned" => ChangeKind::Assigned,
            "reviewRequested" => ChangeKind::ReviewRequested,
            "reviewSubmitted" => ChangeKind::ReviewSubmitted,
            "checksFailed" => ChangeKind::ChecksFailed,
            "ruleFired" => ChangeKind::RuleFired,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub kind: ChangeKind,
    pub item_id: ItemId,
    pub item_kind: ItemKind,
    pub repo_id: RepoId,
    pub repo_full_name: String,
    pub number: i64,
    pub title: String,
    pub actor: Option<String>,
    pub at: Millis,
    pub mentions_me: bool,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub id: i64,
    pub kind: ChangeKind,
    pub at: Millis,
    pub item: ItemRef,
    pub actor: Option<String>,
    pub mentions_me: bool,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ActivityFilter {
    pub kinds: Vec<ChangeKind>,
    pub mentions_only: bool,
    pub before_id: Option<i64>,
    pub limit: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ChangeReason {
    Sync,
    Op,
    Undo,
    Rule,
    Local,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum OpKind {
    Comment,
    CommentEdit,
    CommentDelete,
    React,
    Labels,
    Assignees,
    Close,
    Reopen,
    Edit,
    Milestone,
    SubIssue,
    IssueType,
    Review,
    Merge,
    Ready,
    RequestReviews,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum OpState {
    Pending,
    Sending,
    Done,
    Failed,
    Undone,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    MarkRead { ids: Vec<ItemId> },
    MarkUnread { ids: Vec<ItemId> },
    MarkQueryRead { ctx: crate::QueryCtx },
    Snooze { ids: Vec<ItemId>, until: Millis },
    Unsnooze { ids: Vec<ItemId> },
    Comment { item_id: ItemId, body: String, reply_to: Option<String> },
    EditComment { item_id: ItemId, comment_id: String, body: String },
    DeleteComment { item_id: ItemId, comment_id: String },
    React { item_id: ItemId, subject_id: String, content: crate::ReactionContent, on: bool },
    Labels { ids: Vec<ItemId>, add: Vec<String>, remove: Vec<String> },
    Assignees { ids: Vec<ItemId>, add: Vec<String>, remove: Vec<String> },
    Close { ids: Vec<ItemId>, reason: crate::CloseReason },
    Reopen { ids: Vec<ItemId> },
    EditItem { item_id: ItemId, title: Option<String>, body: Option<String> },
    SetMilestone { ids: Vec<ItemId>, milestone_id: Option<String> },
    SetIssueType { ids: Vec<ItemId>, issue_type: Option<crate::IssueTypeRef> },
    PlanDay { ids: Vec<ItemId>, day: Option<String>, hide: bool },
    PlanDays { entries: Vec<crate::PlanEntry> },
    PlanRemind { ids: Vec<ItemId>, at: Option<Millis> },
    PlanRank { ids: Vec<ItemId> },
    SubIssue { parent_id: ItemId, child_id: ItemId, add: bool },
    Review { item_id: ItemId, event: crate::ReviewEvent, body: String },
    Merge { item_id: ItemId, method: crate::MergeMethod, expected_head: String },
    ReadyForReview { item_id: ItemId },
    RequestReviews { item_id: ItemId, logins: Vec<String> },
}

impl Action {
    pub fn is_local(&self) -> bool {
        matches!(
            self,
            Action::MarkRead { .. }
                | Action::MarkUnread { .. }
                | Action::MarkQueryRead { .. }
                | Action::Snooze { .. }
                | Action::Unsnooze { .. }
                | Action::PlanDay { .. }
                | Action::PlanDays { .. }
                | Action::PlanRemind { .. }
                | Action::PlanRank { .. }
        )
    }

    pub fn kind(&self) -> Option<OpKind> {
        Some(match self {
            Action::Comment { .. } => OpKind::Comment,
            Action::EditComment { .. } => OpKind::CommentEdit,
            Action::DeleteComment { .. } => OpKind::CommentDelete,
            Action::React { .. } => OpKind::React,
            Action::Labels { .. } => OpKind::Labels,
            Action::Assignees { .. } => OpKind::Assignees,
            Action::Close { .. } => OpKind::Close,
            Action::Reopen { .. } => OpKind::Reopen,
            Action::EditItem { .. } => OpKind::Edit,
            Action::SetMilestone { .. } => OpKind::Milestone,
            Action::SetIssueType { .. } => OpKind::IssueType,
            Action::SubIssue { .. } => OpKind::SubIssue,
            Action::Review { .. } => OpKind::Review,
            Action::Merge { .. } => OpKind::Merge,
            Action::ReadyForReview { .. } => OpKind::Ready,
            Action::RequestReviews { .. } => OpKind::RequestReviews,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ActionReceipt {
    pub token: Option<String>,
    pub undo_until: Option<Millis>,
    pub ops: Vec<String>,
    pub affected: Vec<ItemId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum UndoOutcome {
    Undone,
    Compensating,
    TooLate,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OpStatus {
    pub op_id: String,
    pub kind: OpKind,
    pub state: OpState,
    pub item_ids: Vec<ItemId>,
    pub error: Option<String>,
    pub lost_text: Option<String>,
    pub undo_until: Millis,
    pub created_at: Millis,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ScopeRepo {
    pub repo_id: RepoId,
    pub full_name: String,
    pub owner: String,
    pub hue: i32,
    pub open: i64,
    pub unread: i64,
    pub last_activity_at: Option<Millis>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DayCount {
    pub day: String,
    pub opened: i64,
    pub closed: i64,
    pub activity: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WaitingItem {
    pub item: ItemRef,
    pub since: Millis,
    pub repo_hue: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub unread: i64,
    pub needs_reply: i64,
    pub review_requested: i64,
    pub assigned: i64,
    pub open_issues: i64,
    pub open_prs: i64,
    pub stale: i64,
    pub closed_recent: i64,
    pub repos_tracked: i64,
    pub repos_with_items: i64,
    pub scope: Vec<ScopeRepo>,
    pub days: Vec<DayCount>,
    pub waiting: Vec<WaitingItem>,
}
