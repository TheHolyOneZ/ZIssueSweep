use std::sync::Arc;

use zis_github::{GithubClient, Host, Priority, TemplateCreate};
use zis_model::{
    AccountId, ApiError, ApiResult, ErrorKind, GITHUB_HOST, IssueTemplates, ItemId, ItemSummary,
    NewIssueInput, RepoHit, RepoId, SimilarIssue, remote::RemoteRepo,
};
use zis_store::{ApplyMode, Participation};

use crate::engine::{Engine, Runtime, err};

pub fn host_name(host: Option<&str>) -> String {
    Host::new(host.filter(|h| !h.trim().is_empty()).unwrap_or(GITHUB_HOST)).name
}

fn clean_segment(s: &str) -> Option<&str> {
    let s = s.trim();
    (!s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')))
        .then_some(s)
}

fn strip_host<'a>(text: &'a str, host: &str) -> &'a str {
    let t =
        text.trim().trim_start_matches("https://").trim_start_matches("http://").trim_start_matches("www.");
    t.strip_prefix(host).map(|r| r.trim_start_matches('/')).unwrap_or(t)
}

pub fn parse_repo_ref(text: &str, host: &str) -> Option<String> {
    let rest = strip_host(text, host);
    let mut parts = rest.split(['/', '#', '?']).filter(|p| !p.is_empty());
    let owner = clean_segment(parts.next()?)?;
    let name = clean_segment(parts.next()?.trim_end_matches(".git"))?;
    let looks_like_url = text.contains('/') && (text.contains(host) || text.matches('/').count() == 1);
    looks_like_url.then(|| format!("{owner}/{name}"))
}

pub fn parse_item_link(text: &str, host: &str) -> Option<(String, i64)> {
    let rest = strip_host(text, host);
    let parts: Vec<&str> = rest.split(['/', '?']).filter(|p| !p.is_empty()).collect();
    if let [owner, name, kind, number, ..] = parts.as_slice()
        && matches!(*kind, "issues" | "pull" | "pulls")
    {
        let number = number.split('#').next()?.parse().ok().filter(|n: &i64| *n > 0)?;
        return Some((format!("{}/{}", clean_segment(owner)?, clean_segment(name)?), number));
    }
    let (repo, number) = rest.split_once('#')?;
    let (owner, name) = repo.split_once('/')?;
    let number = number.trim().parse().ok().filter(|n: &i64| *n > 0)?;
    Some((format!("{}/{}", clean_segment(owner)?, clean_segment(name)?), number))
}

impl Engine {
    pub(crate) async fn runtime_for_host(&self, host: &str) -> ApiResult<(AccountId, Arc<Runtime>)> {
        let accounts = self.store.accounts().await.map_err(err)?;
        accounts
            .iter()
            .filter(|a| a.enabled && a.host == host)
            .find_map(|a| self.runtime(a.id).ok().map(|rt| (a.id, rt)))
            .ok_or_else(|| ApiError::new(ErrorKind::NoAccount, format!("Sign in to {host} first")))
    }

    async fn hit(&self, host: &str, repo: RemoteRepo, stars: i64) -> RepoHit {
        let repo_id = self.store.repo_for_node(host.to_string(), repo.node_id.clone()).await.ok().flatten();
        RepoHit {
            host: host.to_string(),
            full_name: format!("{}/{}", repo.owner, repo.name),
            description: repo.description,
            stars,
            is_private: repo.is_private,
            is_archived: repo.is_archived,
            has_issues: repo.has_issues,
            permission: repo.viewer_permission,
            repo_id,
        }
    }

    pub async fn search_repos(&self, host: Option<String>, text: String) -> ApiResult<Vec<RepoHit>> {
        let host = host_name(host.as_deref());
        let text = text.trim().to_string();
        if text.chars().count() < 2 {
            return Ok(Vec::new());
        }
        let (_, rt) = self.runtime_for_host(&host).await?;
        let mut out: Vec<RepoHit> = Vec::new();
        if let Some(full) = parse_repo_ref(&text, &host)
            && let Ok(repo) = rt.client.repo_by_name(&full, &rt.cancel).await
        {
            out.push(self.hit(&host, repo, 0).await);
        }
        let query = parse_repo_ref(&text, &host).unwrap_or_else(|| text.clone());
        let hits = rt.client.search_repos(&query, &rt.cancel).await.map_err(err)?;
        for h in hits {
            if out
                .iter()
                .any(|o| o.full_name.eq_ignore_ascii_case(&format!("{}/{}", h.repo.owner, h.repo.name)))
            {
                if let Some(first) = out.first_mut() {
                    first.stars = first.stars.max(h.stars);
                }
                continue;
            }
            out.push(self.hit(&host, h.repo, h.stars).await);
        }
        out.truncate(12);
        Ok(out)
    }

