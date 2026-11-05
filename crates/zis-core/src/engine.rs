use std::collections::HashMap;
use std::sync::Arc;

use futures::StreamExt;
use serde::Deserialize;
use serde_json::Value;

use crate::error::{Error, Result};
use crate::github::GitHub;
use crate::github::queries::{self, SweepTarget};
use crate::github::types::{Connection, GqlIssue, GqlRateLimit, reaction_groups};
use crate::models::{
    Actor, Affiliation, AssignableUser, BulkResult, CloseReason, Comment, IssueDetail, IssueSummary, Label,
    LabelInput, NewIssueInput, RateLimit, ReactionContent, Repo, SweepEventKind, SweepPhase, SweepProgress,
    SweepReport, Viewer,
};
use crate::store::{ApplyContext, IssueRecord, RepoRecord, Store, iso_days_ago, iso_shift_secs, now_iso};

pub const BATCH_SIZE: usize = 12;
pub const PAGE_SIZE: u32 = 50;
pub const CONCURRENCY: usize = 3;
pub const MAX_PAGES: usize = 40;
pub const DISCOVERY_TTL_HOURS: i64 = 6;
pub const HISTORY_PAGE_SIZE: u32 = 100;
pub const HISTORY_BUDGET: usize = 8;
pub const HISTORY_BUDGET_DEEP: usize = 200;

#[derive(Deserialize)]
struct RepoIssues {
    #[serde(default)]
    issues: Connection<GqlIssue>,
}

#[derive(Clone)]
struct Plan {
    repo: Repo,
    since: Option<String>,
    open_only: bool,
    import: bool,
}

struct RepoOutcome {
    plan: Plan,
    issues: Vec<GqlIssue>,
    complete: bool,
    error: Option<String>,
}

pub struct Engine {
    gh: GitHub,
    store: Arc<Store>,
}

impl std::fmt::Debug for Engine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Engine").finish_non_exhaustive()
    }
}

fn older_than_hours(iso: Option<&str>, hours: i64) -> bool {
    match iso.and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok()) {
        Some(at) => chrono::Utc::now().signed_duration_since(at) > chrono::Duration::hours(hours),
        None => true,
    }
}

impl Engine {
    pub fn new(gh: GitHub, store: Arc<Store>) -> Self {
        Self { gh, store }
    }

    pub fn store(&self) -> &Arc<Store> {
        &self.store
    }

    pub fn github(&self) -> &GitHub {
        &self.gh
    }

    pub async fn verify(&self) -> Result<Viewer> {
        let (viewer, rate) = self.gh.viewer().await?;
        self.store.set_viewer(&viewer)?;
        if let Some(rate) = rate {
            self.store.set_rate_limit(&rate)?;
        }
        Ok(viewer)
    }

    pub async fn ensure_viewer(&self) -> Result<Viewer> {
        match self.store.viewer()? {
            Some(v) => Ok(v),
            None => self.verify().await,
        }
    }

    fn viewer_login(&self) -> Result<String> {
        Ok(self.store.viewer()?.map(|v| v.login).unwrap_or_default())
    }

    pub async fn discover(&self) -> Result<usize> {
        let viewer = self.ensure_viewer().await?;
        let settings = self.store.settings()?;
        let (owned, rate) = self.gh.owned_repos().await?;
        let mut records: HashMap<String, RepoRecord> = HashMap::new();
        for repo in owned {
            let rec = RepoRecord::from_gql(repo, &viewer.login, Affiliation::Collaborator);
            records.insert(rec.id.clone(), rec);
        }
        let mut rate = rate;
        if settings.include_contributed {
            let (contributed, r) = self.gh.contributed_repos().await?;
            rate = r.or(rate);
            for repo in contributed {
                if records.contains_key(&repo.id) {
                    continue;
                }
                let rec = RepoRecord::from_gql(repo, &viewer.login, Affiliation::Contributor);
                records.insert(rec.id.clone(), rec);
            }
        }
        if let Some(rate) = rate {
            self.store.set_rate_limit(&rate)?;
        }
        let mut list: Vec<RepoRecord> = records.into_values().collect();
        list.sort_by(|a, b| {
            a.affiliation.rank().cmp(&b.affiliation.rank()).then(a.full_name.cmp(&b.full_name))
        });
        let count = self.store.upsert_repos(&list, true)?;
        self.store.meta_set("last_discovery", &now_iso())?;
        Ok(count)
    }

