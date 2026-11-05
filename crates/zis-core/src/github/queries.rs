pub const ACTOR: &str = "login avatarUrl";

pub const RATE_LIMIT: &str = "rateLimit { remaining limit resetAt }";

pub const LABEL_FIELDS: &str = "id name color description";

pub const ISSUE_FIELDS: &str = r#"
fragment IssueFields on Issue {
  id number title state stateReason url createdAt updatedAt closedAt bodyText locked
  author { login avatarUrl }
  repository { id nameWithOwner }
  labels(first: 30) { nodes { id name color description } }
  assignees(first: 10) { nodes { login avatarUrl } }
  milestone { title }
  comments(last: 1) { totalCount nodes { author { login avatarUrl } createdAt bodyText } }
  reactions { totalCount }
}
"#;

pub const COMMENT_FIELDS: &str = r#"
fragment CommentFields on IssueComment {
  id url body bodyHTML createdAt updatedAt lastEditedAt isMinimized minimizedReason
  viewerDidAuthor viewerCanUpdate viewerCanDelete authorAssociation
  author { login avatarUrl }
  reactionGroups { content viewerHasReacted reactors { totalCount } }
}
"#;

pub const VIEWER: &str = r#"
query Viewer {
  viewer { login name avatarUrl }
  rateLimit { remaining limit resetAt }
}
"#;

pub const REPO_FIELDS: &str = r#"
fragment RepoFields on Repository {
  id name nameWithOwner url description isPrivate isArchived isFork hasIssuesEnabled pushedAt viewerPermission
  owner { login __typename }
  issues(states: OPEN) { totalCount }
}
"#;

pub fn owned_repos() -> String {
    format!(
        r#"
query OwnedRepos($after: String) {{
  viewer {{
    repositories(first: 100, after: $after, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: {{ field: PUSHED_AT, direction: DESC }}) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ ...RepoFields }}
    }}
  }}
  {RATE_LIMIT}
}}
{REPO_FIELDS}"#
    )
}

pub fn contributed_repos() -> String {
    format!(
        r#"
query ContributedRepos($after: String) {{
  viewer {{
    repositoriesContributedTo(first: 100, after: $after, includeUserRepositories: true, contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, PULL_REQUEST_REVIEW]) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ ...RepoFields }}
    }}
  }}
  {RATE_LIMIT}
}}
{REPO_FIELDS}"#
    )
}

pub fn repo_by_name() -> String {
    format!(
        r#"
query RepoByName($owner: String!, $name: String!) {{
  repository(owner: $owner, name: $name) {{ ...RepoFields }}
}}
{REPO_FIELDS}"#
    )
}

pub struct SweepTarget<'a> {
    pub alias: String,
    pub repo_id: &'a str,
    pub since: Option<&'a str>,
    pub states: Option<&'a str>,
    pub after: Option<&'a str>,
}

