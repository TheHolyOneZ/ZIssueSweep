use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Viewer {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Actor {
    pub login: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AssignableUser {
    pub id: String,
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Label {
    pub id: String,
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Affiliation {
    Owner,
    Member,
    Collaborator,
    Contributor,
    Manual,
}

impl Affiliation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Member => "member",
            Self::Collaborator => "collaborator",
            Self::Contributor => "contributor",
            Self::Manual => "manual",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "owner" => Self::Owner,
            "member" => Self::Member,
            "collaborator" => Self::Collaborator,
            "manual" => Self::Manual,
            _ => Self::Contributor,
        }
    }

    pub fn rank(self) -> u8 {
        match self {
            Self::Owner => 0,
            Self::Member => 1,
            Self::Collaborator => 2,
            Self::Manual => 3,
            Self::Contributor => 4,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Repo {
    pub id: String,
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub description: Option<String>,
    pub url: String,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    pub has_issues: bool,
    pub affiliation: Affiliation,
    pub viewer_permission: Option<String>,
    pub pushed_at: Option<String>,
    pub open_issue_count: i64,
    pub pinned: bool,
    pub muted: bool,
    pub excluded: bool,
    pub last_swept_at: Option<String>,
    pub cached_open: i64,
    pub cached_closed: i64,
    pub unread: i64,
    pub history: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UnreadKind {
    None,
    New,
    Comments,
    Updated,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssueSummary {
    pub id: String,
    pub repo_id: String,
    pub repo_full_name: String,
    pub repo_owner: String,
    pub repo_name: String,
    pub number: i64,
    pub title: String,
    pub state: String,
    pub state_reason: Option<String>,
    pub url: String,
    pub author: Option<Actor>,
    pub created_at: String,
    pub updated_at: String,
    pub closed_at: Option<String>,
    pub labels: Vec<Label>,
    pub assignees: Vec<Actor>,
    pub milestone: Option<String>,
    pub comment_count: i64,
    pub reaction_count: i64,
    pub last_comment_author: Option<String>,
    pub last_comment_at: Option<String>,
    pub snippet: String,
    pub locked: bool,
    pub unread: UnreadKind,
    pub new_comments: i64,
    pub snoozed_until: Option<String>,
    pub needs_reply: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssuePage {
    pub items: Vec<IssueSummary>,
    pub total: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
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
        Self::ThumbsUp,
        Self::ThumbsDown,
        Self::Laugh,
        Self::Hooray,
        Self::Confused,
        Self::Heart,
        Self::Rocket,
        Self::Eyes,
    ];

    pub fn as_graphql(self) -> &'static str {
        match self {
            Self::ThumbsUp => "THUMBS_UP",
            Self::ThumbsDown => "THUMBS_DOWN",
            Self::Laugh => "LAUGH",
            Self::Hooray => "HOORAY",
            Self::Confused => "CONFUSED",
            Self::Heart => "HEART",
            Self::Rocket => "ROCKET",
            Self::Eyes => "EYES",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReactionGroup {
    pub content: ReactionContent,
    pub count: i64,
    pub viewer_has_reacted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Comment {
    pub id: String,
    pub url: String,
    pub author: Option<Actor>,
    pub author_association: Option<String>,
    pub body: String,
    pub body_html: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_edited_at: Option<String>,
    pub is_minimized: bool,
    pub minimized_reason: Option<String>,
    pub viewer_did_author: bool,
    pub viewer_can_update: bool,
    pub viewer_can_delete: bool,
    pub reactions: Vec<ReactionGroup>,
    pub reply_to: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "kind")]
#[ts(export)]
pub enum TimelineEvent {
    Labeled {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        label: Label,
    },
    Unlabeled {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        label: Label,
    },
    Assigned {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        assignee: Option<Actor>,
    },
    Unassigned {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        assignee: Option<Actor>,
    },
    Closed {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        state_reason: Option<String>,
    },
    Reopened {
        id: String,
        created_at: String,
        actor: Option<Actor>,
    },
    Renamed {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        previous_title: String,
        current_title: String,
    },
    CrossReferenced {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        source_title: String,
        source_url: String,
        source_number: i64,
        source_repo: String,
        is_pull_request: bool,
    },
    Milestoned {
        id: String,
        created_at: String,
        actor: Option<Actor>,
        milestone: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssueDetail {
    pub summary: IssueSummary,
    pub body: String,
    pub body_html: String,
    pub viewer_can_update: bool,
    pub viewer_did_author: bool,
    pub reactions: Vec<ReactionGroup>,
    pub comments: Vec<Comment>,
    pub timeline: Vec<TimelineEvent>,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Lens {
    #[default]
    Inbox,
    Assigned,
    Mentioned,
    NeedsReply,
    Created,
    Stale,
    Snoozed,
    Open,
    Closed,
    All,
}

impl Lens {
    pub const ALL: [Lens; 10] = [
        Self::Inbox,
        Self::Assigned,
        Self::Mentioned,
        Self::NeedsReply,
        Self::Created,
        Self::Stale,
        Self::Snoozed,
        Self::Open,
        Self::Closed,
        Self::All,
    ];

    pub fn default_state(self) -> &'static str {
        match self {
            Self::Inbox | Self::Snoozed | Self::All => "all",
            Self::Closed => "closed",
            _ => "open",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SortKey {
    #[default]
    Updated,
    Created,
    Oldest,
    Comments,
    Reactions,
    Repo,
    Closed,
    LeastUpdated,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RangeField {
    Updated,
    Created,
    Closed,
    Comments,
    Reactions,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum RangeOp {
    Gt,
    Lt,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RangeFilter {
    pub field: RangeField,
    pub op: RangeOp,
    pub value: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct IssueFilter {
    pub lens: Lens,
    pub repos: Vec<String>,
    pub exclude_repos: Vec<String>,
    pub owners: Vec<String>,
    pub exclude_owners: Vec<String>,
    pub labels: Vec<String>,
    pub exclude_labels: Vec<String>,
    pub assignees: Vec<String>,
    pub exclude_assignees: Vec<String>,
    pub authors: Vec<String>,
    pub exclude_authors: Vec<String>,
    pub state: Option<String>,
    pub unread_only: bool,
    pub needs_reply: bool,
    pub no_assignee: bool,
    pub no_label: bool,
    pub no_comments: bool,
    pub reasons: Vec<String>,
    pub milestones: Vec<String>,
    pub no_milestone: bool,
    pub ranges: Vec<RangeFilter>,
    pub text: Option<String>,
    pub sort: SortKey,
    pub include_muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BulkResult {
    pub done: u32,
    pub skipped: u32,
    pub failed: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LensCount {
    pub lens: Lens,
    pub count: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SweepEventKind {
    NewIssue,
    NewComment,
    Closed,
    Reopened,
}

impl SweepEventKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NewIssue => "newIssue",
            Self::NewComment => "newComment",
            Self::Closed => "closed",
            Self::Reopened => "reopened",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "newIssue" => Self::NewIssue,
            "closed" => Self::Closed,
            "reopened" => Self::Reopened,
            _ => Self::NewComment,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SweepEvent {
    pub kind: SweepEventKind,
    pub issue_id: String,
    pub repo_full_name: String,
    pub number: i64,
    pub title: String,
    pub actor: Option<String>,
    pub at: String,
    pub mentions_viewer: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SweepProgress {
    pub phase: SweepPhase,
    pub done: u32,
    pub total: u32,
    pub current: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SweepPhase {
    Discover,
    Sweep,
    History,
    Finish,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SweepReport {
    pub started_at: String,
    pub finished_at: String,
    pub full: bool,
    pub repos_swept: u32,
    pub issues_touched: u32,
    pub new_issues: u32,
    pub new_comments: u32,
    pub history_loaded: u32,
    pub events: Vec<SweepEvent>,
    pub errors: Vec<String>,
    pub rate_limit: Option<RateLimit>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RateLimit {
    pub remaining: i64,
    pub limit: i64,
    pub reset_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Settings {
    pub sweep_interval_min: u32,
    pub full_sweep_hours: u32,
    pub notify_new_issues: bool,
    pub notify_new_comments: bool,
    pub notify_mentions_only: bool,
    pub theme: String,
    pub accent: String,
    pub density: String,
    pub reduce_motion: bool,
    pub close_to_tray: bool,
    pub autostart: bool,
    pub global_shortcut: Option<String>,
    pub include_archived: bool,
    pub include_forks: bool,
    pub include_contributed: bool,
    pub reply_markers: bool,
    pub import_window_days: u32,
    pub stale_days: u32,
    pub closed_history: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            sweep_interval_min: 5,
            full_sweep_hours: 12,
            notify_new_issues: true,
            notify_new_comments: true,
            notify_mentions_only: false,
            theme: "ink".into(),
            accent: "lime".into(),
            density: "cozy".into(),
            reduce_motion: false,
            close_to_tray: true,
            autostart: false,
            global_shortcut: Some("CommandOrControl+Shift+I".into()),
            include_archived: false,
            include_forks: true,
            include_contributed: true,
            reply_markers: true,
            import_window_days: 14,
            stale_days: 30,
            closed_history: "all".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SavedView {
    pub id: i64,
    pub name: String,
    pub query: String,
    pub icon: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LabelInput {
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewIssueInput {
    pub repo_id: String,
    pub title: String,
    pub body: String,
    pub label_ids: Vec<String>,
    pub assignee_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum CloseReason {
    Completed,
    NotPlanned,
    Duplicate,
}

impl CloseReason {
    pub fn as_graphql(self) -> &'static str {
        match self {
            Self::Completed => "COMPLETED",
            Self::NotPlanned => "NOT_PLANNED",
            Self::Duplicate => "DUPLICATE",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Facet {
    pub value: String,
    pub color: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Facets {
    pub labels: Vec<Facet>,
    pub authors: Vec<Facet>,
    pub assignees: Vec<Facet>,
    pub owners: Vec<Facet>,
    pub milestones: Vec<Facet>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoStat {
    pub repo_id: String,
    pub full_name: String,
    pub open: i64,
    pub unread: i64,
    pub needs_reply: i64,
    pub oldest_open_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DayCount {
    pub day: String,
    pub opened: i64,
    pub closed: i64,
    pub activity: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Overview {
    pub total_open: i64,
    pub total_closed: i64,
    pub closed_recent: i64,
    pub total_unread: i64,
    pub needs_reply: i64,
    pub assigned: i64,
    pub stale: i64,
    pub repos_tracked: i64,
    pub repos_with_issues: i64,
    pub top_repos: Vec<RepoStat>,
    pub days: Vec<DayCount>,
    pub oldest_unanswered: Vec<IssueRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssueRef {
    pub id: String,
    pub repo_full_name: String,
    pub number: i64,
    pub title: String,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ActivityEntry {
    pub id: i64,
    pub event: SweepEvent,
}
