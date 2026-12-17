use crate::client::Caps;

pub const ACTOR: &str = "fragment A on Actor { login avatarUrl }";

pub const COMMENT_CORE: &str = "fragment CommentCore on IssueComment {
  id url body createdAt updatedAt lastEditedAt isMinimized minimizedReason authorAssociation
  viewerCanUpdate viewerCanDelete viewerDidAuthor
  author { ...A }
}";

pub const COMMENT_FULL: &str = "fragment CommentFull on IssueComment {
  ...CommentCore bodyHTML
  reactionGroups { content viewerHasReacted reactors { totalCount } }
}";

pub const ISSUE_CORE: &str = "fragment IssueCore on Issue {
  id number url title body state stateReason createdAt updatedAt closedAt locked authorAssociation
  viewerCanUpdate viewerDidAuthor
  #[close
  viewerCanClose viewerCanReopen
  #close]
  author { ...A }
  repository { id nameWithOwner }
  milestone { id number title state dueOn description }
  labels(first: 20) { nodes { id name color description } }
  assignees(first: 10) { nodes { login avatarUrl } }
  comments(last: $cw) { totalCount nodes { ...CommentCore } }
  reactions { totalCount }
  #[sub
  parent { id number title state url repository { nameWithOwner } }
  subIssuesSummary { total completed }
  #sub]
  #[types
  issueType { id name color }
  #types]
}";

pub const PR_CORE: &str = "fragment PrCore on PullRequest {
  id number url title body state createdAt updatedAt closedAt mergedAt locked authorAssociation
  viewerCanUpdate viewerDidAuthor
  #[close
  viewerCanClose viewerCanReopen
  #close]
  author { ...A }
  repository { id nameWithOwner viewerPermission }
  milestone { id number title state dueOn description }
  labels(first: 20) { nodes { id name color description } }
  assignees(first: 10) { nodes { login avatarUrl } }
  comments(last: $cw) { totalCount nodes { ...CommentCore } }
  reactions { totalCount }
  isDraft baseRefName headRefName headRefOid mergeable mergeStateStatus reviewDecision
  additions deletions changedFiles
  commits { totalCount }
  autoMergeRequest { enabledAt }
  reviewRequests(first: 10) {
    nodes { requestedReviewer { __typename
      ... on User { login } ... on Team { slug organization { login } } ... on Bot { login } ... on Mannequin { login } } }
  }
  latestOpinionatedReviews(first: 10) { nodes { id state submittedAt url author { ...A } } }
  statusCheckRollup { state }
}";

pub(crate) const RATE: &str = "rateLimit { cost remaining resetAt limit }";

pub fn render(doc: &str, caps: Caps) -> String {
    let mut out = String::with_capacity(doc.len());
    let mut skip = false;
    for line in doc.lines() {
        let t = line.trim();
        if let Some(tag) = t.strip_prefix("#[") {
            skip = match tag {
                "sub" => !caps.sub_issues,
                "types" => !caps.issue_types,
                "close" => !caps.closable,
                _ => false,
            };
            continue;
        }
        if t.starts_with('#') && t.ends_with(']') {
            skip = false;
            continue;
        }
        if !skip {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

pub(crate) fn with_fragments(op: &str, fragments: &[&str], caps: Caps) -> String {
    let mut doc = String::from(op);
    for f in fragments {
        doc.push('\n');
        doc.push_str(f);
    }
    render(&doc, caps)
}

pub fn viewer() -> String {
    format!("query Viewer {{ {RATE} viewer {{ id login name avatarUrl }} }}")
}

pub fn discover_owned() -> String {
    format!(
        "query DiscoverOwned($after: String) {{
  {RATE}
  viewer {{
    login
    repositories(first: 100, after: $after, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER],
                 ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ ...RepoFields }}
    }}
  }}
}}
{REPO_FIELDS}"
    )
}