    pub async fn issue_templates(
        &self,
        host: Option<String>,
        full_name: String,
    ) -> ApiResult<IssueTemplates> {
        let host = host_name(host.as_deref());
        let (_, rt) = self.runtime_for_host(&host).await?;
        rt.client.issue_templates(full_name.trim(), &rt.cancel).await.map_err(err)
    }

    pub async fn similar_issues(
        &self,
        host: Option<String>,
        full_name: String,
        text: String,
    ) -> ApiResult<Vec<SimilarIssue>> {
        let host = host_name(host.as_deref());
        if zis_github::similar_terms(&text, 4).is_empty() {
            return Ok(Vec::new());
        }
        let (_, rt) = self.runtime_for_host(&host).await?;
        let hits = rt.client.similar_issues(full_name.trim(), &text, &rt.cancel).await.map_err(err)?;
        let mut out = Vec::with_capacity(hits.len());
        for h in hits {
            let item_id =
                self.store.find_item(host.clone(), full_name.clone(), h.number).await.ok().flatten();
            out.push(SimilarIssue {
                number: h.number,
                title: h.title,
                url: h.url,
                state: h.state,
                state_reason: h.state_reason,
                comment_count: h.comment_count,
                updated_at: h.updated_at,
                item_id,
            });
        }
        Ok(out)
    }

