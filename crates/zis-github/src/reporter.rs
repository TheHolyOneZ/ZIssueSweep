use serde::Deserialize;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;
use zis_model::{
    IssueTemplates, ItemState, StateReason,
    remote::{RemoteItem, RemoteRepo},
};

use crate::{
    api::{iso, split_full},
    client::{GithubClient, Priority},
    docs::{ACTOR, COMMENT_CORE, ISSUE_CORE, PR_CORE, RATE, REPO_FIELDS, with_fragments},
    error::{GhError, GhResult},
    templates,
    types::{GItem, GRepo, PageInfo, ts},
};

#[derive(Debug, Clone)]
pub struct InvolvedPage {
    pub hits: Vec<(RemoteRepo, RemoteItem)>,
    pub next: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RepoSearchHit {
    pub repo: RemoteRepo,
    pub stars: i64,
}

#[derive(Debug, Clone)]
pub struct IssueHit {
    pub number: i64,
    pub title: String,
    pub url: String,
    pub state: ItemState,
    pub state_reason: Option<StateReason>,
    pub comment_count: i64,
    pub updated_at: i64,
}

pub fn involved_query(login: &str, since: Option<i64>, open_only: bool, issues_only: bool) -> String {
    let mut q = format!("involves:{login} archived:false sort:updated-desc");
    if open_only {
        q.push_str(" is:open");
    }
    if let Some(s) = since {
        q.push_str(&format!(" updated:>={}", iso(s)));
    }
    if issues_only {
        q.push_str(" is:issue");
    }
    q
}

const STOP_WORDS: &[&str] = &[
    "the", "and", "for", "with", "when", "that", "this", "from", "into", "not", "are", "was", "but", "can",
    "does", "doesn", "don", "isn", "won", "cannot", "after", "before", "about", "have", "has", "had", "your",
    "you", "our", "its", "it's", "of", "to", "in", "on", "at", "a", "an", "is", "be", "or", "if", "as", "by",
    "it", "no", "my", "me", "we", "so", "do",
];

pub fn similar_terms(text: &str, keep: usize) -> Vec<String> {
    let mut words: Vec<String> = text
        .split(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_' || c == '.'))
        .map(|w| w.trim_matches(|c: char| c == '.' || c == '-' || c == '_').to_lowercase())
        .filter(|w| w.chars().count() >= 3 && !STOP_WORDS.contains(&w.as_str()))
        .collect();
    let mut seen = std::collections::HashSet::new();
    words.retain(|w| seen.insert(w.clone()));
    let mut ranked: Vec<(usize, String)> = words.into_iter().enumerate().collect();
    ranked.sort_by(|a, b| b.1.chars().count().cmp(&a.1.chars().count()).then(a.0.cmp(&b.0)));
    ranked.truncate(keep);
    ranked.sort_by_key(|(i, _)| *i);
    ranked.into_iter().map(|(_, w)| w).collect()
}

pub(crate) fn involved_doc(caps: crate::client::Caps) -> String {
    with_fragments(
        &format!(
            "query Involved($q: String!, $after: String, $cw: Int!) {{
  {RATE}
  search(type: ISSUE, query: $q, first: 50, after: $after) {{
    pageInfo {{ hasNextPage endCursor }}
    nodes {{
      __typename
      ...IssueCore
      ...PrCore
      ... on Issue {{ repository {{ ...RepoFields }} }}
      ... on PullRequest {{ repository {{ ...RepoFields }} }}
    }}
  }}
}}"
        ),
        &[ISSUE_CORE, PR_CORE, COMMENT_CORE, ACTOR, REPO_FIELDS],
        caps,
    )
}

pub(crate) fn item_by_number_doc(caps: crate::client::Caps) -> String {
    with_fragments(
        &format!(
            "query ItemByNumber($owner: String!, $name: String!, $number: Int!, $cw: Int!) {{
  {RATE}
  repository(owner: $owner, name: $name) {{
    ...RepoFields
    issueOrPullRequest(number: $number) {{ __typename ...IssueCore ...PrCore }}
  }}
}}"
        ),
        &[ISSUE_CORE, PR_CORE, COMMENT_CORE, ACTOR, REPO_FIELDS],
        caps,
    )
}

fn repo_search_doc() -> String {
    format!(
        "query RepoSearch($q: String!) {{
  {RATE}
  search(type: REPOSITORY, query: $q, first: 12) {{
    nodes {{ ... on Repository {{ ...RepoFields stargazerCount }} }}
  }}
}}
{REPO_FIELDS}"
    )
}

fn similar_doc() -> String {
    format!(
        "query SimilarIssues($q: String!) {{
  {RATE}
  search(type: ISSUE, query: $q, first: 8) {{
    nodes {{ ... on Issue {{ number title url state stateReason updatedAt comments {{ totalCount }} }} }}
  }}
}}"
    )
}

const TEMPLATE_FILES: &str =
    "fragment TemplateFiles on Tree { entries { name type object { ... on Blob { text isTruncated } } } }";