pub fn discover_contributed() -> String {
    format!(
        "query DiscoverContributed($after: String) {{
  {RATE}
  viewer {{
    repositoriesContributedTo(first: 100, after: $after, includeUserRepositories: true,
        contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, PULL_REQUEST_REVIEW]) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ ...RepoFields }}
    }}
  }}
}}
{REPO_FIELDS}"
    )
}

pub const REPO_FIELDS: &str = "fragment RepoFields on Repository {
  id name owner { __typename login } description isPrivate isArchived isFork hasIssuesEnabled pushedAt viewerPermission
}";

pub fn repo_by_name() -> String {
    format!(
        "query RepoByName($owner: String!, $name: String!) {{ {RATE} repository(owner: $owner, name: $name) {{ ...RepoFields }} }}
{REPO_FIELDS}"
    )
}

pub fn probe() -> String {
    format!(
        "query Probe($ids: [ID!]!) {{
  {RATE}
  nodes(ids: $ids) {{
    ... on Repository {{
      id nameWithOwner isArchived pushedAt viewerPermission
      li: issues(first: 1, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ updatedAt }} }}
      oi: issues(states: OPEN) {{ totalCount }}
      lp: pullRequests(first: 1, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ updatedAt }} }}
      op: pullRequests(states: OPEN) {{ totalCount }}
    }}
  }}
}}"
    )
}

pub fn issue_delta(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query IssueDelta($ids: [ID!]!, $since: DateTime, $first: Int!, $cw: Int!) {{
  {RATE}
  nodes(ids: $ids) {{
    ... on Repository {{
      id
      issues(first: $first, filterBy: {{since: $since}}, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...IssueCore }}
      }}
    }}
  }}
}}"
        ),
        &[ISSUE_CORE, COMMENT_CORE, ACTOR],
        caps,
    )
}

pub fn pr_delta(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query PrDelta($ids: [ID!]!, $first: Int!, $cw: Int!) {{
  {RATE}
  nodes(ids: $ids) {{
    ... on Repository {{
      id
      pullRequests(first: $first, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...PrCore }}
      }}
    }}
  }}
}}"
        ),
        &[PR_CORE, COMMENT_CORE, ACTOR],
        caps,
    )
}

pub fn repo_issues_page(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query RepoIssuesPage($id: ID!, $since: DateTime, $states: [IssueState!], $after: String,
                $first: Int!, $cw: Int!, $order: IssueOrderField!) {{
  {RATE}
  node(id: $id) {{
    ... on Repository {{
      issues(first: $first, after: $after, filterBy: {{since: $since, states: $states}},
             orderBy: {{field: $order, direction: DESC}}) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...IssueCore }}
      }}
    }}
  }}
}}"
        ),
        &[ISSUE_CORE, COMMENT_CORE, ACTOR],
        caps,
    )
}

pub fn repo_pulls_page(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query RepoPullsPage($id: ID!, $states: [PullRequestState!], $after: String, $first: Int!, $cw: Int!,
                $order: IssueOrderField!) {{
  {RATE}
  node(id: $id) {{
    ... on Repository {{
      pullRequests(first: $first, after: $after, states: $states, orderBy: {{field: $order, direction: DESC}}) {{
        pageInfo {{ hasNextPage endCursor }}
        nodes {{ ...PrCore }}
      }}
    }}
  }}
}}"
        ),
        &[PR_CORE, COMMENT_CORE, ACTOR],
        caps,
    )
}

pub fn open_ids() -> String {
    format!(
        "query OpenIds($id: ID!, $ia: String, $pa: String, $wantIssues: Boolean!, $wantPrs: Boolean!) {{
  {RATE}
  node(id: $id) {{
    ... on Repository {{
      issues(states: OPEN, first: 100, after: $ia) @include(if: $wantIssues) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ id }} }}
      pullRequests(states: OPEN, first: 100, after: $pa) @include(if: $wantPrs) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ id }} }}
    }}
  }}
}}"
    )
}

pub fn nodes_refresh(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query NodesRefresh($ids: [ID!]!, $cw: Int!) {{
  {RATE}
  nodes(ids: $ids) {{ __typename ...IssueCore ...PrCore }}
}}"
        ),
        &[ISSUE_CORE, PR_CORE, COMMENT_CORE, ACTOR],
        caps,
    )
}

