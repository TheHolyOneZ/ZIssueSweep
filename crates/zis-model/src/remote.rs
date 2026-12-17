use crate::{
    Actor, Check, IssueTypeRef, ItemKind, ItemState, Millis, Permission, ReactionGroup, StateReason,
    TimelineEvent,
};

#[derive(Debug, Clone)]
pub struct RemoteRepo {
    pub node_id: String,
    pub owner: String,
    pub name: String,
    pub description: Option<String>,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    pub has_issues: bool,
    pub pushed_at: Option<Millis>,
    pub viewer_permission: Option<Permission>,
}

#[derive(Debug, Clone)]
pub struct RemoteLabel {
    pub node_id: Option<String>,
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RemoteMilestone {
    pub node_id: String,
    pub number: i64,
    pub title: String,
    pub state: String,
    pub due_on: Option<Millis>,
    pub description: Option<String>,
    pub open_count: i64,
    pub closed_count: i64,
}

#[derive(Debug, Clone)]
pub struct RemoteRef {
    pub node_id: String,
    pub kind: ItemKind,
    pub repo_full_name: String,
    pub number: i64,
    pub title: String,
    pub state: ItemState,
    pub url: String,
}

#[derive(Debug, Clone)]
pub struct RemoteComment {
    pub node_id: String,
    pub url: String,
    pub author: Option<Actor>,
    pub author_association: Option<String>,
    pub body: String,
    pub body_html: Option<String>,
    pub created_at: Millis,
    pub updated_at: Millis,
    pub edited: bool,
    pub minimized: Option<String>,
    pub viewer_can_update: bool,
    pub viewer_can_delete: bool,
    pub viewer_did_author: bool,
    pub reactions: Option<Vec<ReactionGroup>>,
}

#[derive(Debug, Clone)]
pub struct RemoteReview {
    pub node_id: String,
    pub author: Option<Actor>,
    pub state: String,
    pub body: String,
    pub body_html: String,
    pub submitted_at: Millis,
    pub url: String,
}

#[derive(Debug, Clone)]
pub struct RemoteReviewRequest {
    pub reviewer: String,
    pub is_team: bool,
}

#[derive(Debug, Clone)]
pub struct RemotePr {
    pub draft: bool,
    pub base_ref: String,
    pub head_ref: String,
    pub head_oid: String,
    pub merged_at: Option<Millis>,
    pub mergeable: String,
    pub merge_state: String,
    pub review_decision: Option<String>,
    pub checks_state: Option<String>,
    pub additions: i64,
    pub deletions: i64,
    pub changed_files: i64,
    pub commits: i64,
    pub auto_merge: bool,
    pub viewer_can_merge: bool,
    pub review_requests: Vec<RemoteReviewRequest>,
    pub latest_reviews: Vec<RemoteReview>,
}

#[derive(Debug, Clone)]
pub struct RemoteItem {
    pub node_id: String,
    pub kind: ItemKind,
    pub number: i64,
    pub url: String,
    pub title: String,
    pub body: String,
    pub body_html: Option<String>,
    pub state: ItemState,
    pub state_reason: Option<StateReason>,
    pub author: Option<Actor>,
    pub author_association: Option<String>,
    pub created_at: Millis,
    pub updated_at: Millis,
    pub closed_at: Option<Millis>,
    pub locked: bool,
    pub milestone: Option<RemoteMilestone>,
    pub issue_type: Option<IssueTypeRef>,
    pub parent: Option<RemoteRef>,
    pub sub_total: i64,
    pub sub_completed: i64,
    pub comment_count: i64,
    pub reaction_count: i64,
    pub labels: Vec<RemoteLabel>,
    pub assignees: Vec<Actor>,
    pub last_comments: Vec<RemoteComment>,
    pub viewer_can_update: bool,
    pub viewer_did_author: bool,
    pub viewer_can_close: Option<bool>,
    pub viewer_can_reopen: Option<bool>,
    pub pr: Option<RemotePr>,
}

#[derive(Debug, Clone)]
pub struct RemoteDetail {
    pub item: RemoteItem,
    pub comments: Vec<RemoteComment>,
    pub comments_complete: bool,
    pub reactions: Vec<ReactionGroup>,
    pub timeline: Vec<(String, TimelineEvent)>,
    pub reviews: Vec<RemoteReview>,
    pub checks: Vec<Check>,
    pub sub_issues: Vec<RemoteRef>,
    pub merge_methods: Vec<crate::MergeMethod>,
}
