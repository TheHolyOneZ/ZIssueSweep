use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use super::client::GitHub;
use super::queries;
use super::types::{
    Connection, GqlAssignable, GqlComment, GqlIssue, GqlLabel, GqlRateLimit, GqlReactionGroup,
    GqlRepo, GqlTimelineItem, GqlViewer,
};
use crate::error::{Error, Result};
use crate::models::{
    AssignableUser, CloseReason, Comment, Label, LabelInput, RateLimit, ReactionContent, Viewer,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ViewerData {
    viewer: GqlViewer,
    rate_limit: Option<GqlRateLimit>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OwnedData {
    viewer: OwnedViewer,
    rate_limit: Option<GqlRateLimit>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OwnedViewer {
    #[serde(alias = "repositoriesContributedTo")]
    repositories: Connection<GqlRepo>,
}

#[derive(Deserialize)]
struct RepoByNameData {
    repository: Option<GqlRepo>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GqlIssueDetail {
    #[serde(flatten)]
    pub issue: GqlIssue,
    #[serde(default)]
    pub body: String,
    #[serde(rename = "bodyHTML", default)]
    pub body_html: String,
    #[serde(default)]
    pub viewer_can_update: bool,
    #[serde(default)]
    pub viewer_did_author: bool,
    #[serde(default)]
    pub reaction_groups: Vec<GqlReactionGroup>,
    #[serde(default)]
    pub thread: Connection<GqlComment>,
    #[serde(default)]
    pub timeline_items: Connection<GqlTimelineItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DetailData {
    node: Option<GqlIssueDetail>,
    rate_limit: Option<GqlRateLimit>,
}

#[derive(Deserialize)]
struct ThreadNode {
    #[serde(default)]
    thread: Connection<GqlComment>,
}

#[derive(Deserialize)]
struct NodeData<T> {
    node: Option<T>,
}

#[derive(Deserialize)]
struct LabelsNode {
    #[serde(default)]
    labels: Connection<GqlLabel>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AssignableNode {
    #[serde(default, alias = "mentionableUsers")]
    assignable_users: Connection<GqlAssignable>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddCommentData {
    add_comment: AddCommentPayload,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddCommentPayload {
    comment_edge: CommentEdge,
}

#[derive(Deserialize)]
struct CommentEdge {
    node: GqlComment,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCommentData {
    update_issue_comment: UpdateCommentPayload,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCommentPayload {
    issue_comment: GqlComment,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateIssueData {
    create_issue: CreateIssuePayload,
}

#[derive(Deserialize)]
struct CreateIssuePayload {
    issue: GqlIssue,
}

#[derive(Deserialize)]
struct RestLabel {
    node_id: String,
    name: String,
    color: String,
    description: Option<String>,
}

impl From<RestLabel> for Label {
    fn from(value: RestLabel) -> Self {
        Label {
            id: value.node_id,
            name: value.name,
            color: value.color,
            description: value.description.filter(|d| !d.is_empty()),
        }
    }
}

#[derive(Deserialize)]
struct UserIdData {
    user: Option<IdOnly>,
}

#[derive(Deserialize)]
struct IdOnly {
    id: String,
}

pub struct DetailFetch {
    pub detail: GqlIssueDetail,
    pub comments: Vec<GqlComment>,
    pub rate_limit: Option<RateLimit>,
}

fn encode_path(segment: &str) -> String {
    segment
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub fn normalize_color(color: &str) -> String {
    let hex: String = color.trim().trim_start_matches('#').chars().filter(char::is_ascii_hexdigit).collect();
    match hex.len() {
        3 => hex.chars().flat_map(|c| [c, c]).collect::<String>().to_lowercase(),
        6 => hex.to_lowercase(),
        _ => "ededed".into(),
    }
}

impl GitHub {
    pub async fn viewer(&self) -> Result<(Viewer, Option<RateLimit>)> {
        let data: ViewerData = self.graphql(queries::VIEWER, json!({})).await?;
        Ok((data.viewer.into(), data.rate_limit.map(Into::into)))
    }

    async fn paged_repos(&self, query: &str) -> Result<(Vec<GqlRepo>, Option<RateLimit>)> {
        let mut out = Vec::new();
        let mut after: Option<String> = None;
        let mut rate = None;
        for _ in 0..50 {
            let data: OwnedData = self.graphql(query, json!({ "after": after })).await?;
            rate = data.rate_limit.map(Into::into).or(rate);
            let next = data.viewer.repositories.next_cursor();
            out.extend(data.viewer.repositories.items());
            match next {
                Some(cursor) => after = Some(cursor),
                None => break,
            }
        }
        Ok((out, rate))
    }

    pub async fn owned_repos(&self) -> Result<(Vec<GqlRepo>, Option<RateLimit>)> {
        self.paged_repos(&queries::owned_repos()).await
    }

    pub async fn contributed_repos(&self) -> Result<(Vec<GqlRepo>, Option<RateLimit>)> {
        self.paged_repos(&queries::contributed_repos()).await
    }

    pub async fn repo_by_name(&self, owner: &str, name: &str) -> Result<GqlRepo> {
        let data: RepoByNameData =
            self.graphql(&queries::repo_by_name(), json!({ "owner": owner, "name": name })).await?;
        data.repository.ok_or_else(|| Error::NotFound(format!("{owner}/{name}")))
    }

    pub async fn issue_detail(&self, id: &str) -> Result<DetailFetch> {
        let data: DetailData =
            self.graphql(&queries::issue_detail(), json!({ "id": id, "after": Value::Null })).await?;
        let mut detail = data.node.ok_or_else(|| Error::NotFound(format!("issue {id}")))?;
        let mut cursor = detail.thread.next_cursor();
        let mut comments = std::mem::take(&mut detail.thread).items();
        let query = queries::more_comments();
        let mut guard = 0;
        while let Some(after) = cursor.take() {
            guard += 1;
            if guard > 30 {
                break;
            }
            let page: NodeData<ThreadNode> =
                self.graphql(&query, json!({ "id": id, "after": after })).await?;
            let Some(node) = page.node else { break };
            cursor = node.thread.next_cursor();
            comments.extend(node.thread.items());
        }
        Ok(DetailFetch { detail, comments, rate_limit: data.rate_limit.map(Into::into) })
    }

    pub async fn repo_labels(&self, repo_id: &str) -> Result<Vec<Label>> {
        let query = queries::repo_labels();
        let mut out = Vec::new();
        let mut after: Option<String> = None;
        for _ in 0..20 {
            let data: NodeData<LabelsNode> =
                self.graphql(&query, json!({ "id": repo_id, "after": after })).await?;
            let Some(node) = data.node else { break };
            let next = node.labels.next_cursor();
            out.extend(node.labels.items().into_iter().map(Label::from));
            match next {
                Some(c) => after = Some(c),
                None => break,
            }
        }
        Ok(out)
    }

    pub async fn assignable_users(&self, repo_id: &str, query: Option<&str>) -> Result<Vec<AssignableUser>> {
        let data: NodeData<AssignableNode> = self
            .graphql(queries::ASSIGNABLE_USERS, json!({ "id": repo_id, "query": query }))
            .await?;
        Ok(data
            .node
            .map(|n| n.assignable_users.items().into_iter().map(Into::into).collect())
            .unwrap_or_default())
    }

    pub async fn mentionable_users(&self, repo_id: &str, query: Option<&str>) -> Result<Vec<AssignableUser>> {
        let data: NodeData<AssignableNode> = self
            .graphql(queries::MENTIONABLE_USERS, json!({ "id": repo_id, "query": query }))
            .await?;
        Ok(data
            .node
            .map(|n| n.assignable_users.items().into_iter().map(Into::into).collect())
            .unwrap_or_default())
    }

    pub async fn user_id(&self, login: &str) -> Result<String> {
        let data: UserIdData = self.graphql(queries::USER_ID, json!({ "login": login })).await?;
        data.user.map(|u| u.id).ok_or_else(|| Error::NotFound(format!("user {login}")))
    }

    pub async fn add_comment(&self, subject_id: &str, body: &str) -> Result<Comment> {
        let data: AddCommentData = self
            .graphql(&queries::add_comment(), json!({ "subjectId": subject_id, "body": body }))
            .await?;
        Ok(data.add_comment.comment_edge.node.into())
    }

    pub async fn update_comment(&self, id: &str, body: &str) -> Result<Comment> {
        let data: UpdateCommentData =
            self.graphql(&queries::update_comment(), json!({ "id": id, "body": body })).await?;
        Ok(data.update_issue_comment.issue_comment.into())
    }

    pub async fn delete_comment(&self, id: &str) -> Result<()> {
        let _: Value = self.graphql(queries::DELETE_COMMENT, json!({ "id": id })).await?;
        Ok(())
    }

    pub async fn set_reaction(&self, subject_id: &str, content: ReactionContent, on: bool) -> Result<()> {
        let query = if on { queries::ADD_REACTION } else { queries::REMOVE_REACTION };
        let _: Value = self
            .graphql(query, json!({ "subjectId": subject_id, "content": content.as_graphql() }))
            .await?;
        Ok(())
    }

    pub async fn add_labels(&self, id: &str, label_ids: &[String]) -> Result<()> {
        if label_ids.is_empty() {
            return Ok(());
        }
        let _: Value = self.graphql(queries::ADD_LABELS, json!({ "id": id, "labelIds": label_ids })).await?;
        Ok(())
    }

    pub async fn remove_labels(&self, id: &str, label_ids: &[String]) -> Result<()> {
        if label_ids.is_empty() {
            return Ok(());
        }
        let _: Value =
            self.graphql(queries::REMOVE_LABELS, json!({ "id": id, "labelIds": label_ids })).await?;
        Ok(())
    }

    pub async fn add_assignees(&self, id: &str, user_ids: &[String]) -> Result<()> {
        if user_ids.is_empty() {
            return Ok(());
        }
        let _: Value =
            self.graphql(queries::ADD_ASSIGNEES, json!({ "id": id, "assigneeIds": user_ids })).await?;
        Ok(())
    }

    pub async fn remove_assignees(&self, id: &str, user_ids: &[String]) -> Result<()> {
        if user_ids.is_empty() {
            return Ok(());
        }
        let _: Value =
            self.graphql(queries::REMOVE_ASSIGNEES, json!({ "id": id, "assigneeIds": user_ids })).await?;
        Ok(())
    }

    pub async fn close_issue(&self, id: &str, reason: CloseReason) -> Result<()> {
        let _: Value = self
            .graphql(queries::CLOSE_ISSUE, json!({ "id": id, "reason": reason.as_graphql() }))
            .await?;
        Ok(())
    }

    pub async fn reopen_issue(&self, id: &str) -> Result<()> {
        let _: Value = self.graphql(queries::REOPEN_ISSUE, json!({ "id": id })).await?;
        Ok(())
    }

    pub async fn update_issue(&self, id: &str, title: Option<&str>, body: Option<&str>) -> Result<()> {
        let _: Value = self
            .graphql(queries::UPDATE_ISSUE, json!({ "id": id, "title": title, "body": body }))
            .await?;
        Ok(())
    }

    pub async fn create_issue(
        &self,
        repo_id: &str,
        title: &str,
        body: &str,
        label_ids: &[String],
        assignee_ids: &[String],
    ) -> Result<GqlIssue> {
        let data: CreateIssueData = self
            .graphql(
                &queries::create_issue(),
                json!({
                    "repositoryId": repo_id,
                    "title": title,
                    "body": body,
                    "labelIds": label_ids,
                    "assigneeIds": assignee_ids,
                }),
            )
            .await?;
        Ok(data.create_issue.issue)
    }

    pub async fn create_label(&self, full_name: &str, input: &LabelInput) -> Result<Label> {
        let body = json!({
            "name": input.name.trim(),
            "color": normalize_color(&input.color),
            "description": input.description.clone().unwrap_or_default(),
        });
        let label: RestLabel =
            self.rest(Method::POST, &format!("/repos/{full_name}/labels"), Some(&body)).await?;
        Ok(label.into())
    }

    pub async fn update_label(&self, full_name: &str, current_name: &str, input: &LabelInput) -> Result<Label> {
        let body = json!({
            "new_name": input.name.trim(),
            "color": normalize_color(&input.color),
            "description": input.description.clone().unwrap_or_default(),
        });
        let label: RestLabel = self
            .rest(
                Method::PATCH,
                &format!("/repos/{full_name}/labels/{}", encode_path(current_name)),
                Some(&body),
            )
            .await?;
        Ok(label.into())
    }

    pub async fn delete_label(&self, full_name: &str, name: &str) -> Result<()> {
        self.rest_empty(Method::DELETE, &format!("/repos/{full_name}/labels/{}", encode_path(name)), None)
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colors_normalize() {
        assert_eq!(normalize_color("#FFAA00"), "ffaa00");
        assert_eq!(normalize_color("f0a"), "ff00aa");
        assert_eq!(normalize_color("nope"), "ededed");
    }

    #[test]
    fn label_names_are_path_encoded() {
        assert_eq!(encode_path("good first issue"), "good%20first%20issue");
        assert_eq!(encode_path("type/bug"), "type%2Fbug");
    }

    #[test]
    fn detail_payload_parses() {
        let raw = include_str!("../../tests/fixtures/detail.json");
        let data: DetailData = serde_json::from_str(raw).unwrap();
        let node = data.node.unwrap();
        assert_eq!(node.issue.number, 42);
        assert_eq!(node.thread.items().len(), 2);
        let events: Vec<_> = node.timeline_items.items().into_iter().filter_map(|t| t.into_event()).collect();
        assert_eq!(events.len(), 3);
    }
}