pub fn pr_hot() -> String {
    format!(
        "query PrHot($ids: [ID!]!) {{
  {RATE}
  nodes(ids: $ids) {{ ... on PullRequest {{ id updatedAt state isDraft headRefOid mergeable mergeStateStatus reviewDecision statusCheckRollup {{ state }} }} }}
}}"
    )
}

const TIMELINE_ISSUE: &str = "timelineItems(last: 100, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, ASSIGNED_EVENT,
      UNASSIGNED_EVENT, CLOSED_EVENT, REOPENED_EVENT, RENAMED_TITLE_EVENT, CROSS_REFERENCED_EVENT, MILESTONED_EVENT,
      DEMILESTONED_EVENT]) { nodes { __typename ...Events } }";

const TIMELINE_PR: &str = "timelineItems(last: 100, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, ASSIGNED_EVENT,
      UNASSIGNED_EVENT, CLOSED_EVENT, REOPENED_EVENT, RENAMED_TITLE_EVENT, CROSS_REFERENCED_EVENT, MILESTONED_EVENT,
      DEMILESTONED_EVENT, REVIEW_REQUESTED_EVENT, MERGED_EVENT, READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT,
      HEAD_REF_FORCE_PUSHED_EVENT]) { nodes { __typename ...PrEvents } }";

const EVENTS: &str = "fragment Events on IssueTimelineItems {
  ... on LabeledEvent { id createdAt actor { login } label { name color description } }
  ... on UnlabeledEvent { id createdAt actor { login } label { name color description } }
  ... on AssignedEvent { id createdAt actor { login } assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on UnassignedEvent { id createdAt actor { login } assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on ClosedEvent { id createdAt actor { login } stateReason }
  ... on ReopenedEvent { id createdAt actor { login } }
  ... on RenamedTitleEvent { id createdAt actor { login } previousTitle currentTitle }
  ... on CrossReferencedEvent { id createdAt actor { login } source { __typename
      ... on Issue { id number title state url repository { nameWithOwner } }
      ... on PullRequest { id number title state url repository { nameWithOwner } } } }
  ... on MilestonedEvent { id createdAt actor { login } milestoneTitle }
  ... on DemilestonedEvent { id createdAt actor { login } milestoneTitle }
}";

const PR_EVENTS: &str = "fragment PrEvents on PullRequestTimelineItems {
  ... on LabeledEvent { id createdAt actor { login } label { name color description } }
  ... on UnlabeledEvent { id createdAt actor { login } label { name color description } }
  ... on AssignedEvent { id createdAt actor { login } assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on UnassignedEvent { id createdAt actor { login } assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on ClosedEvent { id createdAt actor { login } }
  ... on ReopenedEvent { id createdAt actor { login } }
  ... on RenamedTitleEvent { id createdAt actor { login } previousTitle currentTitle }
  ... on CrossReferencedEvent { id createdAt actor { login } source { __typename
      ... on Issue { id number title state url repository { nameWithOwner } }
      ... on PullRequest { id number title state url repository { nameWithOwner } } } }
  ... on MilestonedEvent { id createdAt actor { login } milestoneTitle }
  ... on DemilestonedEvent { id createdAt actor { login } milestoneTitle }
  ... on ReviewRequestedEvent { id createdAt actor { login } requestedReviewer { ... on User { login } ... on Team { slug } ... on Bot { login } } }
  ... on MergedEvent { id createdAt actor { login } commit { abbreviatedOid } }
  ... on ReadyForReviewEvent { id createdAt actor { login } }
  ... on ConvertToDraftEvent { id createdAt actor { login } }
  ... on HeadRefForcePushedEvent { id createdAt actor { login } }
}";

pub fn item_detail(caps: Caps) -> String {
    with_fragments(
        &format!(
            "query ItemDetail($id: ID!, $after: String, $cw: Int!) {{
  {RATE}
  node(id: $id) {{
    __typename
    ... on Issue {{
      ...IssueCore bodyHTML
      reactionGroups {{ content viewerHasReacted reactors {{ totalCount }} }}
      allComments: comments(first: 100, after: $after) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ ...CommentFull }} }}
      {TIMELINE_ISSUE}
      #[sub
      subIssues(first: 50) {{ nodes {{ id number title state url repository {{ nameWithOwner }} }} }}
      #sub]
    }}
    ... on PullRequest {{
      ...PrCore bodyHTML
      reactionGroups {{ content viewerHasReacted reactors {{ totalCount }} }}
      allComments: comments(first: 100, after: $after) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ ...CommentFull }} }}
      {TIMELINE_PR}
      reviews(last: 50) {{ nodes {{ id state body bodyHTML submittedAt url author {{ ...A }} }} }}
      checks: statusCheckRollup {{ state contexts(first: 100) {{ nodes {{ __typename
        ... on CheckRun {{ name status conclusion detailsUrl startedAt completedAt title }}
        ... on StatusContext {{ context state targetUrl description createdAt }} }} }} }}
      repository {{ mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed }}
    }}
  }}
}}"
        ),
        &[ISSUE_CORE, PR_CORE, COMMENT_CORE, COMMENT_FULL, EVENTS, PR_EVENTS, ACTOR],
        caps,
    )
}