    pub async fn add_repo(&self, full_name: &str) -> Result<Repo> {
        let viewer = self.ensure_viewer().await?;
        let cleaned = full_name
            .trim()
            .trim_start_matches("https://github.com/")
            .trim_end_matches('/')
            .trim_end_matches(".git");
        let (owner, name) =
            cleaned.split_once('/').ok_or_else(|| Error::Other("use the owner/name format".into()))?;
        let repo = self.gh.repo_by_name(owner, name).await?;
        let rec = RepoRecord::from_gql(repo, &viewer.login, Affiliation::Manual);
        let id = rec.id.clone();
        self.store.upsert_repos(&[rec], false)?;
        self.store.set_repo_flags(&id, None, None, Some(false))?;
        self.store.get_repo(&id)
    }

    pub async fn sweep<F>(&self, force_full: bool, progress: F) -> Result<SweepReport>
    where
        F: Fn(SweepProgress) + Send + Sync,
    {
        let viewer = self.ensure_viewer().await?;
        let settings = self.store.settings()?;
        let started_at = now_iso();
        self.store.wake_snoozes()?;

        let needs_discovery = self.store.list_repos()?.is_empty()
            || older_than_hours(self.store.meta_get("last_discovery")?.as_deref(), DISCOVERY_TTL_HOURS)
            || force_full;
        if needs_discovery {
            progress(SweepProgress { phase: SweepPhase::Discover, done: 0, total: 0, current: None });
            self.discover().await?;
        }

        let repos = self.store.sweepable_repos(settings.include_archived, settings.include_forks)?;
        let since_mark = iso_shift_secs(&started_at, -90);
        let import_cutoff = iso_days_ago(i64::from(settings.import_window_days));
        let full_hours = i64::from(settings.full_sweep_hours.max(1));

        let mut plans = Vec::with_capacity(repos.len());
        for repo in repos {
            let (last, last_full) = self.store.repo_sweep_marks(&repo.id)?;
            let import = last.is_none();
            let full = import || force_full || older_than_hours(last_full.as_deref(), full_hours);
            plans.push(Plan { since: if full { None } else { last }, open_only: full, import, repo });
        }

        let total = plans.len() as u32;
        let plan_ids: Vec<String> = plans.iter().map(|p| p.repo.id.clone()).collect();
        progress(SweepProgress { phase: SweepPhase::Sweep, done: 0, total, current: None });

        let batches: Vec<Vec<Plan>> = plans.chunks(BATCH_SIZE).map(<[Plan]>::to_vec).collect();
        let mut stream = futures::stream::iter(batches.into_iter().map(|batch| self.sweep_batch(batch)))
            .buffer_unordered(CONCURRENCY);

        let mut report =
            SweepReport { started_at: started_at.clone(), full: force_full, ..Default::default() };
        let mut done = 0u32;
        let mut rate: Option<RateLimit> = None;
        while let Some(result) = stream.next().await {
            let (outcomes, batch_rate) = match result {
                Ok(v) => v,
                Err(err @ (Error::Unauthorized | Error::RateLimited { .. })) => return Err(err),
                Err(err) => {
                    report.errors.push(err.to_string());
                    continue;
                }
            };
            rate = batch_rate.or(rate);
            for outcome in outcomes {
                done += 1;
                let name = outcome.plan.repo.full_name.clone();
                if let Some(err) = outcome.error {
                    report.errors.push(format!("{name}: {err}"));
                    continue;
                }
                let ids: Vec<String> = outcome.issues.iter().map(|i| i.id.clone()).collect();
                let records: Vec<IssueRecord> = outcome
                    .issues
                    .into_iter()
                    .map(|i| IssueRecord::from_gql(i, &outcome.plan.repo.id))
                    .collect();
                let ctx = ApplyContext {
                    viewer: &viewer.login,
                    import: outcome.plan.import,
                    quiet: false,
                    import_cutoff: &import_cutoff,
                    now: &started_at,
                };
                report.issues_touched += records.len() as u32;
                let events = self.store.apply_issues(&records, &name, &ctx)?;
                if outcome.plan.open_only && outcome.complete {
                    self.store.close_missing_open(&outcome.plan.repo.id, &ids)?;
                }
                if outcome.complete {
                    self.store.mark_repo_swept(&outcome.plan.repo.id, &since_mark, outcome.plan.open_only)?;
                }
                report.repos_swept += 1;
                report.events.extend(events);
                progress(SweepProgress { phase: SweepPhase::Sweep, done, total, current: Some(name) });
            }
        }
        drop(stream);

        if settings.closed_history != "off" {
            match self
                .history_phase(
                    &settings.closed_history,
                    &plan_ids,
                    force_full,
                    &viewer.login,
                    &started_at,
                    &progress,
                )
                .await
            {
                Ok((loaded, history_rate)) => {
                    report.history_loaded = loaded;
                    rate = history_rate.or(rate);
                }
                Err(err @ (Error::Unauthorized | Error::RateLimited { .. })) => return Err(err),
                Err(err) => report.errors.push(format!("closed history: {err}")),
            }
        }

        report.new_issues =
            report.events.iter().filter(|e| e.kind == SweepEventKind::NewIssue).count() as u32;
        report.new_comments =
            report.events.iter().filter(|e| e.kind == SweepEventKind::NewComment).count() as u32;
        self.store.record_events(&report.events)?;
        if let Some(rate) = rate.clone() {
            self.store.set_rate_limit(&rate)?;
        }
        report.rate_limit = rate.or(self.store.rate_limit()?);
        report.finished_at = now_iso();
        self.store.meta_set("last_sweep", &serde_json::to_string(&report)?)?;
        progress(SweepProgress { phase: SweepPhase::Finish, done: total, total, current: None });
        Ok(report)
    }