pub(crate) fn templates_doc() -> String {
    format!(
        "query IssueTemplates($owner: String!, $name: String!) {{
  {RATE}
  repository(owner: $owner, name: $name) {{
    upper: object(expression: \"HEAD:.github/ISSUE_TEMPLATE\") {{ ...TemplateFiles }}
    lower: object(expression: \"HEAD:.github/issue_template\") {{ ...TemplateFiles }}
    single: object(expression: \"HEAD:.github/ISSUE_TEMPLATE.md\") {{ ... on Blob {{ text }} }}
    rootSingle: object(expression: \"HEAD:ISSUE_TEMPLATE.md\") {{ ... on Blob {{ text }} }}
    docsSingle: object(expression: \"HEAD:docs/ISSUE_TEMPLATE.md\") {{ ... on Blob {{ text }} }}
  }}
}}
{TEMPLATE_FILES}"
    )
}

fn org_templates_doc() -> String {
    format!(
        "query OrgTemplates($owner: String!) {{
  {RATE}
  repository(owner: $owner, name: \".github\") {{
    upper: object(expression: \"HEAD:.github/ISSUE_TEMPLATE\") {{ ...TemplateFiles }}
    root: object(expression: \"HEAD:ISSUE_TEMPLATE\") {{ ...TemplateFiles }}
  }}
}}
{TEMPLATE_FILES}"
    )
}

#[derive(Deserialize)]
struct Tree {
    #[serde(default)]
    entries: Vec<Entry>,
}

#[derive(Deserialize)]
struct Entry {
    name: String,
    #[serde(rename = "type", default)]
    kind: String,
    object: Option<Blob>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Blob {
    text: Option<String>,
    #[serde(default)]
    is_truncated: bool,
}

fn tree_files(tree: Option<Tree>) -> Vec<(String, String)> {
    tree.map(|t| t.entries)
        .unwrap_or_default()
        .into_iter()
        .filter(|e| e.kind == "blob")
        .filter_map(|e| {
            let blob = e.object?;
            if blob.is_truncated {
                return None;
            }
            Some((e.name, blob.text?))
        })
        .collect()
}

fn split_hit(node: Value) -> Option<(RemoteRepo, RemoteItem)> {
    let repo: GRepo = serde_json::from_value(node.get("repository")?.clone()).ok()?;
    let item: GItem = serde_json::from_value(node).ok()?;
    Some((repo.into_remote(), item.into_remote()?))
}

const CREATE_FROM_TEMPLATE: &str = "mutation CreateFromTemplate($repo: ID!, $title: String!, $body: String, $template: String) {
  createIssue(input: {repositoryId: $repo, title: $title, body: $body, issueTemplate: $template}) { issue { id number } }
}";

pub enum TemplateCreate {
    Created(String, i64),
    Unsupported,
}

impl GithubClient {
    pub async fn create_issue_from_template(
        &self,
        repo_node: &str,
        title: &str,
        body: &str,
        template: &str,
        cancel: &CancellationToken,
    ) -> GhResult<TemplateCreate> {
        let vars = json!({ "repo": repo_node, "title": title, "body": body, "template": template });
        match self.mutate(CREATE_FROM_TEMPLATE, vars, cancel).await {
            Ok(v) => {
                let issue = &v["createIssue"]["issue"];
                match (issue["id"].as_str(), issue["number"].as_i64()) {
                    (Some(id), Some(n)) => Ok(TemplateCreate::Created(id.to_string(), n)),
                    _ => Err(GhError::Decode("createIssue returned no issue".into())),
                }
            }
            Err(GhError::GraphQl(errors))
                if !errors.is_empty()
                    && errors.iter().all(|e| {
                        e.message.contains("issueTemplate")
                            || e.message.to_ascii_lowercase().contains("issue template")
                    }) =>
            {
                Ok(TemplateCreate::Unsupported)
            }
            Err(e) => Err(e),
        }
    }

    pub async fn search_involved(
        &self,
        query: &str,
        after: Option<String>,
        cancel: &CancellationToken,
    ) -> GhResult<InvolvedPage> {
        #[derive(Deserialize)]
        struct D {
            search: S,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct S {
            page_info: Option<PageInfo>,
            #[serde(default)]
            nodes: Vec<Option<Value>>,
        }
        let d: D = self
            .gql_data(
                &involved_doc(self.caps()),
                json!({ "q": query, "after": after, "cw": 3 }),
                Priority::Sync,
                cancel,
            )
            .await?;
        let next = d.search.page_info.filter(|p| p.has_next).and_then(|p| p.end_cursor);
        let hits = d.search.nodes.into_iter().flatten().filter_map(split_hit).collect();
        Ok(InvolvedPage { hits, next })
    }

    pub async fn item_by_number(
        &self,
        full: &str,
        number: i64,
        cancel: &CancellationToken,
    ) -> GhResult<(RemoteRepo, RemoteItem)> {
        let (owner, name) = split_full(full)?;
        #[derive(Deserialize)]
        struct D {
            repository: Option<Value>,
        }
        let d: D = self
            .gql_data(
                &item_by_number_doc(self.caps()),
                json!({ "owner": owner, "name": name, "number": number, "cw": 3 }),
                Priority::Interactive,
                cancel,
            )
            .await?;
        let mut repo_value =
            d.repository.ok_or_else(|| GhError::NotFound(format!("{full} was not found")))?;
        let item_value = repo_value
            .as_object_mut()
            .and_then(|m| m.remove("issueOrPullRequest"))
            .filter(|v| !v.is_null())
            .ok_or_else(|| GhError::NotFound(format!("{full}#{number} was not found")))?;
        let repo: GRepo = serde_json::from_value(repo_value).map_err(|e| GhError::Decode(e.to_string()))?;
        let item: GItem = serde_json::from_value(item_value).map_err(|e| GhError::Decode(e.to_string()))?;
        let item = item.into_remote().ok_or_else(|| GhError::Decode("issue".into()))?;
        Ok((repo.into_remote(), item))
    }

    pub async fn search_repos(&self, text: &str, cancel: &CancellationToken) -> GhResult<Vec<RepoSearchHit>> {
        #[derive(Deserialize)]
        struct D {
            search: S,
        }
        #[derive(Deserialize)]
        struct S {
            #[serde(default)]
            nodes: Vec<Option<Value>>,
        }
        let d: D =
            self.gql_data(&repo_search_doc(), json!({ "q": text }), Priority::Interactive, cancel).await?;
        Ok(d.search
            .nodes
            .into_iter()
            .flatten()
            .filter_map(|v| {
                let stars = v.get("stargazerCount").and_then(Value::as_i64).unwrap_or(0);
                let repo: GRepo = serde_json::from_value(v).ok()?;
                Some(RepoSearchHit { repo: repo.into_remote(), stars })
            })
            .collect())
    }

    pub async fn similar_issues(
        &self,
        full: &str,
        text: &str,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<IssueHit>> {
        #[derive(Deserialize)]
        struct D {
            search: S,
        }
        #[derive(Deserialize)]
        struct S {
            #[serde(default)]
            nodes: Vec<Option<N>>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            number: Option<i64>,
            #[serde(default)]
            title: String,
            #[serde(default)]
            url: String,
            state: Option<String>,
            state_reason: Option<String>,
            updated_at: Option<String>,
            comments: Option<crate::types::Count>,
        }
        let mut terms = similar_terms(text, 4);
        while !terms.is_empty() {
            let q = format!("repo:{full} is:issue in:title,body {}", terms.join(" "));
            let d: D =
                self.gql_data(&similar_doc(), json!({ "q": q }), Priority::Interactive, cancel).await?;
            let hits: Vec<IssueHit> = d
                .search
                .nodes
                .into_iter()
                .flatten()
                .filter_map(|n| {
                    Some(IssueHit {
                        number: n.number?,
                        title: n.title,
                        url: n.url,
                        state: ItemState::parse(&n.state.unwrap_or_default()),
                        state_reason: n.state_reason.as_deref().and_then(StateReason::parse),
                        comment_count: n.comments.map(|c| c.total_count).unwrap_or(0),
                        updated_at: n.updated_at.as_deref().and_then(ts).unwrap_or(0),
                    })
                })
                .collect();
            if !hits.is_empty() || terms.len() <= 2 {
                return Ok(hits);
            }
            terms.truncate(2);
        }
        Ok(Vec::new())
    }

    pub async fn issue_templates(&self, full: &str, cancel: &CancellationToken) -> GhResult<IssueTemplates> {
        let (owner, name) = split_full(full)?;
        #[derive(Deserialize)]
        struct D {
            repository: Option<R>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct R {
            upper: Option<Tree>,
            lower: Option<Tree>,
            single: Option<Blob>,
            root_single: Option<Blob>,
            docs_single: Option<Blob>,
        }
        let d: D = self
            .gql_data(
                &templates_doc(),
                json!({ "owner": owner, "name": name }),
                Priority::Interactive,
                cancel,
            )
            .await?;
        if let Some(r) = d.repository {
            let mut files = tree_files(r.upper);
            files.extend(tree_files(r.lower));
            if !files.is_empty() {
                return Ok(templates::parse(files));
            }
            if let Some(text) =
                [r.single, r.root_single, r.docs_single].into_iter().flatten().find_map(|b| b.text)
            {
                return Ok(templates::parse(vec![("ISSUE_TEMPLATE.md".into(), text)]));
            }
        }
        #[derive(Deserialize)]
        struct O {
            repository: Option<OR>,
        }
        #[derive(Deserialize)]
        struct OR {
            upper: Option<Tree>,
            root: Option<Tree>,
        }
        let org: O = match self
            .gql_data(&org_templates_doc(), json!({ "owner": owner }), Priority::Interactive, cancel)
            .await
        {
            Ok(o) => o,
            Err(GhError::NotFound(_)) | Err(GhError::GraphQl(_)) => O { repository: None },
            Err(e) => return Err(e),
        };
        let mut files = Vec::new();
        if let Some(r) = org.repository {
            files = tree_files(r.upper);
            files.extend(tree_files(r.root));
        }
        Ok(templates::parse(files))
    }
}