pub fn comments_page() -> String {
    format!(
        "query CommentsPage($id: ID!, $after: String) {{
  {RATE}
  node(id: $id) {{
    ... on Issue {{ allComments: comments(first: 100, after: $after) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ ...CommentFull }} }} }}
    ... on PullRequest {{ allComments: comments(first: 100, after: $after) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ ...CommentFull }} }} }}
  }}
}}
{COMMENT_CORE}
{COMMENT_FULL}
{ACTOR}"
    )
}

pub fn repo_labels() -> String {
    format!(
        "query RepoLabels($id: ID!, $after: String) {{
  {RATE}
  node(id: $id) {{ ... on Repository {{ labels(first: 100, after: $after) {{ pageInfo {{ hasNextPage endCursor }} nodes {{ id name color description }} }} }} }}
}}"
    )
}

pub fn repo_issue_types() -> String {
    format!(
        "query RepoIssueTypes($id: ID!) {{
  {RATE}
  node(id: $id) {{ ... on Repository {{
    issueTypes(first: 50) {{ nodes {{ id name color description isEnabled }} }}
  }} }}
}}"
    )
}

pub fn repo_milestones() -> String {
    format!(
        "query RepoMilestones($id: ID!) {{
  {RATE}
  node(id: $id) {{ ... on Repository {{
    milestones(first: 100, states: [OPEN, CLOSED], orderBy: {{field: DUE_DATE, direction: ASC}}) {{
      nodes {{ id number title state dueOn description open: issues(states: OPEN) {{ totalCount }} done: issues(states: CLOSED) {{ totalCount }} }}
    }}
  }} }}
}}"
    )
}

pub fn assignable_users() -> String {
    format!(
        "query Assignable($id: ID!, $q: String) {{
  {RATE}
  node(id: $id) {{ ... on Repository {{ assignableUsers(first: 30, query: $q) {{ nodes {{ login name avatarUrl }} }} }} }}
}}"
    )
}

pub fn mentionable_users() -> String {
    format!(
        "query Mentionable($id: ID!, $q: String) {{
  {RATE}
  node(id: $id) {{ ... on Repository {{ mentionableUsers(first: 12, query: $q) {{ nodes {{ login name avatarUrl }} }} }} }}
}}"
    )
}

pub fn caps_probe() -> String {
    "query Caps { issue: __type(name: \"Issue\") { fields { name } } }".into()
}

pub const ADD_COMMENT: &str = "mutation AddComment($id: ID!, $body: String!) {
  addComment(input: {subjectId: $id, body: $body}) { commentEdge { node { ...CommentFull } } }
}";

pub fn add_comment() -> String {
    format!("{ADD_COMMENT}\n{COMMENT_CORE}\n{COMMENT_FULL}\n{ACTOR}")
}