    async fn history_phase<F>(
        &self,
        window: &str,
        repo_ids: &[String],
        deep: bool,
        viewer: &str,
        now: &str,
        progress: &F,
    ) -> Result<(u32, Option<RateLimit>)>
    where
        F: Fn(SweepProgress) + Send + Sync,
    {
        let since = self.store.prepare_history(window)?;
        let mut queue = self.store.history_pending(repo_ids)?;
        let total = repo_ids.len() as u32;
        let mut finished = total.saturating_sub(queue.len() as u32);
        if queue.is_empty() {
            return Ok((0, None));
        }
        progress(SweepProgress { phase: SweepPhase::History, done: finished, total, current: None });
        let mut budget = if deep { HISTORY_BUDGET_DEEP } else { HISTORY_BUDGET };
        let mut loaded = 0u32;
        let mut rate = None;
        let ctx = ApplyContext { viewer, import: false, quiet: true, import_cutoff: now, now };
        while budget > 0 && !queue.is_empty() {
            budget -= 1;
            let batch: Vec<(String, String, Option<String>)> =
                queue.drain(..queue.len().min(BATCH_SIZE)).collect();
            let targets: Vec<SweepTarget<'_>> = batch
                .iter()
                .enumerate()
                .map(|(i, (id, _, cursor))| SweepTarget {
                    alias: format!("h{i}"),
                    repo_id: id,
                    since: since.as_deref(),
                    states: Some("CLOSED"),
                    after: cursor.as_deref(),
                })
                .collect();
            let query = queries::sweep_batch(&targets, HISTORY_PAGE_SIZE);
            let (data, errors) =
                self.gh.graphql_partial::<Value>(&query, Value::Object(Default::default())).await?;
            let mut data = data.unwrap_or(Value::Null);
            rate = data
                .get("rateLimit")
                .cloned()
                .and_then(|v| serde_json::from_value::<GqlRateLimit>(v).ok())
                .map(RateLimit::from)
                .or(rate);
            if data.is_null() && !errors.is_empty() {
                return Err(Error::GraphQl(errors.into_iter().map(|e| e.message).collect()));
            }
            for (i, (id, name, _)) in batch.into_iter().enumerate() {
                let node = data.get_mut(format!("h{i}")).map(Value::take).unwrap_or(Value::Null);
                if node.is_null() {
                    continue;
                }
                let Ok(parsed) = serde_json::from_value::<RepoIssues>(node) else { continue };
                let next = parsed.issues.next_cursor();
                let records: Vec<IssueRecord> = parsed
                    .issues
                    .items()
                    .into_iter()
                    .map(|issue| IssueRecord::from_gql(issue, &id))
                    .collect();
                loaded += records.len() as u32;
                self.store.apply_issues(&records, &name, &ctx)?;
                match next {
                    Some(cursor) => {
                        self.store.set_history_progress(&id, Some(&cursor), false)?;
                        queue.push((id, name.clone(), Some(cursor)));
                    }
                    None => {
                        self.store.set_history_progress(&id, None, true)?;
                        finished += 1;
                    }
                }
                progress(SweepProgress {
                    phase: SweepPhase::History,
                    done: finished,
                    total,
                    current: Some(name),
                });
            }
        }
        Ok((loaded, rate))
    }

