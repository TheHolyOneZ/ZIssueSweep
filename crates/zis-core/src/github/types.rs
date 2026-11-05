use serde::Deserialize;

use crate::models::{
    Actor, AssignableUser, Comment, Label, RateLimit, ReactionContent, ReactionGroup,
    TimelineEvent, Viewer,
};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInfo {
    pub has_next_page: bool,
    pub end_cursor: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection<T> {
    pub total_count: Option<i64>,
    pub page_info: Option<PageInfo>,
    #[serde(default = "Vec::new")]
    pub nodes: Vec<Option<T>>,
}

impl<T> Default for Connection<T> {
    fn default() -> Self {
        Self { total_count: None, page_info: None, nodes: Vec::new() }
    }
}

impl<T> Connection<T> {
    pub fn items(self) -> Vec<T> {
        self.nodes.into_iter().flatten().collect()
    }

    pub fn next_cursor(&self) -> Option<String> {
        self.page_info
            .as_ref()
            .filter(|p| p.has_next_page)
            .and_then(|p| p.end_cursor.clone())
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct Count {
    #[serde(rename = "totalCount")]
    pub total_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlActor {
    pub login: String,
    #[serde(default)]
    pub avatar_url: String,
}

impl From<GqlActor> for Actor {
    fn from(value: GqlActor) -> Self {
        Actor { login: value.login, avatar_url: value.avatar_url }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlViewer {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
}

impl From<GqlViewer> for Viewer {
    fn from(value: GqlViewer) -> Self {
        Viewer { login: value.login, name: value.name, avatar_url: value.avatar_url }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlRateLimit {
    pub remaining: i64,
    pub limit: i64,
    pub reset_at: String,
}

impl From<GqlRateLimit> for RateLimit {
    fn from(value: GqlRateLimit) -> Self {
        RateLimit { remaining: value.remaining, limit: value.limit, reset_at: value.reset_at }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlLabel {
    pub id: String,
    pub name: String,
    pub color: String,
    pub description: Option<String>,
}

impl From<GqlLabel> for Label {
    fn from(value: GqlLabel) -> Self {
        Label {
            id: value.id,
            name: value.name,
            color: value.color,
            description: value.description.filter(|d| !d.is_empty()),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlOwner {
    pub login: String,
    #[serde(rename = "__typename")]
    pub typename: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlRepo {
    pub id: String,
    pub name: String,
    pub name_with_owner: String,
    pub url: String,
    pub description: Option<String>,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    pub has_issues_enabled: bool,
    pub pushed_at: Option<String>,
    pub viewer_permission: Option<String>,
    pub owner: GqlOwner,
    pub issues: Count,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlRepoRef {
    pub id: String,
    pub name_with_owner: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GqlMilestone {
    pub title: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlLastComment {
    pub author: Option<GqlActor>,
    pub created_at: String,
    #[serde(default)]
    pub body_text: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlIssue {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub state: String,
    pub state_reason: Option<String>,
    pub url: String,
    pub created_at: String,
    pub updated_at: String,
    pub closed_at: Option<String>,
    #[serde(default)]
    pub body_text: String,
    #[serde(default)]
    pub locked: bool,
    pub author: Option<GqlActor>,
    pub repository: Option<GqlRepoRef>,
    #[serde(default)]
    pub labels: Option<Connection<GqlLabel>>,
    #[serde(default)]
    pub assignees: Connection<GqlActor>,
    pub milestone: Option<GqlMilestone>,
    #[serde(default)]
    pub comments: Connection<GqlLastComment>,
    pub reactions: Option<Count>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlReactionGroup {
    pub content: String,
    pub viewer_has_reacted: bool,
    pub reactors: Count,
}

pub fn reaction_groups(groups: Vec<GqlReactionGroup>) -> Vec<ReactionGroup> {
    let mut out: Vec<ReactionGroup> = ReactionContent::ALL
        .iter()
        .map(|c| ReactionGroup { content: *c, count: 0, viewer_has_reacted: false })
        .collect();
    for group in groups {
        if let Some(slot) = out.iter_mut().find(|r| r.content.as_graphql() == group.content) {
            slot.count = group.reactors.total_count;
            slot.viewer_has_reacted = group.viewer_has_reacted;
        }
    }
    out
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlComment {
    pub id: String,
    pub url: String,
    pub body: String,
    #[serde(rename = "bodyHTML")]
    pub body_html: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_edited_at: Option<String>,
    #[serde(default)]
    pub is_minimized: bool,
    pub minimized_reason: Option<String>,
    #[serde(default)]
    pub viewer_did_author: bool,
    #[serde(default)]
    pub viewer_can_update: bool,
    #[serde(default)]
    pub viewer_can_delete: bool,
    pub author_association: Option<String>,
    pub author: Option<GqlActor>,
    #[serde(default)]
    pub reaction_groups: Vec<GqlReactionGroup>,
}

pub const REPLY_MARKER_PREFIX: &str = "<!-- zis:reply-to:";

pub fn parse_reply_marker(body: &str) -> Option<String> {
    let start = body.find(REPLY_MARKER_PREFIX)? + REPLY_MARKER_PREFIX.len();
    let rest = &body[start..];
    let end = rest.find("-->")?;
    let id = rest[..end].trim();
    (!id.is_empty()).then(|| id.to_string())
}

impl From<GqlComment> for Comment {
    fn from(value: GqlComment) -> Self {
        let reply_to = parse_reply_marker(&value.body);
        Comment {
            id: value.id,
            url: value.url,
            author: value.author.map(Into::into),
            author_association: value.author_association,
            body: value.body,
            body_html: value.body_html,
            created_at: value.created_at,
            updated_at: value.updated_at,
            last_edited_at: value.last_edited_at,
            is_minimized: value.is_minimized,
            minimized_reason: value.minimized_reason,
            viewer_did_author: value.viewer_did_author,
            viewer_can_update: value.viewer_can_update,
            viewer_can_delete: value.viewer_can_delete,
            reactions: reaction_groups(value.reaction_groups),
            reply_to,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlSourceRepo {
    pub name_with_owner: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlSource {
    #[serde(rename = "__typename")]
    pub typename: String,
    pub title: Option<String>,
    pub url: Option<String>,
    pub number: Option<i64>,
    pub repository: Option<GqlSourceRepo>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlTimelineItem {
    #[serde(rename = "__typename")]
    pub typename: String,
    pub id: Option<String>,
    pub created_at: Option<String>,
    pub actor: Option<GqlActor>,
    pub label: Option<GqlLabel>,
    pub assignee: Option<GqlActor>,
    pub state_reason: Option<String>,
    pub previous_title: Option<String>,
    pub current_title: Option<String>,
    pub milestone_title: Option<String>,
    pub source: Option<GqlSource>,
}

impl GqlTimelineItem {
    pub fn into_event(self) -> Option<TimelineEvent> {
        let id = self.id?;
        let created_at = self.created_at?;
        let actor = self.actor.map(Actor::from);
        Some(match self.typename.as_str() {
            "LabeledEvent" => {
                TimelineEvent::Labeled { id, created_at, actor, label: self.label?.into() }
            }
            "UnlabeledEvent" => {
                TimelineEvent::Unlabeled { id, created_at, actor, label: self.label?.into() }
            }
            "AssignedEvent" => TimelineEvent::Assigned {
                id,
                created_at,
                actor,
                assignee: self.assignee.map(Into::into),
            },
            "UnassignedEvent" => TimelineEvent::Unassigned {
                id,
                created_at,
                actor,
                assignee: self.assignee.map(Into::into),
            },
            "ClosedEvent" => {
                TimelineEvent::Closed { id, created_at, actor, state_reason: self.state_reason }
            }
            "ReopenedEvent" => TimelineEvent::Reopened { id, created_at, actor },
            "RenamedTitleEvent" => TimelineEvent::Renamed {
                id,
                created_at,
                actor,
                previous_title: self.previous_title.unwrap_or_default(),
                current_title: self.current_title.unwrap_or_default(),
            },
            "MilestonedEvent" => TimelineEvent::Milestoned {
                id,
                created_at,
                actor,
                milestone: self.milestone_title.unwrap_or_default(),
            },
            "CrossReferencedEvent" => {
                let source = self.source?;
                TimelineEvent::CrossReferenced {
                    id,
                    created_at,
                    actor,
                    is_pull_request: source.typename == "PullRequest",
                    source_title: source.title.unwrap_or_default(),
                    source_url: source.url.unwrap_or_default(),
                    source_number: source.number.unwrap_or_default(),
                    source_repo: source.repository.map(|r| r.name_with_owner).unwrap_or_default(),
                }
            }
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlAssignable {
    pub id: String,
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
}

impl From<GqlAssignable> for AssignableUser {
    fn from(value: GqlAssignable) -> Self {
        AssignableUser {
            id: value.id,
            login: value.login,
            name: value.name.filter(|n| !n.is_empty()),
            avatar_url: value.avatar_url,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reply_marker_roundtrip() {
        let body = "> quoted\n\n@octo thanks\n\n<!-- zis:reply-to:IC_kwDO123 -->";
        assert_eq!(parse_reply_marker(body).as_deref(), Some("IC_kwDO123"));
        assert_eq!(parse_reply_marker("plain body"), None);
        assert_eq!(parse_reply_marker("<!-- zis:reply-to: -->"), None);
    }

    #[test]
    fn reaction_groups_fill_all_eight() {
        let groups = vec![GqlReactionGroup {
            content: "HEART".into(),
            viewer_has_reacted: true,
            reactors: Count { total_count: 3 },
        }];
        let out = reaction_groups(groups);
        assert_eq!(out.len(), 8);
        let heart = out.iter().find(|r| r.content == ReactionContent::Heart).unwrap();
        assert_eq!(heart.count, 3);
        assert!(heart.viewer_has_reacted);
    }
}
