use std::collections::HashMap;

use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;
use zis_model::{
    Affiliation, FileDiff, FileStatus, IssueTypeRef, MergeMethod, ReactionContent, ReviewEvent, UserRef,
    remote::{RemoteComment, RemoteDetail, RemoteItem, RemoteLabel, RemoteMilestone, RemoteRepo},
};

use crate::{
    client::{Caps, GithubClient, Priority},
    docs,
    error::{GhError, GhResult, GqlError},
    types::{Connection, Count, GComment, GIssueType, GItem, GLabel, GMilestone, GRepo, PageInfo, ts},
};

#[derive(Debug, Clone)]
pub struct Viewer {
    pub node_id: String,
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: String,
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Probe {
    pub repo_node: String,
    pub name_with_owner: Option<String>,
    pub archived: bool,
    pub pushed_at: Option<i64>,
    pub permission: Option<zis_model::Permission>,
    pub issue_top: Option<i64>,
    pub pr_top: Option<i64>,
    pub open_issues: i64,
    pub open_prs: i64,
}

#[derive(Debug, Clone)]
pub struct ProbeBatch {
    pub found: Vec<Probe>,
    pub missing: Vec<(String, Option<GqlError>)>,
}

#[derive(Debug, Clone)]
pub struct Page {
    pub items: Vec<RemoteItem>,
    pub next: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RepoPage {
    pub repo_node: String,
    pub page: Page,
}

#[derive(Debug, Clone)]
pub struct PrStatus {
    pub node_id: String,
    pub updated_at: i64,
    pub state: zis_model::ItemState,
    pub draft: bool,
    pub head_oid: String,
    pub mergeable: String,
    pub merge_state: String,
    pub review_decision: Option<String>,
    pub checks: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Notification {
    pub thread_id: String,
    pub reason: String,
    pub repo_node: Option<String>,
    pub repo_full: String,
    pub kind: Option<zis_model::ItemKind>,
    pub number: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone)]
pub struct Notifications {
    pub items: Vec<Notification>,
    pub last_modified: Option<String>,
    pub poll_interval: Option<i64>,
    pub not_modified: bool,
}

fn page_of(conn: Option<Connection<GItem>>) -> Page {
    match conn {
        Some(c) => {
            let next = c.page_info.as_ref().filter(|p| p.has_next).and_then(|p| p.end_cursor.clone());
            Page { items: c.items().filter_map(GItem::into_remote).collect(), next }
        }
        None => Page { items: Vec::new(), next: None },
    }
}

pub(crate) fn iso(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms)
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_default()
}

pub(crate) fn split_full(full: &str) -> GhResult<(&str, &str)> {
    full.split_once('/').ok_or_else(|| GhError::Validation(format!("{full} is not owner/name")))
}

fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

impl GithubClient {
    pub async fn viewer(&self, cancel: &CancellationToken) -> GhResult<Viewer> {
        #[derive(Deserialize)]
        struct D {
            viewer: V,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct V {
            id: String,
            login: String,
            name: Option<String>,
            avatar_url: String,
        }
        let d: D = self.gql_data(&docs::viewer(), json!({}), Priority::Interactive, cancel).await?;
        let scopes = self
            .rest::<Value>(Method::GET, "/user", None, None, None, Priority::Interactive, cancel)
            .await
            .ok()
            .and_then(|r| r.scopes)
            .unwrap_or_default();
        Ok(Viewer {
            node_id: d.viewer.id,
            login: d.viewer.login,
            name: d.viewer.name,
            avatar_url: d.viewer.avatar_url,
            scopes,
        })
    }

    pub async fn probe_caps(&self, cancel: &CancellationToken) -> Caps {
        if self.caps().probed {
            return self.caps();
        }
        #[derive(Deserialize)]
        struct D {
            issue: Option<T>,
        }
        #[derive(Deserialize)]
        struct T {
            fields: Vec<F>,
        }
        #[derive(Deserialize)]
        struct F {
            name: String,
        }
        let caps =
            match self.gql_data::<D>(&docs::caps_probe(), json!({}), Priority::Interactive, cancel).await {
                Ok(D { issue: Some(t) }) => {
                    let has = |n: &str| t.fields.iter().any(|f| f.name == n);
                    Caps {
                        probed: true,
                        sub_issues: has("subIssues") && has("parent"),
                        issue_types: has("issueType"),
                        closable: has("viewerCanClose") && has("viewerCanReopen"),
                    }
                }
                _ => Caps { probed: true, ..Caps::default() },
            };
        if let Ok(mut c) = self.caps.lock() {
            *c = caps;
        }
        caps
    }

    pub async fn discover(
        &self,
        include_contributed: bool,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<(RemoteRepo, Affiliation)>> {
        #[derive(Deserialize)]
        struct D {
            viewer: V,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct V {
            login: Option<String>,
            repositories: Option<Connection<GRepo>>,
            repositories_contributed_to: Option<Connection<GRepo>>,
        }
        let mut out: HashMap<String, (RemoteRepo, Affiliation)> = HashMap::new();
        let mut login = String::new();
        let mut after: Option<String> = None;
        for _ in 0..50 {
            let d: D = self
                .gql_data(&docs::discover_owned(), json!({ "after": after }), Priority::Sync, cancel)
                .await?;
            if let Some(l) = d.viewer.login {
                login = l;
            }
            let Some(conn) = d.viewer.repositories else { break };
            let next = conn.page_info.clone();
            for repo in conn.items() {
                let affiliation = if repo.owner.login.eq_ignore_ascii_case(&login) {
                    Affiliation::Owner
                } else if repo.owner.typename == "Organization" {
                    Affiliation::Member
                } else {
                    Affiliation::Collaborator
                };
                let r = repo.into_remote();
                out.insert(r.node_id.clone(), (r, affiliation));
            }
            match next {
                Some(PageInfo { has_next: true, end_cursor: Some(c) }) => after = Some(c),
                _ => break,
            }
        }
        if include_contributed {
            let mut after: Option<String> = None;
            for _ in 0..20 {
                let d: D = self
                    .gql_data(
                        &docs::discover_contributed(),
                        json!({ "after": after }),
                        Priority::Sync,
                        cancel,
                    )
                    .await?;
                let Some(conn) = d.viewer.repositories_contributed_to else { break };
                let next = conn.page_info.clone();
                for repo in conn.items() {
                    let r = repo.into_remote();
                    out.entry(r.node_id.clone()).or_insert((r, Affiliation::Contributor));
                }
                match next {
                    Some(PageInfo { has_next: true, end_cursor: Some(c) }) => after = Some(c),
                    _ => break,
                }
            }
        }
        Ok(out.into_values().collect())
    }

    pub async fn repo_by_name(&self, full: &str, cancel: &CancellationToken) -> GhResult<RemoteRepo> {
        let (owner, name) = split_full(full)?;
        #[derive(Deserialize)]
        struct D {
            repository: Option<GRepo>,
        }
        let d: D = self
            .gql_data(
                &docs::repo_by_name(),
                json!({ "owner": owner, "name": name }),
                Priority::Interactive,
                cancel,
            )
            .await?;
        d.repository.map(GRepo::into_remote).ok_or_else(|| GhError::NotFound(format!("{full} was not found")))
    }

    pub async fn probe(&self, repo_nodes: &[String], cancel: &CancellationToken) -> GhResult<ProbeBatch> {
        #[derive(Deserialize)]
        struct D {
            nodes: Vec<Option<N>>,
        }
        #[derive(Deserialize, Clone)]
        #[serde(rename_all = "camelCase")]
        struct N {
            id: Option<String>,
            name_with_owner: Option<String>,
            #[serde(default)]
            is_archived: bool,
            pushed_at: Option<String>,
            viewer_permission: Option<String>,
            li: Option<Connection<U>>,
            oi: Option<Count>,
            lp: Option<Connection<U>>,
            op: Option<Count>,
        }
        #[derive(Deserialize, Clone)]
        struct U {
            #[serde(rename = "updatedAt")]
            updated_at: String,
        }
        let resp =
            self.graphql::<D>(&docs::probe(), json!({ "ids": repo_nodes }), Priority::Sync, cancel).await?;
        let mut errors: HashMap<usize, GqlError> = HashMap::new();
        for e in resp.errors {
            if let Some(idx) = e.path.get(1).and_then(Value::as_u64) {
                errors.insert(idx as usize, e);
            }
        }
        let mut found = Vec::new();
        let mut missing = Vec::new();
        let nodes = resp.data.map(|d| d.nodes).unwrap_or_default();
        for (i, node) in repo_nodes.iter().enumerate() {
            match nodes.get(i).cloned().flatten() {
                Some(n) if n.id.is_some() => {
                    let top = |c: Option<Connection<U>>| {
                        c.and_then(|c| c.items().next()).and_then(|u| ts(&u.updated_at))
                    };
                    found.push(Probe {
                        repo_node: node.clone(),
                        name_with_owner: n.name_with_owner,
                        archived: n.is_archived,
                        pushed_at: n.pushed_at.as_deref().and_then(ts),
                        permission: n.viewer_permission.as_deref().and_then(zis_model::Permission::parse),
                        issue_top: top(n.li),
                        pr_top: top(n.lp),
                        open_issues: n.oi.map(|c| c.total_count).unwrap_or(0),
                        open_prs: n.op.map(|c| c.total_count).unwrap_or(0),
                    });
                }
                _ => missing.push((node.clone(), errors.remove(&i))),
            }
        }
        Ok(ProbeBatch { found, missing })
    }

    pub async fn issue_delta(
        &self,
        repo_nodes: &[String],
        since: Option<i64>,
        first: i64,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<RepoPage>> {
        #[derive(Deserialize)]
        struct D {
            nodes: Vec<Option<N>>,
        }
        #[derive(Deserialize)]
        struct N {
            id: Option<String>,
            issues: Option<Connection<GItem>>,
        }
        let caps = self.caps();
        let d: D = self
            .graphql::<D>(
                &docs::issue_delta(caps),
                json!({ "ids": repo_nodes, "since": since.map(iso), "first": first, "cw": 3 }),
                Priority::Sync,
                cancel,
            )
            .await?
            .data
            .ok_or_else(|| GhError::Decode("empty delta".into()))?;
        Ok(d.nodes
            .into_iter()
            .flatten()
            .filter_map(|n| Some(RepoPage { repo_node: n.id?, page: page_of(n.issues) }))
            .collect())
    }

    pub async fn pr_delta(
        &self,
        repo_nodes: &[String],
        first: i64,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<RepoPage>> {
        #[derive(Deserialize)]
        struct D {
            nodes: Vec<Option<N>>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            id: Option<String>,
            pull_requests: Option<Connection<GItem>>,
        }
        let d: D = self
            .graphql::<D>(
                &docs::pr_delta(self.caps()),
                json!({ "ids": repo_nodes, "first": first, "cw": 3 }),
                Priority::Sync,
                cancel,
            )
            .await?
            .data
            .ok_or_else(|| GhError::Decode("empty delta".into()))?;
        Ok(d.nodes
            .into_iter()
            .flatten()
            .filter_map(|n| Some(RepoPage { repo_node: n.id?, page: page_of(n.pull_requests) }))
            .collect())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn issues_page(
        &self,
        repo_node: &str,
        since: Option<i64>,
        states: Option<&[&str]>,
        after: Option<String>,
        first: i64,
        order_created: bool,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<Page> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        struct N {
            issues: Option<Connection<GItem>>,
        }
        let d: D = self
            .gql_data(
                &docs::repo_issues_page(self.caps()),
                json!({
                    "id": repo_node, "since": since.map(iso), "states": states, "after": after, "first": first,
                    "cw": if priority == Priority::Backfill { 1 } else { 3 },
                    "order": if order_created { "CREATED_AT" } else { "UPDATED_AT" },
                }),
                priority,
                cancel,
            )
            .await?;
        Ok(page_of(d.node.and_then(|n| n.issues)))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn pulls_page(
        &self,
        repo_node: &str,
        states: Option<&[&str]>,
        after: Option<String>,
        first: i64,
        order_created: bool,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<Page> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            pull_requests: Option<Connection<GItem>>,
        }
        let d: D = self
            .gql_data(
                &docs::repo_pulls_page(self.caps()),
                json!({
                    "id": repo_node, "states": states, "after": after, "first": first,
                    "cw": if priority == Priority::Backfill { 1 } else { 3 },
                    "order": if order_created { "CREATED_AT" } else { "UPDATED_AT" },
                }),
                priority,
                cancel,
            )
            .await?;
        Ok(page_of(d.node.and_then(|n| n.pull_requests)))
    }

    pub async fn open_ids(
        &self,
        repo_node: &str,
        issues: bool,
        prs: bool,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<String>> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            issues: Option<Connection<I>>,
            pull_requests: Option<Connection<I>>,
        }
        #[derive(Deserialize)]
        struct I {
            id: String,
        }
        let mut ids = Vec::new();
        let (mut ia, mut pa): (Option<String>, Option<String>) = (None, None);
        let (mut want_i, mut want_p) = (issues, prs);
        for _ in 0..40 {
            if !want_i && !want_p {
                break;
            }
            let d: D = self
                .gql_data(
                    &docs::open_ids(),
                    json!({ "id": repo_node, "ia": ia, "pa": pa, "wantIssues": want_i, "wantPrs": want_p }),
                    Priority::Reconcile,
                    cancel,
                )
                .await?;
            let Some(n) = d.node else { break };
            if let Some(c) = n.issues {
                let next = c.page_info.clone();
                ids.extend(c.items().map(|i| i.id));
                match next {
                    Some(PageInfo { has_next: true, end_cursor: Some(cur) }) => ia = Some(cur),
                    _ => want_i = false,
                }
            } else {
                want_i = false;
            }
            if let Some(c) = n.pull_requests {
                let next = c.page_info.clone();
                ids.extend(c.items().map(|i| i.id));
                match next {
                    Some(PageInfo { has_next: true, end_cursor: Some(cur) }) => pa = Some(cur),
                    _ => want_p = false,
                }
            } else {
                want_p = false;
            }
        }
        Ok(ids)
    }

    pub async fn nodes_refresh(
        &self,
        ids: &[String],
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<(Vec<(String, Option<String>, RemoteItem)>, Vec<String>)> {
        #[derive(Deserialize)]
        struct D {
            nodes: Vec<Option<GItem>>,
        }
        let resp = self
            .graphql::<D>(&docs::nodes_refresh(self.caps()), json!({ "ids": ids, "cw": 3 }), priority, cancel)
            .await?;
        let nodes = resp.data.map(|d| d.nodes).unwrap_or_default();
        let mut found = Vec::new();
        let mut gone = Vec::new();
        for (i, id) in ids.iter().enumerate() {
            match nodes.get(i).cloned().flatten() {
                Some(item) if item.id.is_some() => {
                    let repo = item.repo_node().map(str::to_string);
                    let repo_name = item.repository.as_ref().map(|r| r.name_with_owner.clone());
                    if let Some(remote) = item.into_remote() {
                        found.push((repo.unwrap_or_default(), repo_name, remote));
                    }
                }
                _ => gone.push(id.clone()),
            }
        }
        Ok((found, gone))
    }

    pub async fn item_detail(
        &self,
        node_id: &str,
        priority: Priority,
        cancel: &CancellationToken,
    ) -> GhResult<(Option<String>, RemoteDetail)> {
        #[derive(Deserialize)]
        struct D {
            node: Option<GItem>,
        }
        #[derive(Deserialize)]
        struct C {
            node: Option<CN>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct CN {
            all_comments: Option<Connection<GComment>>,
        }
        let d: D = self
            .gql_data(
                &docs::item_detail(self.caps()),
                json!({ "id": node_id, "after": null, "cw": 3 }),
                priority,
                cancel,
            )
            .await?;
        let item = d.node.ok_or_else(|| GhError::NotFound("This issue no longer exists".into()))?;
        let repo = item.repo_node().map(str::to_string);
        let mut next = item
            .all_comments
            .as_ref()
            .and_then(|c| c.page_info.as_ref())
            .filter(|p| p.has_next)
            .and_then(|p| p.end_cursor.clone());
        let mut extra = Vec::new();
        let mut complete = true;
        let mut pages = 0;
        while let Some(cursor) = next.take() {
            pages += 1;
            if pages > 30 {
                complete = false;
                break;
            }
            let c: C = self
                .gql_data(&docs::comments_page(), json!({ "id": node_id, "after": cursor }), priority, cancel)
                .await?;
            if let Some(conn) = c.node.and_then(|n| n.all_comments) {
                next = conn.page_info.as_ref().filter(|p| p.has_next).and_then(|p| p.end_cursor.clone());
                extra.extend(conn.items());
            }
        }
        let detail = item.into_detail(extra, complete).ok_or_else(|| GhError::Decode("item".into()))?;
        Ok((repo, detail))
    }

    pub async fn pr_hot(&self, ids: &[String], cancel: &CancellationToken) -> GhResult<Vec<PrStatus>> {
        #[derive(Deserialize)]
        struct D {
            nodes: Vec<Option<N>>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            id: Option<String>,
            updated_at: Option<String>,
            state: Option<String>,
            is_draft: Option<bool>,
            head_ref_oid: Option<String>,
            mergeable: Option<String>,
            merge_state_status: Option<String>,
            review_decision: Option<String>,
            status_check_rollup: Option<crate::types::GRollup>,
        }
        let d: D = self.gql_data(&docs::pr_hot(), json!({ "ids": ids }), Priority::Sync, cancel).await?;
        Ok(d.nodes
            .into_iter()
            .flatten()
            .filter_map(|n| {
                Some(PrStatus {
                    node_id: n.id?,
                    updated_at: n.updated_at.as_deref().and_then(ts).unwrap_or(0),
                    state: zis_model::ItemState::parse(n.state.as_deref().unwrap_or("open")),
                    draft: n.is_draft.unwrap_or(false),
                    head_oid: n.head_ref_oid.unwrap_or_default(),
                    mergeable: n.mergeable.unwrap_or_else(|| "UNKNOWN".into()),
                    merge_state: n.merge_state_status.unwrap_or_default(),
                    review_decision: n.review_decision,
                    checks: n.status_check_rollup.and_then(|r| r.state),
                })
            })
            .collect())
    }

    pub async fn labels(&self, repo_node: &str, cancel: &CancellationToken) -> GhResult<Vec<RemoteLabel>> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        struct N {
            labels: Option<Connection<GLabel>>,
        }
        let mut out = Vec::new();
        let mut after: Option<String> = None;
        for _ in 0..20 {
            let d: D = self
                .gql_data(
                    &docs::repo_labels(),
                    json!({ "id": repo_node, "after": after }),
                    Priority::Interactive,
                    cancel,
                )
                .await?;
            let Some(conn) = d.node.and_then(|n| n.labels) else { break };
            let next = conn.page_info.clone();
            out.extend(conn.items().map(Into::into));
            match next {
                Some(PageInfo { has_next: true, end_cursor: Some(c) }) => after = Some(c),
                _ => break,
            }
        }
        Ok(out)
    }

    pub async fn milestones(
        &self,
        repo_node: &str,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<RemoteMilestone>> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        struct N {
            milestones: Option<Connection<GMilestone>>,
        }
        let d: D = self
            .gql_data(&docs::repo_milestones(), json!({ "id": repo_node }), Priority::Interactive, cancel)
            .await?;
        Ok(d.node.and_then(|n| n.milestones).map(|c| c.items().map(Into::into).collect()).unwrap_or_default())
    }

    pub async fn users(
        &self,
        repo_node: &str,
        query: Option<&str>,
        mentionable: bool,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<UserRef>> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            assignable_users: Option<Connection<U>>,
            mentionable_users: Option<Connection<U>>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct U {
            login: String,
            name: Option<String>,
            avatar_url: String,
        }
        let doc = if mentionable { docs::mentionable_users() } else { docs::assignable_users() };
        let d: D = self
            .gql_data(&doc, json!({ "id": repo_node, "q": query }), Priority::Interactive, cancel)
            .await?;
        let conn = d.node.and_then(|n| if mentionable { n.mentionable_users } else { n.assignable_users });
        Ok(conn
            .map(|c| {
                c.items()
                    .map(|u| UserRef { login: u.login, name: u.name, avatar_url: u.avatar_url })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn add_comment(
        &self,
        subject: &str,
        body: &str,
        cancel: &CancellationToken,
    ) -> GhResult<RemoteComment> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct D {
            add_comment: Option<A>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct A {
            comment_edge: Option<E>,
        }
        #[derive(Deserialize)]
        struct E {
            node: Option<GComment>,
        }
        let d: D = self
            .gql_data(
                &docs::add_comment(),
                json!({ "id": subject, "body": body }),
                Priority::Mutation,
                cancel,
            )
            .await?;
        d.add_comment
            .and_then(|a| a.comment_edge)
            .and_then(|e| e.node)
            .map(Into::into)
            .ok_or_else(|| GhError::Decode("comment".into()))
    }

    pub async fn recent_comments_by(
        &self,
        subject: &str,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<RemoteComment>> {
        let (_, detail) = self.item_detail(subject, Priority::Interactive, cancel).await?;
        Ok(detail.comments)
    }

    pub async fn mutate(&self, doc: &str, vars: Value, cancel: &CancellationToken) -> GhResult<Value> {
        self.gql_data::<Value>(doc, vars, Priority::Mutation, cancel).await
    }

    pub async fn update_comment(&self, id: &str, body: &str, cancel: &CancellationToken) -> GhResult<()> {
        self.mutate(&docs::update_comment(), json!({ "id": id, "body": body }), cancel).await.map(|_| ())
    }

    pub async fn delete_comment(&self, id: &str, cancel: &CancellationToken) -> GhResult<()> {
        match self.mutate(docs::DELETE_COMMENT, json!({ "id": id }), cancel).await {
            Ok(_) | Err(GhError::NotFound(_)) => Ok(()),
            Err(e) => Err(e),
        }
    }

    pub async fn react(
        &self,
        subject: &str,
        content: ReactionContent,
        on: bool,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let doc = if on { docs::ADD_REACTION } else { docs::REMOVE_REACTION };
        self.mutate(doc, json!({ "id": subject, "content": content.graphql() }), cancel).await.map(|_| ())
    }

    pub async fn set_state(
        &self,
        node: &str,
        is_pr: bool,
        open: bool,
        reason: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let (doc, vars) = match (is_pr, open) {
            (false, false) => (docs::CLOSE_ISSUE, json!({ "id": node, "reason": reason })),
            (false, true) => (docs::REOPEN_ISSUE, json!({ "id": node })),
            (true, false) => (docs::CLOSE_PR, json!({ "id": node })),
            (true, true) => (docs::REOPEN_PR, json!({ "id": node })),
        };
        self.mutate(doc, vars, cancel).await.map(|_| ())
    }

    pub async fn edit_text(
        &self,
        node: &str,
        is_pr: bool,
        title: Option<&str>,
        body: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let doc = if is_pr { docs::UPDATE_PR_TEXT } else { docs::UPDATE_ISSUE_TEXT };
        self.mutate(doc, json!({ "id": node, "title": title, "body": body }), cancel).await.map(|_| ())
    }

    pub async fn set_milestone(
        &self,
        node: &str,
        is_pr: bool,
        milestone: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let doc = if is_pr { docs::SET_MILESTONE_PR } else { docs::SET_MILESTONE_ISSUE };
        self.mutate(doc, json!({ "id": node, "milestone": milestone }), cancel).await.map(|_| ())
    }

    pub async fn set_issue_type(
        &self,
        node: &str,
        issue_type: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        self.mutate(docs::SET_ISSUE_TYPE, json!({ "id": node, "type": issue_type }), cancel).await.map(|_| ())
    }

    pub async fn issue_types(
        &self,
        repo_node: &str,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<IssueTypeRef>> {
        if !self.probe_caps(cancel).await.issue_types {
            return Ok(Vec::new());
        }
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct N {
            issue_types: Option<Connection<GIssueType>>,
        }
        let d: D = self
            .gql_data(&docs::repo_issue_types(), json!({ "id": repo_node }), Priority::Interactive, cancel)
            .await?;
        Ok(d.node
            .and_then(|n| n.issue_types)
            .map(|c| c.items().filter(|t| t.is_enabled != Some(false)).map(Into::into).collect())
            .unwrap_or_default())
    }

    pub async fn sub_issue(
        &self,
        parent: &str,
        child: &str,
        add: bool,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let doc = if add { docs::ADD_SUB_ISSUE } else { docs::REMOVE_SUB_ISSUE };
        self.mutate(doc, json!({ "parent": parent, "child": child }), cancel).await.map(|_| ())
    }

    pub async fn review(
        &self,
        pr: &str,
        event: ReviewEvent,
        body: &str,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let body = (!body.trim().is_empty()).then_some(body);
        self.mutate(docs::ADD_REVIEW, json!({ "id": pr, "event": event.graphql(), "body": body }), cancel)
            .await
            .map(|_| ())
    }

    pub async fn ready_for_review(&self, pr: &str, cancel: &CancellationToken) -> GhResult<()> {
        self.mutate(docs::READY_FOR_REVIEW, json!({ "id": pr }), cancel).await.map(|_| ())
    }

    pub async fn add_labels(
        &self,
        full: &str,
        number: i64,
        names: &[String],
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        if names.is_empty() {
            return Ok(());
        }
        self.rest::<Value>(
            Method::POST,
            &format!("/repos/{full}/issues/{number}/labels"),
            Some(json!({ "labels": names })),
            None,
            None,
            Priority::Mutation,
            cancel,
        )
        .await
        .map(|_| ())
    }

    pub async fn remove_label(
        &self,
        full: &str,
        number: i64,
        name: &str,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        match self
            .rest::<Value>(
                Method::DELETE,
                &format!("/repos/{full}/issues/{number}/labels/{}", enc(name)),
                None,
                None,
                None,
                Priority::Mutation,
                cancel,
            )
            .await
        {
            Ok(_) | Err(GhError::NotFound(_)) => Ok(()),
            Err(e) => Err(e),
        }
    }

    pub async fn assignees(
        &self,
        full: &str,
        number: i64,
        logins: &[String],
        add: bool,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        if logins.is_empty() {
            return Ok(());
        }
        self.rest::<Value>(
            if add { Method::POST } else { Method::DELETE },
            &format!("/repos/{full}/issues/{number}/assignees"),
            Some(json!({ "assignees": logins })),
            None,
            None,
            Priority::Mutation,
            cancel,
        )
        .await
        .map(|_| ())
    }

    pub async fn request_reviews(
        &self,
        full: &str,
        number: i64,
        logins: &[String],
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let (teams, users): (Vec<&String>, Vec<&String>) = logins.iter().partition(|l| l.contains('/'));
        let team_slugs: Vec<&str> = teams.iter().filter_map(|t| t.split('/').nth(1)).collect();
        self.rest::<Value>(
            Method::POST,
            &format!("/repos/{full}/pulls/{number}/requested_reviewers"),
            Some(json!({ "reviewers": users, "team_reviewers": team_slugs })),
            None,
            None,
            Priority::Mutation,
            cancel,
        )
        .await
        .map(|_| ())
    }

    pub async fn merge(
        &self,
        full: &str,
        number: i64,
        method: MergeMethod,
        sha: &str,
        cancel: &CancellationToken,
    ) -> GhResult<()> {
        let method = match method {
            MergeMethod::Merge => "merge",
            MergeMethod::Squash => "squash",
            MergeMethod::Rebase => "rebase",
        };
        match self
            .rest::<Value>(
                Method::PUT,
                &format!("/repos/{full}/pulls/{number}/merge"),
                Some(json!({ "merge_method": method, "sha": sha })),
                None,
                None,
                Priority::Mutation,
                cancel,
            )
            .await
        {
            Ok(_) => Ok(()),
            Err(GhError::Server(405, m)) => {
                Err(GhError::Validation(format!("GitHub won't merge this yet: {m}")))
            }
            Err(GhError::Server(409, _)) => Err(GhError::Validation(
                "New commits were pushed. Reload the pull request and try again.".into(),
            )),
            Err(e) => Err(e),
        }
    }

    pub async fn create_issue(
        &self,
        full: &str,
        title: &str,
        body: &str,
        labels: &[String],
        assignees: &[String],
        milestone: Option<i64>,
        cancel: &CancellationToken,
    ) -> GhResult<(String, i64)> {
        #[derive(Deserialize)]
        struct R {
            node_id: String,
            number: i64,
        }
        let resp = self
            .rest::<R>(
                Method::POST,
                &format!("/repos/{full}/issues"),
                Some(json!({ "title": title, "body": body, "labels": labels, "assignees": assignees, "milestone": milestone })),
                None,
                None,
                Priority::Mutation,
                cancel,
            )
            .await?;
        let r = resp.body.ok_or_else(|| GhError::Decode("create issue".into()))?;
        Ok((r.node_id, r.number))
    }

    pub async fn label_write(
        &self,
        full: &str,
        current: Option<&str>,
        name: &str,
        color: &str,
        description: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<RemoteLabel> {
        #[derive(Deserialize)]
        struct R {
            node_id: Option<String>,
            name: String,
            color: String,
            description: Option<String>,
        }
        let body = json!({ "name": name, "new_name": name, "color": color.trim_start_matches('#'), "description": description });
        let resp = match current {
            Some(cur) => {
                self.rest::<R>(
                    Method::PATCH,
                    &format!("/repos/{full}/labels/{}", enc(cur)),
                    Some(body),
                    None,
                    None,
                    Priority::Mutation,
                    cancel,
                )
                .await?
            }
            None => {
                self.rest::<R>(
                    Method::POST,
                    &format!("/repos/{full}/labels"),
                    Some(body),
                    None,
                    None,
                    Priority::Mutation,
                    cancel,
                )
                .await?
            }
        };
        let r = resp.body.ok_or_else(|| GhError::Decode("label".into()))?;
        Ok(RemoteLabel { node_id: r.node_id, name: r.name, color: r.color, description: r.description })
    }

    pub async fn label_delete(&self, full: &str, name: &str, cancel: &CancellationToken) -> GhResult<()> {
        match self
            .rest::<Value>(
                Method::DELETE,
                &format!("/repos/{full}/labels/{}", enc(name)),
                None,
                None,
                None,
                Priority::Mutation,
                cancel,
            )
            .await
        {
            Ok(_) | Err(GhError::NotFound(_)) => Ok(()),
            Err(e) => Err(e),
        }
    }

    pub async fn milestone_create(
        &self,
        full: &str,
        title: &str,
        due_on: Option<i64>,
        description: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<RemoteMilestone> {
        #[derive(Deserialize)]
        struct R {
            node_id: String,
            number: i64,
            title: String,
            state: String,
            due_on: Option<String>,
            description: Option<String>,
        }
        let resp = self
            .rest::<R>(
                Method::POST,
                &format!("/repos/{full}/milestones"),
                Some(json!({ "title": title, "due_on": due_on.map(iso), "description": description })),
                None,
                None,
                Priority::Mutation,
                cancel,
            )
            .await?;
        let r = resp.body.ok_or_else(|| GhError::Decode("milestone".into()))?;
        Ok(RemoteMilestone {
            node_id: r.node_id,
            number: r.number,
            title: r.title,
            state: r.state,
            due_on: r.due_on.as_deref().and_then(ts),
            description: r.description,
            open_count: 0,
            closed_count: 0,
        })
    }

    pub async fn milestone_number(&self, node: &str, cancel: &CancellationToken) -> GhResult<Option<i64>> {
        #[derive(Deserialize)]
        struct D {
            node: Option<N>,
        }
        #[derive(Deserialize)]
        struct N {
            number: Option<i64>,
        }
        let d: D = self
            .gql_data(
                "query M($id: ID!) { node(id: $id) { ... on Milestone { number } } }",
                json!({ "id": node }),
                Priority::Interactive,
                cancel,
            )
            .await?;
        Ok(d.node.and_then(|n| n.number))
    }

    pub async fn render_markdown(
        &self,
        text: &str,
        context: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<String> {
        let mut body = json!({ "text": text, "mode": "gfm" });
        if let Some(ctx) = context {
            body["context"] = Value::String(ctx.into());
        }
        let resp = self
            .rest::<String>(
                Method::POST,
                "/markdown",
                Some(body),
                Some("text/html"),
                None,
                Priority::Interactive,
                cancel,
            )
            .await?;
        Ok(resp.body.unwrap_or_default())
    }

    pub async fn pr_files(
        &self,
        full: &str,
        number: i64,
        cancel: &CancellationToken,
    ) -> GhResult<Vec<FileDiff>> {
        #[derive(Deserialize)]
        struct F {
            filename: String,
            previous_filename: Option<String>,
            status: String,
            additions: i64,
            deletions: i64,
            patch: Option<String>,
        }
        let mut out = Vec::new();
        let mut url = Some(format!("/repos/{full}/pulls/{number}/files?per_page=100"));
        let mut pages = 0;
        while let Some(u) = url.take() {
            pages += 1;
            if pages > 30 {
                break;
            }
            let resp =
                self.rest::<Vec<F>>(Method::GET, &u, None, None, None, Priority::Interactive, cancel).await?;
            out.extend(resp.body.unwrap_or_default().into_iter().map(|f| FileDiff {
                path: f.filename,
                previous_path: f.previous_filename,
                status: FileStatus::parse(&f.status),
                additions: f.additions,
                deletions: f.deletions,
                patch: f.patch,
            }));
            url = resp.link_next;
        }
        Ok(out)
    }

    pub async fn notifications(
        &self,
        if_modified_since: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<Notifications> {
        self.notifications_at("/notifications?participating=true&per_page=50", if_modified_since, cancel)
            .await
    }

    pub async fn thread_notifications(
        &self,
        since: i64,
        if_modified_since: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<Notifications> {
        let path = format!("/notifications?all=true&participating=false&per_page=100&since={}", iso(since));
        self.notifications_at(&path, if_modified_since, cancel).await
    }

    async fn notifications_at(
        &self,
        path: &str,
        if_modified_since: Option<&str>,
        cancel: &CancellationToken,
    ) -> GhResult<Notifications> {
        #[derive(Deserialize)]
        struct T {
            id: String,
            reason: String,
            updated_at: String,
            subject: S,
            repository: R,
        }
        #[derive(Deserialize)]
        struct S {
            url: Option<String>,
            #[serde(rename = "type")]
            kind: String,
        }
        #[derive(Deserialize)]
        struct R {
            node_id: Option<String>,
            full_name: String,
        }
        let resp = self
            .rest::<Vec<T>>(Method::GET, path, None, None, if_modified_since, Priority::Signals, cancel)
            .await?;
        let not_modified = resp.status == 304;
        let items = resp
            .body
            .unwrap_or_default()
            .into_iter()
            .map(|t| {
                let number =
                    t.subject.url.as_deref().and_then(|u| u.rsplit('/').next()).and_then(|n| n.parse().ok());
                Notification {
                    thread_id: t.id,
                    reason: t.reason,
                    repo_node: t.repository.node_id,
                    repo_full: t.repository.full_name,
                    kind: match t.subject.kind.as_str() {
                        "Issue" => Some(zis_model::ItemKind::Issue),
                        "PullRequest" => Some(zis_model::ItemKind::Pr),
                        _ => None,
                    },
                    number,
                    updated_at: ts(&t.updated_at).unwrap_or(0),
                }
            })
            .collect();
        Ok(Notifications {
            items,
            last_modified: resp.last_modified,
            poll_interval: resp.poll_interval,
            not_modified,
        })
    }

    pub async fn item_node_by_number(
        &self,
        full: &str,
        number: i64,
        cancel: &CancellationToken,
    ) -> GhResult<Option<String>> {
        let (owner, name) = split_full(full)?;
        #[derive(Deserialize)]
        struct D {
            repository: Option<R>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct R {
            issue_or_pull_request: Option<N>,
        }
        #[derive(Deserialize)]
        struct N {
            id: Option<String>,
        }
        let d: D = self
            .gql_data(
                "query ByNumber($o: String!, $n: String!, $k: Int!) { repository(owner: $o, name: $n) { issueOrPullRequest(number: $k) { ... on Issue { id } ... on PullRequest { id } } } }",
                json!({ "o": owner, "n": name, "k": number }),
                Priority::Interactive,
                cancel,
            )
            .await?;
        Ok(d.repository.and_then(|r| r.issue_or_pull_request).and_then(|n| n.id))
    }
}