    async fn sweep_batch(&self, batch: Vec<Plan>) -> Result<(Vec<RepoOutcome>, Option<RateLimit>)> {
        let targets: Vec<SweepTarget<'_>> = batch
            .iter()
            .enumerate()
            .map(|(i, p)| SweepTarget {
                alias: format!("r{i}"),
                repo_id: &p.repo.id,
                since: p.since.as_deref(),
                states: p.open_only.then_some("OPEN"),
                after: None,
            })
            .collect();
        let query = queries::sweep_batch(&targets, PAGE_SIZE);
        let (data, errors) =
            self.gh.graphql_partial::<Value>(&query, Value::Object(Default::default())).await?;
        let mut data = data.unwrap_or(Value::Null);
        let rate = data
            .get("rateLimit")
            .cloned()
            .and_then(|v| serde_json::from_value::<GqlRateLimit>(v).ok())
            .map(RateLimit::from);
        if data.is_null() && !errors.is_empty() {
            return Err(Error::GraphQl(errors.into_iter().map(|e| e.message).collect()));
        }

        let mut outcomes = Vec::with_capacity(batch.len());
        for (i, plan) in batch.into_iter().enumerate() {
            let alias = format!("r{i}");
            let error = errors.iter().find(|e| e.alias() == Some(alias.as_str())).map(|e| e.message.clone());
            let node = data.get_mut(&alias).map(Value::take).unwrap_or(Value::Null);
            if node.is_null() {
                outcomes.push(RepoOutcome {
                    plan,
                    issues: Vec::new(),
                    complete: false,
                    error: Some(error.unwrap_or_else(|| "repository is no longer reachable".into())),
                });
                continue;
            }
            let parsed: RepoIssues = match serde_json::from_value(node) {
                Ok(p) => p,
                Err(err) => {
                    outcomes.push(RepoOutcome {
                        plan,
                        issues: Vec::new(),
                        complete: false,
                        error: Some(err.to_string()),
                    });
                    continue;
                }
            };
            let mut cursor = parsed.issues.next_cursor();
            let mut issues = parsed.issues.items();
            let mut complete = true;
            let mut pages = 1;
            while let Some(after) = cursor.take() {
                if pages >= MAX_PAGES {
                    complete = false;
                    break;
                }
                pages += 1;
                match self.fetch_page(&plan, &after).await {
                    Ok(conn) => {
                        cursor = conn.next_cursor();
                        issues.extend(conn.items());
                    }
                    Err(err @ (Error::Unauthorized | Error::RateLimited { .. })) => return Err(err),
                    Err(_) => {
                        complete = false;
                        break;
                    }
                }
            }
            outcomes.push(RepoOutcome { plan, issues, complete, error: None });
        }
        Ok((outcomes, rate))
    }