pub fn sweep_batch(targets: &[SweepTarget<'_>], page_size: u32) -> String {
    let mut body = String::from("query Sweep {\n  ");
    body.push_str(RATE_LIMIT);
    body.push('\n');
    for target in targets {
        let mut args = vec![
            format!("first: {page_size}"),
            "orderBy: { field: UPDATED_AT, direction: DESC }".to_string(),
        ];
        if let Some(states) = target.states {
            args.push(format!("states: [{states}]"));
        }
        if let Some(since) = target.since {
            args.push(format!("filterBy: {{ since: {} }}", quote(since)));
        }
        if let Some(after) = target.after {
            args.push(format!("after: {}", quote(after)));
        }
        body.push_str(&format!(
            "  {alias}: node(id: {id}) {{ ... on Repository {{ id issues({args}) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ ...IssueFields }} }} }} }}\n",
            alias = target.alias,
            id = quote(target.repo_id),
            args = args.join(", "),
        ));
    }
    body.push_str("}\n");
    body.push_str(ISSUE_FIELDS);
    body
}

pub fn issue_detail() -> String {
    format!(
        r#"
query IssueDetail($id: ID!, $after: String) {{
  {RATE_LIMIT}
  node(id: $id) {{
    ... on Issue {{
      ...IssueFields
      body bodyHTML viewerCanUpdate viewerDidAuthor
      reactionGroups {{ content viewerHasReacted reactors {{ totalCount }} }}
      thread: comments(first: 100, after: $after) {{
        totalCount
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...CommentFields }}
      }}
      timelineItems(last: 100, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, ASSIGNED_EVENT, UNASSIGNED_EVENT, CLOSED_EVENT, REOPENED_EVENT, RENAMED_TITLE_EVENT, CROSS_REFERENCED_EVENT, MILESTONED_EVENT]) {{
        nodes {{
          __typename
          ... on LabeledEvent {{ id createdAt actor {{ {ACTOR} }} label {{ {LABEL_FIELDS} }} }}
          ... on UnlabeledEvent {{ id createdAt actor {{ {ACTOR} }} label {{ {LABEL_FIELDS} }} }}
          ... on AssignedEvent {{ id createdAt actor {{ {ACTOR} }} assignee {{ ... on Actor {{ {ACTOR} }} }} }}
          ... on UnassignedEvent {{ id createdAt actor {{ {ACTOR} }} assignee {{ ... on Actor {{ {ACTOR} }} }} }}
          ... on ClosedEvent {{ id createdAt actor {{ {ACTOR} }} stateReason }}
          ... on ReopenedEvent {{ id createdAt actor {{ {ACTOR} }} }}
          ... on RenamedTitleEvent {{ id createdAt actor {{ {ACTOR} }} previousTitle currentTitle }}
          ... on MilestonedEvent {{ id createdAt actor {{ {ACTOR} }} milestoneTitle }}
          ... on CrossReferencedEvent {{
            id createdAt actor {{ {ACTOR} }}
            source {{
              __typename
              ... on Issue {{ title url number repository {{ nameWithOwner }} }}
              ... on PullRequest {{ title url number repository {{ nameWithOwner }} }}
            }}
          }}
        }}
      }}
    }}
  }}
}}
{ISSUE_FIELDS}
{COMMENT_FIELDS}"#
    )
}

pub fn more_comments() -> String {
    format!(
        r#"
query MoreComments($id: ID!, $after: String) {{
  node(id: $id) {{
    ... on Issue {{
      thread: comments(first: 100, after: $after) {{
        totalCount
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...CommentFields }}
      }}
    }}
  }}
}}
{COMMENT_FIELDS}"#
    )
}

pub fn repo_labels() -> String {
    format!(
        r#"
query RepoLabels($id: ID!, $after: String) {{
  node(id: $id) {{
    ... on Repository {{
      labels(first: 100, after: $after, orderBy: {{ field: NAME, direction: ASC }}) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ {LABEL_FIELDS} }}
      }}
    }}
  }}
}}"#
    )
}

pub const ASSIGNABLE_USERS: &str = r#"
query AssignableUsers($id: ID!, $query: String) {
  node(id: $id) {
    ... on Repository {
      assignableUsers(first: 30, query: $query) { nodes { id login name avatarUrl } }
    }
  }
}
"#;

pub const MENTIONABLE_USERS: &str = r#"
query MentionableUsers($id: ID!, $query: String) {
  node(id: $id) {
    ... on Repository {
      mentionableUsers(first: 12, query: $query) { nodes { id login name avatarUrl } }
    }
  }
}
"#;

pub fn add_comment() -> String {
    format!(
        r#"
mutation AddComment($subjectId: ID!, $body: String!) {{
  addComment(input: {{ subjectId: $subjectId, body: $body }}) {{
    commentEdge {{ node {{ ...CommentFields }} }}
  }}
}}
{COMMENT_FIELDS}"#
    )
}

pub fn update_comment() -> String {
    format!(
        r#"
mutation UpdateComment($id: ID!, $body: String!) {{
  updateIssueComment(input: {{ id: $id, body: $body }}) {{
    issueComment {{ ...CommentFields }}
  }}
}}
{COMMENT_FIELDS}"#
    )
}

