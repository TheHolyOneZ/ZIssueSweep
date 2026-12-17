use serde::Deserialize;
use zis_model::{
    Actor, Check, CheckStatus, ChecksState, IssueTypeRef, ItemKind, ItemState, Label, MergeMethod,
    Permission, ReactionContent, ReactionGroup, StateReason, TimelineEvent,
    remote::{
        RemoteComment, RemoteDetail, RemoteItem, RemoteLabel, RemoteMilestone, RemotePr, RemoteRef,
        RemoteRepo, RemoteReview, RemoteReviewRequest,
    },
};

pub fn ts(s: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis())
}

fn ts_or(s: &Option<String>, default: i64) -> i64 {
    s.as_deref().and_then(ts).unwrap_or(default)
}

#[derive(Debug, Clone, Deserialize)]
pub struct PageInfo {
    #[serde(rename = "hasNextPage")]
    pub has_next: bool,
    #[serde(rename = "endCursor")]
    pub end_cursor: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Connection<T> {
    #[serde(default = "Vec::new")]
    pub nodes: Vec<Option<T>>,
    #[serde(rename = "pageInfo")]
    pub page_info: Option<PageInfo>,
    #[serde(rename = "totalCount", default)]
    pub total_count: i64,
}

impl<T> Connection<T> {
    pub fn items(self) -> impl Iterator<Item = T> {
        self.nodes.into_iter().flatten()
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Count {
    #[serde(rename = "totalCount", default)]
    pub total_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GActor {
    pub login: String,
    #[serde(rename = "avatarUrl", default)]
    pub avatar_url: String,
}

impl From<GActor> for Actor {
    fn from(a: GActor) -> Self {
        Actor { login: a.login, avatar_url: a.avatar_url }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Login {
    pub login: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GOwner {
    #[serde(rename = "__typename")]
    pub typename: String,
    pub login: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GRepo {
    pub id: String,
    pub name: String,
    pub owner: GOwner,
    pub description: Option<String>,
    #[serde(default)]
    pub is_private: bool,
    #[serde(default)]
    pub is_archived: bool,
    #[serde(default)]
    pub is_fork: bool,
    #[serde(default = "yes")]
    pub has_issues_enabled: bool,
    pub pushed_at: Option<String>,
    pub viewer_permission: Option<String>,
}

fn yes() -> bool {
    true
}

impl GRepo {
    pub fn into_remote(self) -> RemoteRepo {
        RemoteRepo {
            node_id: self.id,
            owner: self.owner.login,
            name: self.name,
            description: self.description,
            is_private: self.is_private,
            is_archived: self.is_archived,
            is_fork: self.is_fork,
            has_issues: self.has_issues_enabled,
            pushed_at: self.pushed_at.as_deref().and_then(ts),
            viewer_permission: self.viewer_permission.as_deref().and_then(Permission::parse),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GLabel {
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub color: String,
    pub description: Option<String>,
}

impl From<GLabel> for RemoteLabel {
    fn from(l: GLabel) -> Self {
        RemoteLabel { node_id: l.id, name: l.name, color: l.color, description: l.description }
    }
}

impl From<GLabel> for Label {
    fn from(l: GLabel) -> Self {
        Label { name: l.name, color: l.color, description: l.description }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GMilestone {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub state: String,
    pub due_on: Option<String>,
    pub description: Option<String>,
    pub open: Option<Count>,
    pub done: Option<Count>,
}

impl From<GMilestone> for RemoteMilestone {
    fn from(m: GMilestone) -> Self {
        RemoteMilestone {
            node_id: m.id,
            number: m.number,
            title: m.title,
            state: m.state.to_lowercase(),
            due_on: m.due_on.as_deref().and_then(ts),
            description: m.description,
            open_count: m.open.map(|c| c.total_count).unwrap_or(-1),
            closed_count: m.done.map(|c| c.total_count).unwrap_or(-1),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GReactionGroup {
    pub content: String,
    #[serde(default)]
    pub viewer_has_reacted: bool,
    pub reactors: Option<Count>,
}

pub fn reaction_groups(groups: Vec<GReactionGroup>) -> Vec<ReactionGroup> {
    groups
        .into_iter()
        .filter_map(|g| {
            Some(ReactionGroup {
                content: ReactionContent::parse(&g.content)?,
                count: g.reactors.map(|r| r.total_count).unwrap_or(0),
                viewer_has_reacted: g.viewer_has_reacted,
            })
        })
        .filter(|g| g.count > 0)
        .collect()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GComment {
    pub id: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub body: String,
    #[serde(rename = "bodyHTML")]
    pub body_html: Option<String>,
    pub created_at: String,
    pub updated_at: Option<String>,
    pub last_edited_at: Option<String>,
    #[serde(default)]
    pub is_minimized: bool,
    pub minimized_reason: Option<String>,
    pub author_association: Option<String>,
    #[serde(default)]
    pub viewer_can_update: bool,
    #[serde(default)]
    pub viewer_can_delete: bool,
    #[serde(default)]
    pub viewer_did_author: bool,
    pub author: Option<GActor>,
    pub reaction_groups: Option<Vec<GReactionGroup>>,
}

impl From<GComment> for RemoteComment {
    fn from(c: GComment) -> Self {
        let created = ts(&c.created_at).unwrap_or(0);
        RemoteComment {
            node_id: c.id,
            url: c.url,
            author: c.author.map(Into::into),
            author_association: c.author_association,
            body: c.body,
            body_html: c.body_html,
            created_at: created,
            updated_at: ts_or(&c.updated_at, created),
            edited: c.last_edited_at.is_some(),
            minimized: if c.is_minimized {
                Some(c.minimized_reason.unwrap_or_else(|| "hidden".into()))
            } else {
                None
            },
            viewer_can_update: c.viewer_can_update,
            viewer_can_delete: c.viewer_can_delete,
            viewer_did_author: c.viewer_did_author,
            reactions: c.reaction_groups.map(reaction_groups),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GRepoRef {
    pub id: Option<String>,
    pub name_with_owner: String,
    pub viewer_permission: Option<String>,
    pub merge_commit_allowed: Option<bool>,
    pub squash_merge_allowed: Option<bool>,
    pub rebase_merge_allowed: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GRefNode {
    #[serde(rename = "__typename", default)]
    pub typename: String,
    pub id: Option<String>,
    pub number: Option<i64>,
    pub title: Option<String>,
    pub state: Option<String>,
    pub url: Option<String>,
    pub repository: Option<GRepoRef>,
}

impl GRefNode {
    pub fn into_ref(self) -> Option<RemoteRef> {
        Some(RemoteRef {
            node_id: self.id?,
            kind: if self.typename == "PullRequest" { ItemKind::Pr } else { ItemKind::Issue },
            repo_full_name: self.repository.map(|r| r.name_with_owner).unwrap_or_default(),
            number: self.number?,
            title: self.title.unwrap_or_default(),
            state: ItemState::parse(self.state.as_deref().unwrap_or("open")),
            url: self.url.unwrap_or_default(),
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct SubSummary {
    #[serde(default)]
    pub total: i64,
    #[serde(default)]
    pub completed: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GIssueType {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default, rename = "isEnabled")]
    pub is_enabled: Option<bool>,
}

impl From<GIssueType> for IssueTypeRef {
    fn from(t: GIssueType) -> Self {
        IssueTypeRef { id: t.id, name: t.name, color: t.color, description: t.description }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GReviewer {
    #[serde(rename = "__typename", default)]
    pub typename: String,
    pub login: Option<String>,
    pub slug: Option<String>,
    pub organization: Option<Login>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GReviewRequest {
    pub requested_reviewer: Option<GReviewer>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GReview {
    pub id: String,
    pub state: String,
    #[serde(default)]
    pub body: String,
    #[serde(rename = "bodyHTML", default)]
    pub body_html: String,
    pub submitted_at: Option<String>,
    #[serde(default)]
    pub url: String,
    pub author: Option<GActor>,
}

impl From<GReview> for RemoteReview {
    fn from(r: GReview) -> Self {
        RemoteReview {
            node_id: r.id,
            author: r.author.map(Into::into),
            state: r.state,
            body: r.body,
            body_html: r.body_html,
            submitted_at: ts_or(&r.submitted_at, 0),
            url: r.url,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GRollup {
    pub state: Option<String>,
    pub contexts: Option<Connection<GCheckContext>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GCheckContext {
    #[serde(rename = "__typename", default)]
    pub typename: String,
    pub name: Option<String>,
    pub status: Option<String>,
    pub conclusion: Option<String>,
    pub details_url: Option<String>,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    pub title: Option<String>,
    pub context: Option<String>,
    pub state: Option<String>,
    pub target_url: Option<String>,
    pub description: Option<String>,
    pub created_at: Option<String>,
}

impl GCheckContext {
    fn into_check(self) -> Option<Check> {
        if self.typename == "StatusContext" {
            let state = ChecksState::parse(self.state.as_deref()?).unwrap_or(ChecksState::Neutral);
            return Some(Check {
                name: self.context?,
                status: if state == ChecksState::Pending {
                    CheckStatus::InProgress
                } else {
                    CheckStatus::Completed
                },
                state,
                url: self.target_url,
                summary: self.description,
                started_at: self.created_at.as_deref().and_then(ts),
                completed_at: None,
            });
        }
        let status = match self.status.as_deref() {
            Some("QUEUED") | Some("WAITING") | Some("PENDING") | Some("REQUESTED") => CheckStatus::Queued,
            Some("IN_PROGRESS") => CheckStatus::InProgress,
            _ => CheckStatus::Completed,
        };
        let state = match (status, self.conclusion.as_deref()) {
            (CheckStatus::Completed, Some(c)) => ChecksState::parse(c).unwrap_or(ChecksState::Neutral),
            (CheckStatus::Completed, None) => ChecksState::Neutral,
            _ => ChecksState::Pending,
        };
        Some(Check {
            name: self.name?,
            status,
            state,
            url: self.details_url,
            summary: self.title,
            started_at: self.started_at.as_deref().and_then(ts),
            completed_at: self.completed_at.as_deref().and_then(ts),
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct AutoMerge {
    #[serde(rename = "enabledAt")]
    pub enabled_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GItem {
    #[serde(rename = "__typename", default)]
    pub typename: String,
    pub id: Option<String>,
    pub number: Option<i64>,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(rename = "bodyHTML")]
    pub body_html: Option<String>,
    pub state: Option<String>,
    pub state_reason: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub closed_at: Option<String>,
    pub merged_at: Option<String>,
    #[serde(default)]
    pub locked: bool,
    pub author_association: Option<String>,
    #[serde(default)]
    pub viewer_can_update: bool,
    #[serde(default)]
    pub viewer_did_author: bool,
    pub viewer_can_close: Option<bool>,
    pub viewer_can_reopen: Option<bool>,
    pub author: Option<GActor>,
    pub repository: Option<GRepoRef>,
    pub milestone: Option<GMilestone>,
    pub labels: Option<Connection<GLabel>>,
    pub assignees: Option<Connection<GActor>>,
    pub comments: Option<Connection<GComment>>,
    pub reactions: Option<Count>,
    pub parent: Option<GRefNode>,
    pub sub_issues_summary: Option<SubSummary>,
    pub issue_type: Option<GIssueType>,
    pub is_draft: Option<bool>,
    pub base_ref_name: Option<String>,
    pub head_ref_name: Option<String>,
    pub head_ref_oid: Option<String>,
    pub mergeable: Option<String>,
    pub merge_state_status: Option<String>,
    pub review_decision: Option<String>,
    pub additions: Option<i64>,
    pub deletions: Option<i64>,
    pub changed_files: Option<i64>,
    pub commits: Option<Count>,
    pub auto_merge_request: Option<AutoMerge>,
    pub review_requests: Option<Connection<GReviewRequest>>,
    pub latest_opinionated_reviews: Option<Connection<GReview>>,
    pub status_check_rollup: Option<GRollup>,
    pub reaction_groups: Option<Vec<GReactionGroup>>,
    pub all_comments: Option<Connection<GComment>>,
    pub timeline_items: Option<Connection<GEvent>>,
    pub sub_issues: Option<Connection<GRefNode>>,
    pub reviews: Option<Connection<GReview>>,
    pub checks: Option<GRollup>,
}

impl GItem {
    pub fn is_pr(&self) -> bool {
        self.typename == "PullRequest" || self.is_draft.is_some()
    }

    pub fn into_remote(mut self) -> Option<RemoteItem> {
        let kind = if self.is_pr() { ItemKind::Pr } else { ItemKind::Issue };
        let created = ts_or(&self.created_at, 0);
        let updated = ts_or(&self.updated_at, created);
        let state = ItemState::parse(self.state.as_deref().unwrap_or("open"));
        let comments = self.comments.take();
        let comment_count = comments.as_ref().map(|c| c.total_count).unwrap_or(0);
        let last_comments: Vec<RemoteComment> =
            comments.map(|c| c.items().map(Into::into).collect()).unwrap_or_default();
        let pr = if kind == ItemKind::Pr {
            Some(RemotePr {
                draft: self.is_draft.unwrap_or(false),
                base_ref: self.base_ref_name.take().unwrap_or_default(),
                head_ref: self.head_ref_name.take().unwrap_or_default(),
                head_oid: self.head_ref_oid.take().unwrap_or_default(),
                merged_at: self.merged_at.as_deref().and_then(ts),
                mergeable: self.mergeable.take().unwrap_or_else(|| "UNKNOWN".into()),
                merge_state: self.merge_state_status.take().unwrap_or_default(),
                review_decision: self.review_decision.take(),
                checks_state: self.status_check_rollup.as_ref().and_then(|r| r.state.clone()),
                additions: self.additions.unwrap_or(0),
                deletions: self.deletions.unwrap_or(0),
                changed_files: self.changed_files.unwrap_or(0),
                commits: self.commits.as_ref().map(|c| c.total_count).unwrap_or(0),
                auto_merge: self.auto_merge_request.as_ref().is_some_and(|a| a.enabled_at.is_some()),
                viewer_can_merge: self
                    .repository
                    .as_ref()
                    .and_then(|r| r.viewer_permission.as_deref())
                    .and_then(Permission::parse)
                    .is_some_and(|p| p.can_write()),
                review_requests: self
                    .review_requests
                    .take()
                    .map(|c| {
                        c.items()
                            .filter_map(|r| r.requested_reviewer)
                            .filter_map(|r| match r.typename.as_str() {
                                "Team" => Some(RemoteReviewRequest {
                                    reviewer: format!(
                                        "{}/{}",
                                        r.organization.and_then(|o| o.login).unwrap_or_default(),
                                        r.slug.unwrap_or_default()
                                    ),
                                    is_team: true,
                                }),
                                _ => r.login.map(|l| RemoteReviewRequest { reviewer: l, is_team: false }),
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
                latest_reviews: self
                    .latest_opinionated_reviews
                    .take()
                    .map(|c| c.items().map(Into::into).collect())
                    .unwrap_or_default(),
            })
        } else {
            None
        };
        Some(RemoteItem {
            node_id: self.id?,
            kind,
            number: self.number?,
            url: self.url,
            title: self.title,
            body: self.body,
            body_html: self.body_html,
            state,
            state_reason: self.state_reason.as_deref().and_then(StateReason::parse),
            author: self.author.map(Into::into),
            author_association: self.author_association,
            created_at: created,
            updated_at: updated,
            closed_at: self.closed_at.as_deref().and_then(ts).or(self.merged_at.as_deref().and_then(ts)),
            locked: self.locked,
            milestone: self.milestone.map(Into::into),
            issue_type: self.issue_type.map(Into::into),
            parent: self.parent.and_then(GRefNode::into_ref),
            sub_total: self.sub_issues_summary.as_ref().map(|s| s.total).unwrap_or(0),
            sub_completed: self.sub_issues_summary.as_ref().map(|s| s.completed).unwrap_or(0),
            comment_count,
            reaction_count: self.reactions.map(|r| r.total_count).unwrap_or(0),
            labels: self.labels.map(|c| c.items().map(Into::into).collect()).unwrap_or_default(),
            assignees: self.assignees.map(|c| c.items().map(Into::into).collect()).unwrap_or_default(),
            last_comments,
            viewer_can_update: self.viewer_can_update,
            viewer_did_author: self.viewer_did_author,
            viewer_can_close: self.viewer_can_close,
            viewer_can_reopen: self.viewer_can_reopen,
            pr,
        })
    }

    pub fn repo_node(&self) -> Option<&str> {
        self.repository.as_ref().and_then(|r| r.id.as_deref())
    }

    pub fn into_detail(mut self, extra_comments: Vec<GComment>, complete: bool) -> Option<RemoteDetail> {
        let mut comments: Vec<RemoteComment> =
            self.all_comments.take().map(|c| c.items().map(Into::into).collect()).unwrap_or_default();
        comments.extend(extra_comments.into_iter().map(Into::into));
        let reactions = self.reaction_groups.take().map(reaction_groups).unwrap_or_default();
        let timeline = self
            .timeline_items
            .take()
            .map(|c| c.items().filter_map(GEvent::into_event).collect())
            .unwrap_or_default();
        let reviews = self.reviews.take().map(|c| c.items().map(Into::into).collect()).unwrap_or_default();
        let checks = self
            .checks
            .take()
            .and_then(|r| r.contexts)
            .map(|c| c.items().filter_map(GCheckContext::into_check).collect())
            .unwrap_or_default();
        let sub_issues = self
            .sub_issues
            .take()
            .map(|c| c.items().filter_map(GRefNode::into_ref).collect())
            .unwrap_or_default();
        let mut merge_methods = Vec::new();
        if let Some(r) = &self.repository {
            if r.merge_commit_allowed.unwrap_or(true) {
                merge_methods.push(MergeMethod::Merge);
            }
            if r.squash_merge_allowed.unwrap_or(true) {
                merge_methods.push(MergeMethod::Squash);
            }
            if r.rebase_merge_allowed.unwrap_or(true) {
                merge_methods.push(MergeMethod::Rebase);
            }
        }
        let item = self.into_remote()?;
        Some(RemoteDetail {
            item,
            comments,
            comments_complete: complete,
            reactions,
            timeline,
            reviews,
            checks,
            sub_issues,
            merge_methods,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GEvent {
    #[serde(rename = "__typename", default)]
    pub typename: String,
    pub id: Option<String>,
    pub created_at: Option<String>,
    pub actor: Option<Login>,
    pub label: Option<GLabel>,
    pub assignee: Option<Login>,
    pub state_reason: Option<String>,
    pub previous_title: Option<String>,
    pub current_title: Option<String>,
    pub source: Option<GRefNode>,
    pub milestone_title: Option<String>,
    pub requested_reviewer: Option<GReviewer>,
    pub commit: Option<GCommit>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GCommit {
    #[serde(rename = "abbreviatedOid")]
    pub abbreviated_oid: Option<String>,
}

impl GEvent {
    fn into_event(self) -> Option<(String, TimelineEvent)> {
        let id = self.id?;
        let at = self.created_at.as_deref().and_then(ts)?;
        let actor = self.actor.and_then(|a| a.login);
        let ev = match self.typename.as_str() {
            "LabeledEvent" => TimelineEvent::Labeled { actor, at, label: self.label?.into() },
            "UnlabeledEvent" => TimelineEvent::Unlabeled { actor, at, label: self.label?.into() },
            "AssignedEvent" => TimelineEvent::Assigned { actor, at, assignee: self.assignee?.login? },
            "UnassignedEvent" => TimelineEvent::Unassigned { actor, at, assignee: self.assignee?.login? },
            "ClosedEvent" => TimelineEvent::Closed {
                actor,
                at,
                reason: self.state_reason.as_deref().and_then(StateReason::parse),
            },
            "ReopenedEvent" => TimelineEvent::Reopened { actor, at },
            "RenamedTitleEvent" => {
                TimelineEvent::Renamed { actor, at, from: self.previous_title?, to: self.current_title? }
            }
            "CrossReferencedEvent" => {
                let r = self.source?.into_ref()?;
                TimelineEvent::CrossReferenced {
                    actor,
                    at,
                    source: zis_model::ItemRef {
                        id: None,
                        kind: r.kind,
                        repo_full_name: r.repo_full_name,
                        number: r.number,
                        title: r.title,
                        state: r.state,
                        url: r.url,
                    },
                }
            }
            "MilestonedEvent" => TimelineEvent::Milestoned { actor, at, title: self.milestone_title? },
            "DemilestonedEvent" => TimelineEvent::Demilestoned { actor, at, title: self.milestone_title? },
            "ReviewRequestedEvent" => {
                let r = self.requested_reviewer?;
                TimelineEvent::ReviewRequested { actor, at, reviewer: r.login.or(r.slug)? }
            }
            "MergedEvent" => {
                TimelineEvent::Merged { actor, at, commit: self.commit.and_then(|c| c.abbreviated_oid) }
            }
            "ReadyForReviewEvent" => TimelineEvent::ReadyForReview { actor, at },
            "ConvertToDraftEvent" => TimelineEvent::ConvertedToDraft { actor, at },
            "HeadRefForcePushedEvent" => TimelineEvent::ForcePushed { actor, at },
            _ => return None,
        };
        Some((id, ev))
    }
}