    async fn fetch_page(&self, plan: &Plan, after: &str) -> Result<Connection<GqlIssue>> {
        let target = SweepTarget {
            alias: "r0".into(),
            repo_id: &plan.repo.id,
            since: plan.since.as_deref(),
            states: plan.open_only.then_some("OPEN"),
            after: Some(after),
        };
        let query = queries::sweep_batch(std::slice::from_ref(&target), PAGE_SIZE);
        let mut data: Value = self.gh.graphql(&query, Value::Object(Default::default())).await?;
        let node = data.get_mut("r0").map(Value::take).unwrap_or(Value::Null);
        let parsed: RepoIssues = serde_json::from_value(node)?;
        Ok(parsed.issues)
    }

    pub fn cached_detail(&self, id: &str) -> Result<Option<IssueDetail>> {
        let Some(mut detail) = self.store.load_detail(id)? else { return Ok(None) };
        let viewer = self.viewer_login()?;
        if let Ok(summary) = self.store.get_issue(id, &viewer) {
            detail.summary = summary;
        }
        Ok(Some(detail))
    }

    pub async fn issue_detail(&self, id: &str) -> Result<IssueDetail> {
        let viewer = self.ensure_viewer().await?;
        let fetch = self.gh.issue_detail(id).await?;
        if let Some(rate) = &fetch.rate_limit {
            self.store.set_rate_limit(rate)?;
        }
        let issue = fetch.detail.issue.clone();
        let repo_ref = issue
            .repository
            .clone()
            .ok_or_else(|| Error::Other("issue response is missing its repository".into()))?;
        if self.store.get_repo(&repo_ref.id).is_err() {
            if let Some((owner, name)) = repo_ref.name_with_owner.split_once('/') {
                let repo = self.gh.repo_by_name(owner, name).await?;
                let rec = RepoRecord::from_gql(repo, &viewer.login, Affiliation::Manual);
                self.store.upsert_repos(&[rec], false)?;
            }
        }
        let record = IssueRecord::from_gql(issue, &repo_ref.id);
        self.store.upsert_issue_record(&record)?;
        let summary = self.store.get_issue(id, &viewer.login)?;
        let detail = IssueDetail {
            summary,
            body: fetch.detail.body,
            body_html: fetch.detail.body_html,
            viewer_can_update: fetch.detail.viewer_can_update,
            viewer_did_author: fetch.detail.viewer_did_author,
            reactions: reaction_groups(fetch.detail.reaction_groups),
            comments: fetch.comments.into_iter().map(Comment::from).collect(),
            timeline: fetch
                .detail
                .timeline_items
                .items()
                .into_iter()
                .filter_map(|t| t.into_event())
                .collect(),
            fetched_at: now_iso(),
        };
        self.store.save_detail(&detail)?;
        Ok(detail)
    }

    async fn refreshed(&self, issue_id: &str) -> Result<IssueDetail> {
        let detail = self.issue_detail(issue_id).await?;
        self.store.mark_read(&[issue_id.to_string()])?;
        let viewer = self.viewer_login()?;
        let summary = self.store.get_issue(issue_id, &viewer)?;
        Ok(IssueDetail { summary, ..detail })
    }

    pub async fn add_comment(&self, issue_id: &str, body: &str) -> Result<IssueDetail> {
        self.gh.add_comment(issue_id, body).await?;
        self.refreshed(issue_id).await
    }

    pub async fn update_comment(&self, issue_id: &str, comment_id: &str, body: &str) -> Result<IssueDetail> {
        self.gh.update_comment(comment_id, body).await?;
        self.refreshed(issue_id).await
    }

    pub async fn delete_comment(&self, issue_id: &str, comment_id: &str) -> Result<IssueDetail> {
        self.gh.delete_comment(comment_id).await?;
        self.refreshed(issue_id).await
    }