pub fn update_comment() -> String {
    format!(
        "mutation UpdateComment($id: ID!, $body: String!) {{
  updateIssueComment(input: {{id: $id, body: $body}}) {{ issueComment {{ ...CommentFull }} }}
}}
{COMMENT_CORE}
{COMMENT_FULL}
{ACTOR}"
    )
}

pub const DELETE_COMMENT: &str =
    "mutation DeleteComment($id: ID!) { deleteIssueComment(input: {id: $id}) { clientMutationId } }";
pub const ADD_REACTION: &str = "mutation AddReaction($id: ID!, $content: ReactionContent!) {
  addReaction(input: {subjectId: $id, content: $content}) { reaction { content } }
}";
pub const REMOVE_REACTION: &str = "mutation RemoveReaction($id: ID!, $content: ReactionContent!) {
  removeReaction(input: {subjectId: $id, content: $content}) { reaction { content } }
}";
pub const CLOSE_ISSUE: &str = "mutation CloseIssue($id: ID!, $reason: IssueClosedStateReason) {
  closeIssue(input: {issueId: $id, stateReason: $reason}) { issue { id state stateReason closedAt updatedAt } }
}";
pub const REOPEN_ISSUE: &str =
    "mutation ReopenIssue($id: ID!) { reopenIssue(input: {issueId: $id}) { issue { id state updatedAt } } }";
pub const CLOSE_PR: &str = "mutation ClosePr($id: ID!) { closePullRequest(input: {pullRequestId: $id}) { pullRequest { id state } } }";
pub const REOPEN_PR: &str = "mutation ReopenPr($id: ID!) { reopenPullRequest(input: {pullRequestId: $id}) { pullRequest { id state } } }";
pub const UPDATE_ISSUE: &str = "mutation UpdateIssue($id: ID!, $title: String, $body: String, $milestone: ID) {
  updateIssue(input: {id: $id, title: $title, body: $body, milestoneId: $milestone}) { issue { id updatedAt } }
}";
pub const UPDATE_ISSUE_TEXT: &str = "mutation UpdateIssueText($id: ID!, $title: String, $body: String) {
  updateIssue(input: {id: $id, title: $title, body: $body}) { issue { id updatedAt } }
}";
pub const UPDATE_PR_TEXT: &str = "mutation UpdatePrText($id: ID!, $title: String, $body: String) {
  updatePullRequest(input: {pullRequestId: $id, title: $title, body: $body}) { pullRequest { id updatedAt } }
}";
pub const SET_MILESTONE_ISSUE: &str = "mutation SetMilestone($id: ID!, $milestone: ID) {
  updateIssue(input: {id: $id, milestoneId: $milestone}) { issue { id } }
}";
pub const SET_MILESTONE_PR: &str = "mutation SetMilestonePr($id: ID!, $milestone: ID) {
  updatePullRequest(input: {pullRequestId: $id, milestoneId: $milestone}) { pullRequest { id } }
}";
pub const SET_ISSUE_TYPE: &str = "mutation SetIssueType($id: ID!, $type: ID) {
  updateIssueIssueType(input: {issueId: $id, issueTypeId: $type}) { issue { id } }
}";
pub const ADD_SUB_ISSUE: &str = "mutation AddSub($parent: ID!, $child: ID!) {
  addSubIssue(input: {issueId: $parent, subIssueId: $child, replaceParent: true}) { issue { id } }
}";
pub const REMOVE_SUB_ISSUE: &str = "mutation RemoveSub($parent: ID!, $child: ID!) {
  removeSubIssue(input: {issueId: $parent, subIssueId: $child}) { issue { id } }
}";
pub const ADD_REVIEW: &str = "mutation AddReview($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
  addPullRequestReview(input: {pullRequestId: $id, event: $event, body: $body}) { pullRequestReview { id state } }
}";
pub const READY_FOR_REVIEW: &str = "mutation Ready($id: ID!) {
  markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { id isDraft } }
}";
