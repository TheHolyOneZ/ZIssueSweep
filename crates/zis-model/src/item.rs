use serde::{Deserialize, Serialize};

use crate::{AccountId, Actor, IssueTypeRef, ItemId, Label, Millis, Permission, RepoId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ItemKind {
    Issue,
    Pr,
}

impl ItemKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ItemKind::Issue => "issue",
            ItemKind::Pr => "pr",
        }
    }

    pub fn parse(s: &str) -> Self {
        if s == "pr" { ItemKind::Pr } else { ItemKind::Issue }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ItemState {
    Open,
    Closed,
    Merged,
}

impl ItemState {
    pub fn as_str(self) -> &'static str {
        match self {
            ItemState::Open => "open",
            ItemState::Closed => "closed",
            ItemState::Merged => "merged",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s.to_ascii_lowercase().as_str() {
            "closed" => ItemState::Closed,
            "merged" => ItemState::Merged,
            _ => ItemState::Open,
        }
    }

    pub fn is_open(self) -> bool {
        self == ItemState::Open
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum StateReason {
    Completed,
    NotPlanned,
    Duplicate,
    Reopened,
}

impl StateReason {
    pub fn as_str(self) -> &'static str {
        match self {
            StateReason::Completed => "completed",
            StateReason::NotPlanned => "not_planned",
            StateReason::Duplicate => "duplicate",
            StateReason::Reopened => "reopened",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s.to_ascii_lowercase().replace('-', "_").as_str() {
            "completed" => StateReason::Completed,
            "not_planned" => StateReason::NotPlanned,
            "duplicate" => StateReason::Duplicate,
            "reopened" => StateReason::Reopened,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum CloseReason {
    Completed,
    NotPlanned,
    Duplicate,
}

impl CloseReason {
    pub fn graphql(self) -> &'static str {
        match self {
            CloseReason::Completed => "COMPLETED",
            CloseReason::NotPlanned => "NOT_PLANNED",
            CloseReason::Duplicate => "DUPLICATE",
        }
    }

    pub fn state_reason(self) -> StateReason {
        match self {
            CloseReason::Completed => StateReason::Completed,
            CloseReason::NotPlanned => StateReason::NotPlanned,
            CloseReason::Duplicate => StateReason::Duplicate,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum UnreadKind {
    None,
    New,
    Comments,
    Updated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ReviewDecision {
    Approved,
    ChangesRequested,
    ReviewRequired,
}

impl ReviewDecision {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "APPROVED" | "approved" => ReviewDecision::Approved,
            "CHANGES_REQUESTED" | "changesRequested" => ReviewDecision::ChangesRequested,
            "REVIEW_REQUIRED" | "reviewRequired" => ReviewDecision::ReviewRequired,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            ReviewDecision::Approved => "approved",
            ReviewDecision::ChangesRequested => "changesRequested",
            ReviewDecision::ReviewRequired => "reviewRequired",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ChecksState {
    Pending,
    Success,
    Failure,
    Neutral,
}

impl ChecksState {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s.to_ascii_uppercase().as_str() {
            "PENDING" | "EXPECTED" | "QUEUED" | "IN_PROGRESS" => ChecksState::Pending,
            "SUCCESS" => ChecksState::Success,
            "FAILURE" | "ERROR" | "TIMED_OUT" | "ACTION_REQUIRED" | "STARTUP_FAILURE" => ChecksState::Failure,
            "NEUTRAL" | "SKIPPED" | "STALE" | "CANCELLED" => ChecksState::Neutral,
            _ => return None,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            ChecksState::Pending => "pending",
            ChecksState::Success => "success",
            ChecksState::Failure => "failure",
            ChecksState::Neutral => "neutral",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum Mergeable {
    Mergeable,
    Conflicting,
    Unknown,
}

impl Mergeable {
    pub fn parse(s: &str) -> Self {
        match s.to_ascii_uppercase().as_str() {
            "MERGEABLE" => Mergeable::Mergeable,
            "CONFLICTING" => Mergeable::Conflicting,
            _ => Mergeable::Unknown,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Mergeable::Mergeable => "mergeable",
            Mergeable::Conflicting => "conflicting",
            Mergeable::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum MergeMethod {
    Merge,
    Squash,
    Rebase,
}

impl MergeMethod {
    pub fn graphql(self) -> &'static str {
        match self {
            MergeMethod::Merge => "MERGE",
            MergeMethod::Squash => "SQUASH",
            MergeMethod::Rebase => "REBASE",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PrSummary {
    pub draft: bool,
    pub review_decision: Option<ReviewDecision>,
    pub checks: Option<ChecksState>,
    pub mergeable: Mergeable,
    pub review_requested_me: bool,
    pub additions: i64,
    pub deletions: i64,
    pub changed_files: i64,
    pub head_ref: String,
    pub base_ref: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneRef {
    pub id: String,
    pub number: i64,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SubIssueProgress {
    pub total: i64,
    pub completed: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ItemRef {
    pub id: Option<ItemId>,
    pub kind: ItemKind,
    pub repo_full_name: String,
    pub number: i64,
    pub title: String,
    pub state: ItemState,
    pub url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ItemAccess {
    pub comment: bool,
    pub triage: bool,
    pub write: bool,
    pub close: bool,
    pub reopen: bool,
}

impl ItemAccess {
    pub fn new(permission: Option<Permission>, author: bool, locked: bool, archived: bool) -> Self {
        let triage = !archived && permission.is_none_or(Permission::can_triage);
        let write = !archived && permission.is_none_or(Permission::can_write);
        let close = triage || (author && !archived);
        ItemAccess { comment: !archived && (!locked || write), triage, write, close, reopen: close }
    }

    pub fn with_github(
        mut self,
        archived: bool,
        state: ItemState,
        close: Option<bool>,
        reopen: Option<bool>,
    ) -> Self {
        match state {
            ItemState::Open => {
                if let Some(c) = close {
                    self.close = c && !archived;
                }
            }
            ItemState::Closed => {
                if let Some(r) = reopen {
                    self.reopen = r && !archived;
                }
            }
            ItemState::Merged => self.reopen = false,
        }
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    pub id: ItemId,
    pub kind: ItemKind,
    pub repo_id: RepoId,
    pub repo_full_name: String,
    pub repo_hue: i32,
    pub host: String,
    pub number: i64,
    pub title: String,
    pub url: String,
    pub state: ItemState,
    pub state_reason: Option<StateReason>,
    pub author: Option<Actor>,
    pub created_at: Millis,
    pub updated_at: Millis,
    pub closed_at: Option<Millis>,
    pub labels: Vec<Label>,
    pub assignees: Vec<Actor>,
    pub milestone: Option<MilestoneRef>,
    pub issue_type: Option<IssueTypeRef>,
    pub comment_count: i64,
    pub reaction_count: i64,
    pub last_actor: Option<String>,
    pub last_activity_at: Millis,
    pub snippet: String,
    pub unread: UnreadKind,
    pub new_comments: i64,
    pub snoozed_until: Option<Millis>,
    pub needs_reply: bool,
    pub mentioned: bool,
    pub following: bool,
    pub locked: bool,
    pub can: ItemAccess,
    pub pr: Option<PrSummary>,
    pub parent: Option<ItemRef>,
    pub sub_issues: Option<SubIssueProgress>,
    pub plan: Option<crate::PlanInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ItemPage {
    pub items: Vec<ItemSummary>,
    pub total: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReactionContent {
    ThumbsUp,
    ThumbsDown,
    Laugh,
    Hooray,
    Confused,
    Heart,
    Rocket,
    Eyes,
}

impl ReactionContent {
    pub const ALL: [ReactionContent; 8] = [
        ReactionContent::ThumbsUp,
        ReactionContent::ThumbsDown,
        ReactionContent::Laugh,
        ReactionContent::Hooray,
        ReactionContent::Confused,
        ReactionContent::Heart,
        ReactionContent::Rocket,
        ReactionContent::Eyes,
    ];

    pub fn graphql(self) -> &'static str {
        match self {
            ReactionContent::ThumbsUp => "THUMBS_UP",
            ReactionContent::ThumbsDown => "THUMBS_DOWN",
            ReactionContent::Laugh => "LAUGH",
            ReactionContent::Hooray => "HOORAY",
            ReactionContent::Confused => "CONFUSED",
            ReactionContent::Heart => "HEART",
            ReactionContent::Rocket => "ROCKET",
            ReactionContent::Eyes => "EYES",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        ReactionContent::ALL.into_iter().find(|r| r.graphql() == s)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ReactionGroup {
    pub content: ReactionContent,
    pub count: i64,
    pub viewer_has_reacted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    pub url: String,
    pub author: Option<Actor>,
    pub author_association: Option<String>,
    pub body: String,
    pub body_html: String,
    pub created_at: Millis,
    pub updated_at: Millis,
    pub edited: bool,
    pub minimized: Option<String>,
    pub viewer_can_update: bool,
    pub viewer_can_delete: bool,
    pub viewer_did_author: bool,
    pub reactions: Vec<ReactionGroup>,
    pub reply_to: Option<String>,
    pub pending: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ReviewState {
    Approved,
    ChangesRequested,
    Commented,
    Dismissed,
    Pending,
}

impl ReviewState {
    pub fn parse(s: &str) -> Self {
        match s {
            "APPROVED" => ReviewState::Approved,
            "CHANGES_REQUESTED" => ReviewState::ChangesRequested,
            "DISMISSED" => ReviewState::Dismissed,
            "PENDING" => ReviewState::Pending,
            _ => ReviewState::Commented,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub id: String,
    pub author: Option<Actor>,
    pub state: ReviewState,
    pub body: String,
    pub body_html: String,
    pub submitted_at: Millis,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum TimelineEvent {
    Labeled { actor: Option<String>, at: Millis, label: Label },
    Unlabeled { actor: Option<String>, at: Millis, label: Label },
    Assigned { actor: Option<String>, at: Millis, assignee: String },
    Unassigned { actor: Option<String>, at: Millis, assignee: String },
    Closed { actor: Option<String>, at: Millis, reason: Option<StateReason> },
    Reopened { actor: Option<String>, at: Millis },
    Renamed { actor: Option<String>, at: Millis, from: String, to: String },
    CrossReferenced { actor: Option<String>, at: Millis, source: ItemRef },
    Milestoned { actor: Option<String>, at: Millis, title: String },
    Demilestoned { actor: Option<String>, at: Millis, title: String },
    ReviewRequested { actor: Option<String>, at: Millis, reviewer: String },
    Merged { actor: Option<String>, at: Millis, commit: Option<String> },
    ReadyForReview { actor: Option<String>, at: Millis },
    ConvertedToDraft { actor: Option<String>, at: Millis },
    ForcePushed { actor: Option<String>, at: Millis },
}

impl TimelineEvent {
    pub fn at(&self) -> Millis {
        match self {
            TimelineEvent::Labeled { at, .. }
            | TimelineEvent::Unlabeled { at, .. }
            | TimelineEvent::Assigned { at, .. }
            | TimelineEvent::Unassigned { at, .. }
            | TimelineEvent::Closed { at, .. }
            | TimelineEvent::Reopened { at, .. }
            | TimelineEvent::Renamed { at, .. }
            | TimelineEvent::CrossReferenced { at, .. }
            | TimelineEvent::Milestoned { at, .. }
            | TimelineEvent::Demilestoned { at, .. }
            | TimelineEvent::ReviewRequested { at, .. }
            | TimelineEvent::Merged { at, .. }
            | TimelineEvent::ReadyForReview { at, .. }
            | TimelineEvent::ConvertedToDraft { at, .. }
            | TimelineEvent::ForcePushed { at, .. } => *at,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum CheckStatus {
    Queued,
    InProgress,
    Completed,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub name: String,
    pub status: CheckStatus,
    pub state: ChecksState,
    pub url: Option<String>,
    pub summary: Option<String>,
    pub started_at: Option<Millis>,
    pub completed_at: Option<Millis>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PrDetail {
    pub head_ref: String,
    pub base_ref: String,
    pub head_sha: String,
    pub mergeable: Mergeable,
    pub merge_state: String,
    pub viewer_can_merge: bool,
    pub merge_methods: Vec<MergeMethod>,
    pub checks: Vec<Check>,
    pub review_requests: Vec<String>,
    pub commits: i64,
    pub auto_merge: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum FileStatus {
    Added,
    Removed,
    Modified,
    Renamed,
    Copied,
    Changed,
    Unchanged,
}

impl FileStatus {
    pub fn parse(s: &str) -> Self {
        match s {
            "added" => FileStatus::Added,
            "removed" => FileStatus::Removed,
            "renamed" => FileStatus::Renamed,
            "copied" => FileStatus::Copied,
            "changed" => FileStatus::Changed,
            "unchanged" => FileStatus::Unchanged,
            _ => FileStatus::Modified,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub previous_path: Option<String>,
    pub status: FileStatus,
    pub additions: i64,
    pub deletions: i64,
    pub patch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetail {
    pub summary: ItemSummary,
    pub node_id: String,
    pub body: String,
    pub body_html: String,
    pub viewer_can_update: bool,
    pub viewer_did_author: bool,
    pub reactions: Vec<ReactionGroup>,
    pub comments: Vec<Comment>,
    pub timeline: Vec<TimelineEvent>,
    pub reviews: Vec<Review>,
    pub sub_issues: Vec<ItemRef>,
    pub pr: Option<PrDetail>,
    pub act_as: Vec<AccountId>,
    pub synced_at: Option<Millis>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewIssueInput {
    pub repo_id: Option<RepoId>,
    pub host: Option<String>,
    pub repo_full_name: Option<String>,
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    pub milestone_id: Option<String>,
    #[serde(default)]
    pub template: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ReviewEvent {
    Comment,
    Approve,
    RequestChanges,
}

impl ReviewEvent {
    pub fn graphql(self) -> &'static str {
        match self {
            ReviewEvent::Comment => "COMMENT",
            ReviewEvent::Approve => "APPROVE",
            ReviewEvent::RequestChanges => "REQUEST_CHANGES",
        }
    }
}