    pub async fn set_reaction(
        &self,
        issue_id: &str,
        subject_id: &str,
        content: ReactionContent,
        on: bool,
    ) -> Result<IssueDetail> {
        self.gh.set_reaction(subject_id, content, on).await?;
        self.refreshed(issue_id).await
    }

    pub async fn set_labels(&self, issue_id: &str, add: &[String], remove: &[String]) -> Result<IssueDetail> {
        self.gh.add_labels(issue_id, add).await?;
        self.gh.remove_labels(issue_id, remove).await?;
        self.refreshed(issue_id).await
    }

    pub async fn set_assignees(
        &self,
        issue_id: &str,
        add_ids: &[String],
        remove_logins: &[String],
    ) -> Result<IssueDetail> {
        let mut resolved = Vec::with_capacity(add_ids.len());
        for id in add_ids {
            match id.strip_prefix("login:") {
                Some(login) => resolved.push(self.gh.user_id(login).await?),
                None => resolved.push(id.clone()),
            }
        }
        self.gh.add_assignees(issue_id, &resolved).await?;
        let mut remove_ids = Vec::with_capacity(remove_logins.len());
        for login in remove_logins {
            remove_ids.push(self.gh.user_id(login).await?);
        }
        self.gh.remove_assignees(issue_id, &remove_ids).await?;
        self.refreshed(issue_id).await
    }

    pub async fn close_issue(&self, issue_id: &str, reason: CloseReason) -> Result<IssueDetail> {
        self.gh.close_issue(issue_id, reason).await?;
        self.refreshed(issue_id).await
    }

    pub async fn reopen_issue(&self, issue_id: &str) -> Result<IssueDetail> {
        self.gh.reopen_issue(issue_id).await?;
        self.refreshed(issue_id).await
    }

    pub async fn update_issue(
        &self,
        issue_id: &str,
        title: Option<&str>,
        body: Option<&str>,
    ) -> Result<IssueDetail> {
        self.gh.update_issue(issue_id, title, body).await?;
        self.refreshed(issue_id).await
    }

    pub async fn create_issue(&self, input: &NewIssueInput) -> Result<IssueSummary> {
        let viewer = self.ensure_viewer().await?;
        let issue = self
            .gh
            .create_issue(
                &input.repo_id,
                input.title.trim(),
                &input.body,
                &input.label_ids,
                &input.assignee_ids,
            )
            .await?;
        let id = issue.id.clone();
        let record = IssueRecord::from_gql(issue, &input.repo_id);
        self.store.upsert_issue_record(&record)?;
        self.store.mark_read(std::slice::from_ref(&id))?;
        self.store.get_issue(&id, &viewer.login)
    }

    fn absorb(result: &mut BulkResult, id: &str, outcome: Result<bool>) -> Result<()> {
        match outcome {
            Ok(true) => result.done += 1,
            Ok(false) => result.skipped += 1,
            Err(err @ (Error::Unauthorized | Error::RateLimited { .. })) => return Err(err),
            Err(err) => result.failed.push(format!("{id}: {err}")),
        }
        Ok(())
    }

    pub async fn bulk_assign_self(&self, ids: &[String]) -> Result<BulkResult> {
        let viewer = self.ensure_viewer().await?;
        let user_id = self.gh.user_id(&viewer.login).await?;
        let actor = Actor { login: viewer.login.clone(), avatar_url: viewer.avatar_url.clone() };
        let outcomes = futures::stream::iter(ids.iter().cloned().map(|id| {
            let user_id = user_id.clone();
            let actor = actor.clone();
            let viewer = viewer.login.clone();
            async move {
                let outcome = async {
                    let summary = self.store.get_issue(&id, &viewer)?;
                    if summary.assignees.iter().any(|a| a.login.eq_ignore_ascii_case(&viewer)) {
                        return Ok(false);
                    }
                    self.gh.add_assignees(&id, std::slice::from_ref(&user_id)).await?;
                    self.store.add_assignee_local(&id, &actor)?;
                    Ok(true)
                }
                .await;
                (id, outcome)
            }
        }))
        .buffer_unordered(4)
        .collect::<Vec<(String, Result<bool>)>>()
        .await;
        let mut result = BulkResult::default();
        for (id, outcome) in outcomes {
            Self::absorb(&mut result, &id, outcome)?;
        }
        Ok(result)
    }