pub const DELETE_COMMENT: &str = r#"
mutation DeleteComment($id: ID!) {
  deleteIssueComment(input: { id: $id }) { clientMutationId }
}
"#;

pub const ADD_REACTION: &str = r#"
mutation AddReaction($subjectId: ID!, $content: ReactionContent!) {
  addReaction(input: { subjectId: $subjectId, content: $content }) { reaction { content } }
}
"#;

pub const REMOVE_REACTION: &str = r#"
mutation RemoveReaction($subjectId: ID!, $content: ReactionContent!) {
  removeReaction(input: { subjectId: $subjectId, content: $content }) { reaction { content } }
}
"#;

pub const ADD_LABELS: &str = r#"
mutation AddLabels($id: ID!, $labelIds: [ID!]!) {
  addLabelsToLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId }
}
"#;

pub const REMOVE_LABELS: &str = r#"
mutation RemoveLabels($id: ID!, $labelIds: [ID!]!) {
  removeLabelsFromLabelable(input: { labelableId: $id, labelIds: $labelIds }) { clientMutationId }
}
"#;

pub const ADD_ASSIGNEES: &str = r#"
mutation AddAssignees($id: ID!, $assigneeIds: [ID!]!) {
  addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $assigneeIds }) { clientMutationId }
}
"#;

pub const REMOVE_ASSIGNEES: &str = r#"
mutation RemoveAssignees($id: ID!, $assigneeIds: [ID!]!) {
  removeAssigneesFromAssignable(input: { assignableId: $id, assigneeIds: $assigneeIds }) { clientMutationId }
}
"#;

pub const CLOSE_ISSUE: &str = r#"
mutation CloseIssue($id: ID!, $reason: IssueClosedStateReason) {
  closeIssue(input: { issueId: $id, stateReason: $reason }) { clientMutationId }
}
"#;

pub const REOPEN_ISSUE: &str = r#"
mutation ReopenIssue($id: ID!) {
  reopenIssue(input: { issueId: $id }) { clientMutationId }
}
"#;

pub const UPDATE_ISSUE: &str = r#"
mutation UpdateIssue($id: ID!, $title: String, $body: String) {
  updateIssue(input: { id: $id, title: $title, body: $body }) { clientMutationId }
}
"#;

pub fn create_issue() -> String {
    format!(
        r#"
mutation CreateIssue($repositoryId: ID!, $title: String!, $body: String, $labelIds: [ID!], $assigneeIds: [ID!]) {{
  createIssue(input: {{ repositoryId: $repositoryId, title: $title, body: $body, labelIds: $labelIds, assigneeIds: $assigneeIds }}) {{
    issue {{ ...IssueFields }}
  }}
}}
{ISSUE_FIELDS}"#
    )
}

pub const USER_ID: &str = r#"
query UserId($login: String!) { user(login: $login) { id } }
"#;

fn quote(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sweep_batch_builds_aliases_with_filters() {
        let targets = vec![
            SweepTarget {
                alias: "r0".into(),
                repo_id: "R_1",
                since: Some("2026-01-01T00:00:00Z"),
                states: None,
                after: None,
            },
            SweepTarget {
                alias: "r1".into(),
                repo_id: "R_\"2",
                since: None,
                states: Some("OPEN"),
                after: Some("abc"),
            },
        ];
        let query = sweep_batch(&targets, 50);
        assert!(query.contains("r0: node(id: \"R_1\")"));
        assert!(query.contains("filterBy: { since: \"2026-01-01T00:00:00Z\" }"));
        assert!(query.contains("r1: node(id: \"R_\\\"2\")"));
        assert!(query.contains("states: [OPEN]"));
        assert!(query.contains("after: \"abc\""));
        assert!(query.contains("fragment IssueFields on Issue"));
        assert_eq!(query.matches("states: [OPEN]").count(), 1);
    }
}