    async fn track_repo(
        &self,
        account: AccountId,
        host: &str,
        client: &GithubClient,
        remote: Option<RemoteRepo>,
        full: &str,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> ApiResult<RepoId> {
        let remote = match remote {
            Some(r) => r,
            None => client.repo_by_name(full, cancel).await.map_err(err)?,
        };
        let node = remote.node_id.clone();
        let tracked =
            self.store.participant_repos(account, host.to_string(), vec![remote], true).await.map_err(err)?;
        match tracked.get(&node) {
            Some(Participation::Tracked(id)) => Ok(*id),
            _ => match self.store.repo_for_node(host.to_string(), node).await.map_err(err)? {
                Some(id) => {
                    let repo = self.store.repo(id).await.map_err(err)?;
                    if repo.excluded {
                        Err(ApiError::validation(format!(
                            "{} is hidden in Repositories. Show it again to follow issues there.",
                            repo.full_name
                        )))
                    } else {
                        Ok(id)
                    }
                }
                None => Err(ApiError::not_found(format!("{full} isn't available"))),
            },
        }
    }

    pub async fn follow_link(&self, link: String) -> ApiResult<ItemSummary> {
        let accounts = self.store.accounts().await.map_err(err)?;
        let hosts: Vec<String> = accounts.iter().filter(|a| a.enabled).map(|a| a.host.clone()).collect();
        let (host, full, number) = hosts
            .iter()
            .chain(std::iter::once(&GITHUB_HOST.to_string()))
            .find_map(|h| parse_item_link(&link, h).map(|(full, n)| (h.clone(), full, n)))
            .ok_or_else(|| {
                ApiError::validation(
                    "Paste a link to an issue or pull request, like github.com/owner/name/issues/12",
                )
            })?;
        if let Some(id) = self.store.find_item(host.clone(), full.clone(), number).await.map_err(err)? {
            self.store.set_following(id, true).await.map_err(err)?;
            return self.summary(id).await;
        }
        let (account, rt) = self.runtime_for_host(&host).await?;
        let (remote_repo, item) = rt.client.item_by_number(&full, number, &rt.cancel).await.map_err(err)?;
        let repo_id =
            self.track_repo(account, &host, &rt.client, Some(remote_repo), &full, &rt.cancel).await?;
        let epoch = self.store.epoch(account);
        let report = self
            .store
            .apply_items(account, epoch, repo_id, vec![item], ApplyMode::Targeted)
            .await
            .map_err(err)?;
        let id = *report.touched.first().ok_or_else(|| ApiError::other("GitHub didn't return that issue"))?;
        self.store.set_following(id, true).await.map_err(err)?;
        self.store.mark_seen_quiet(id).await.map_err(err)?;
        self.summary(id).await
    }

    pub async fn set_following(&self, id: ItemId, on: bool) -> ApiResult<Option<ItemSummary>> {
        if self.store.set_following(id, on).await.map_err(err)? {
            Ok(Some(self.summary(id).await?))
        } else {
            Ok(None)
        }
    }

    async fn summary(&self, id: ItemId) -> ApiResult<ItemSummary> {
        self.store
            .summaries(vec![id])
            .await
            .map_err(err)?
            .pop()
            .ok_or_else(|| ApiError::not_found("That item is no longer in the cache"))
    }

    pub async fn upload_asset(
        &self,
        host: Option<String>,
        full_name: String,
        as_account: Option<AccountId>,
        name: String,
        bytes: Vec<u8>,
    ) -> ApiResult<String> {
        let host = host_name(host.as_deref());
        let full = full_name.trim().to_string();
        let (owner, repo) =
            full.split_once('/').ok_or_else(|| ApiError::validation("Pick a repository first"))?;
        let known = self.store.repo_by_name(host.clone(), owner.into(), repo.into()).await.map_err(err)?;
        let (_, rt) = match known {
            Some(id) => self.runtime_for_repo(id, as_account).await?,
            None => self.runtime_for_host(&host).await?,
        };
        rt.client.upload_asset(&full, &name, bytes, &rt.cancel).await.map_err(err)
    }

    pub async fn create_issue(&self, input: NewIssueInput) -> ApiResult<ItemSummary> {
        let title = input.title.trim();
        if title.is_empty() {
            return Err(ApiError::validation("An issue needs a title"));
        }
        let host = host_name(input.host.as_deref());
        let known = match (input.repo_id, input.repo_full_name.as_deref()) {
            (Some(id), _) => Some(id),
            (None, Some(full)) => {
                let (owner, name) = full
                    .trim()
                    .split_once('/')
                    .ok_or_else(|| ApiError::validation("Pick a repository first"))?;
                self.store.repo_by_name(host.clone(), owner.into(), name.into()).await.map_err(err)?
            }
            (None, None) => return Err(ApiError::validation("Pick a repository first")),
        };
        let (account, rt, full, mut repo_node) = match known {
            Some(id) => {
                let (account, rt) = self.runtime_for_repo(id, None).await?;
                let target = self.store.repo_target(id).await.map_err(err)?;
                let node = target.node_id.clone();
                (account, rt, target.full_name(), Some(node))
            }
            None => {
                let (account, rt) = self.runtime_for_host(&host).await?;
                (account, rt, input.repo_full_name.clone().unwrap_or_default().trim().to_string(), None)
            }
        };
        let mut remote = None;
        let template = input
            .template
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty() && input.assignees.is_empty() && input.milestone_id.is_none());
        let mut created = None;
        if let Some(template) = template {
            if repo_node.is_none() {
                let r = rt.client.repo_by_name(&full, &rt.cancel).await.map_err(err)?;
                repo_node = Some(r.node_id.clone());
                remote = Some(r);
            }
            let node = repo_node.clone().unwrap_or_default();
            if let TemplateCreate::Created(id, number) = rt
                .client
                .create_issue_from_template(&node, title, &input.body, template, &rt.cancel)
                .await
                .map_err(err)?
            {
                if !input.labels.is_empty()
                    && let Err(e) = rt.client.add_labels(&full, number, &input.labels, &rt.cancel).await
                {
                    tracing::warn!("labels after creating {full}#{number}: {e}");
                }
                created = Some(id);
            }
        }
        let node = match created {
            Some(id) => id,
            None => {
                let milestone = match &input.milestone_id {
                    Some(node) => rt.client.milestone_number(node, &rt.cancel).await.map_err(err)?,
                    None => None,
                };
                rt.client
                    .create_issue(
                        &full,
                        title,
                        &input.body,
                        &input.labels,
                        &input.assignees,
                        milestone,
                        &rt.cancel,
                    )
                    .await
                    .map_err(err)?
                    .0
            }
        };
        let repo_id = match known {
            Some(id) => id,
            None => self.track_repo(account, &host, &rt.client, remote, &full, &rt.cancel).await?,
        };
        let epoch = self.store.epoch(account);
        let (found, _) =
            rt.client.nodes_refresh(&[node], Priority::Interactive, &rt.cancel).await.map_err(err)?;
        let items: Vec<_> = found.into_iter().map(|(_, _, item)| item).collect();
        let report =
            self.store.apply_items(account, epoch, repo_id, items, ApplyMode::Targeted).await.map_err(err)?;
        let id = *report
            .touched
            .first()
            .ok_or_else(|| ApiError::other("Created, but GitHub hasn't indexed it yet"))?;
        self.store.mark_seen_quiet(id).await.map_err(err)?;
        self.summary(id).await
    }
}