    pub async fn bulk_add_label(&self, ids: &[String], name: &str) -> Result<BulkResult> {
        let viewer = self.viewer_login()?;
        let mut by_repo: HashMap<String, Vec<String>> = HashMap::new();
        for id in ids {
            by_repo.entry(self.store.issue_repo_id(id)?).or_default().push(id.clone());
        }
        let mut result = BulkResult::default();
        for (repo_id, issue_ids) in by_repo {
            let labels = match self.gh.repo_labels(&repo_id).await {
                Ok(labels) => labels,
                Err(err @ (Error::Unauthorized | Error::RateLimited { .. })) => return Err(err),
                Err(err) => {
                    for id in &issue_ids {
                        result.failed.push(format!("{id}: {err}"));
                    }
                    continue;
                }
            };
            let Some(label) = labels.into_iter().find(|l| l.name.eq_ignore_ascii_case(name.trim())) else {
                result.skipped += issue_ids.len() as u32;
                continue;
            };
            for id in issue_ids {
                let outcome = async {
                    let summary = self.store.get_issue(&id, &viewer)?;
                    if summary.labels.iter().any(|l| l.name.eq_ignore_ascii_case(&label.name)) {
                        return Ok(false);
                    }
                    self.gh.add_labels(&id, std::slice::from_ref(&label.id)).await?;
                    self.store.add_label_local(&id, &label)?;
                    Ok(true)
                }
                .await;
                Self::absorb(&mut result, &id, outcome)?;
            }
        }
        Ok(result)
    }

    pub async fn bulk_close(&self, ids: &[String], reason: CloseReason) -> Result<BulkResult> {
        let viewer = self.viewer_login()?;
        let mut result = BulkResult::default();
        for id in ids {
            let outcome = async {
                let summary = self.store.get_issue(id, &viewer)?;
                if summary.state == "CLOSED" {
                    return Ok(false);
                }
                self.gh.close_issue(id, reason).await?;
                self.store.set_state_local(id, "CLOSED", Some(reason.as_graphql()))?;
                self.store.mark_read(std::slice::from_ref(id))?;
                Ok(true)
            }
            .await;
            Self::absorb(&mut result, id, outcome)?;
        }
        Ok(result)
    }

    pub async fn repo_labels(&self, repo_id: &str) -> Result<Vec<Label>> {
        self.gh.repo_labels(repo_id).await
    }

    pub async fn create_label(&self, repo_id: &str, input: &LabelInput) -> Result<Label> {
        let repo = self.store.get_repo(repo_id)?;
        self.gh.create_label(&repo.full_name, input).await
    }

    pub async fn update_label(&self, repo_id: &str, current_name: &str, input: &LabelInput) -> Result<Label> {
        let repo = self.store.get_repo(repo_id)?;
        self.gh.update_label(&repo.full_name, current_name, input).await
    }

    pub async fn delete_label(&self, repo_id: &str, name: &str) -> Result<()> {
        let repo = self.store.get_repo(repo_id)?;
        self.gh.delete_label(&repo.full_name, name).await
    }

    pub async fn assignable_users(&self, repo_id: &str, query: Option<&str>) -> Result<Vec<AssignableUser>> {
        self.gh.assignable_users(repo_id, query.filter(|q| !q.is_empty())).await
    }

    pub async fn mentionable_users(&self, repo_id: &str, query: Option<&str>) -> Result<Vec<AssignableUser>> {
        self.gh.mentionable_users(repo_id, query.filter(|q| !q.is_empty())).await
    }

    pub async fn render_markdown(&self, text: &str, repo_id: Option<&str>) -> Result<String> {
        let context = match repo_id {
            Some(id) => self.store.get_repo(id).ok().map(|r| r.full_name),
            None => None,
        };
        self.gh.render_markdown(text, context.as_deref()).await
    }
}
