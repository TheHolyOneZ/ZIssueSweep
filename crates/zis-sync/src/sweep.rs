use std::{collections::HashMap, sync::Arc, sync::atomic::Ordering};

use futures::StreamExt;

use zis_github::{GhError, Priority, involved_query};
use zis_model::{
    AccountId, ApiError, HistoryWindow, RepoId, SyncIssue, SyncPhase, SyncReport,
    remote::{RemoteItem, RemoteRepo},
};
use zis_store::{ApplyMode, Participation, PrStatusRow, ProbeResult, SyncRepo, involves};

use crate::engine::{Engine, EngineEvent, Runtime, err};

const PROBE_BATCH: usize = 50;
const DELTA_BATCH: usize = 10;
const OVERLAP_MS: i64 = 120_000;
const DISCOVERY_TTL_MS: i64 = 6 * 3_600_000;
const RECONCILE_EVERY_MS: i64 = 6 * 3_600_000;
const INVOLVED_OVERLAP_MS: i64 = 10 * 60_000;
const INVOLVED_PAGES: usize = 10;
const SUBSCRIBED_PER_SWEEP: usize = 20;

struct Ctx<'a> {
    engine: &'a Engine,
    account: AccountId,
    epoch: u64,
    rt: Arc<Runtime>,
    report: &'a mut SyncReport,
    full: bool,
}

enum Stop {
    Account(GhError),
    Cancelled,
}

fn stop(e: GhError) -> Stop {
    match e {
        GhError::Cancelled => Stop::Cancelled,
        other => Stop::Account(other),
    }
}

impl Engine {
    pub async fn sweep(self: &Arc<Self>, full: bool) -> Result<SyncReport, ApiError> {
        if full {
            self.pending_full.store(true, Ordering::SeqCst);
        }
        if self.running.swap(true, Ordering::SeqCst) {
            loop {
                self.done.notified().await;
                if !self.running.load(Ordering::SeqCst) {
                    break;
                }
            }
            return self.state().last.ok_or_else(|| ApiError::other("Sweep finished without a report"));
        }
        let result = async {
            let mut report;
            loop {
                let full = self.pending_full.swap(false, Ordering::SeqCst) || full;
                report = self.sweep_all(full).await;
                if !self.pending_full.load(Ordering::SeqCst) {
                    break;
                }
            }
            report
        }
        .await;
        self.running.store(false, Ordering::SeqCst);
        self.done.notify_waiters();
        result
    }

    async fn sweep_all(self: &Arc<Self>, full: bool) -> Result<SyncReport, ApiError> {
        let started = zis_store::now_ms();
        let mut report = SyncReport { started_at: started, full, ..Default::default() };
        self.update_state(|s| {
            s.running = true;
            s.full = full;
            s.phase = SyncPhase::Discover;
            s.done = 0;
            s.total = 0;
            s.current = None;
            s.started_at = Some(started);
            s.last_error = None;
        });
        let _ = self.store.wake_snoozes().await;
        let mut last_error = None;
        let accounts = self.store.accounts().await.map_err(err)?;
        for account in accounts.into_iter().filter(|a| a.enabled) {
            let Ok(rt) = self.runtime(account.id) else { continue };
            self.update_state(|s| s.account_id = Some(account.id));
            let epoch = self.store.epoch(account.id);
            let mut ctx =
                Ctx { engine: self, account: account.id, epoch, rt: rt.clone(), report: &mut report, full };
            match ctx.run().await {
                Ok(()) => {
                    let _ = self.store.set_account_status(account.id, "ok", None).await;
                }
                Err(Stop::Cancelled) => {}
                Err(Stop::Account(e)) => {
                    let api: ApiError = e.clone().into();
                    if e.is_auth() {
                        let _ = self
                            .store
                            .set_account_status(account.id, "unauthorized", Some(api.message.clone()))
                            .await;
                        self.emit(EngineEvent::AuthInvalid {
                            account_id: account.id,
                            login: account.login.clone(),
                            first: !account.signed_out,
                        });
                    } else if !e.is_rate() {
                        let _ = self
                            .store
                            .set_account_status(account.id, "error", Some(api.message.clone()))
                            .await;
                    }
                    report.errors.push(SyncIssue {
                        repo: None,
                        account_id: Some(account.id),
                        message: api.message.clone(),
                    });
                    last_error = Some(api.message);
                }
            }
            if let Some(rate) = rt.client.governor.budget() {
                let _ = self.store.set_account_rate(account.id, rate).await;
            }
        }
        report.finished_at = zis_store::now_ms();
        let _ = self.store.set_kv("last_report", serde_json::to_string(&report).unwrap_or_default()).await;
        let finished = report.clone();
        self.update_state(|s| {
            s.running = false;
            s.phase = SyncPhase::Idle;
            s.current = None;
            s.account_id = None;
            s.last = Some(finished);
            s.last_error = last_error;
        });
        self.emit(EngineEvent::Finished(report.clone()));
        let _ = self.store.prune_change_log().await;
        Ok(report)
    }

    pub(crate) fn progress(&self, phase: SyncPhase, done: i64, total: i64, current: Option<String>) {
        self.update_state(|s| {
            s.phase = phase;
            s.done = done;
            s.total = total;
            s.current = current;
        });
    }
}

impl Ctx<'_> {
    fn cancel(&self) -> &tokio_util::sync::CancellationToken {
        &self.rt.cancel
    }

    fn host(&self) -> String {
        self.rt.client.host.name.clone()
    }

    fn repo_issue(&mut self, repo: &SyncRepo, e: &GhError) {
        self.report.errors.push(SyncIssue {
            repo: Some(repo.full_name.clone()),
            account_id: Some(self.account),
            message: e.to_string(),
        });
    }

    async fn run(&mut self) -> Result<(), Stop> {
        self.rt.client.probe_caps(self.cancel()).await;
        self.discover().await?;
        let repos = self
            .engine
            .store
            .sync_repos(self.account)
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        let dirty = self.probe(&repos).await?;
        self.fetch(&repos, &dirty).await?;
        self.reconcile(&repos, &dirty).await?;
        self.involved().await?;
        let settings = self.engine.store.settings();
        if let Err(Stop::Cancelled) = self.signals().await {
            return Err(Stop::Cancelled);
        }
        if let Err(Stop::Cancelled) = self.subscriptions().await {
            return Err(Stop::Cancelled);
        }
        if settings.sync_pulls {
            let _ = self.hot_prs().await;
        }
        self.backfill(&repos, settings.closed_history).await?;
        self.prefetch().await?;
        Ok(())
    }

    async fn discover(&mut self) -> Result<(), Stop> {
        let key = format!("discovery:{}", self.account);
        let last: Option<i64> = {
            let key = key.clone();
            self.engine
                .store
                .read(move |c| Ok(zis_store::settings::kv_get(c, &key)?.and_then(|v| v.parse().ok())))
                .await
                .unwrap_or(None)
        };
        let repos = self.engine.store.sync_repos(self.account).await.unwrap_or_default();
        let due =
            self.full || repos.is_empty() || last.is_none_or(|l| zis_store::now_ms() - l > DISCOVERY_TTL_MS);
        if !due {
            return Ok(());
        }
        self.engine.progress(SyncPhase::Discover, 0, 0, Some("Finding your repositories".into()));
        let settings = self.engine.store.settings();
        let found =
            self.rt.client.discover(settings.include_contributed, self.cancel()).await.map_err(stop)?;
        self.engine
            .store
            .apply_discovery(
                self.account,
                self.epoch,
                self.host(),
                found,
                settings.include_forks,
                settings.include_archived,
            )
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        let now = zis_store::now_ms().to_string();
        let _ = self.engine.store.raw_write(move |c| zis_store::settings::kv_set(c, &key, &now)).await;
        Ok(())
    }

    async fn probe(&mut self, repos: &[SyncRepo]) -> Result<HashMap<RepoId, Dirty>, Stop> {
        let mut dirty: HashMap<RepoId, Dirty> = HashMap::new();
        let total = repos.len() as i64;
        let by_node: HashMap<&str, &SyncRepo> = repos.iter().map(|r| (r.node_id.as_str(), r)).collect();
        let mut done = 0;
        let rt = self.rt.clone();
        let node_chunks: Vec<Vec<String>> =
            repos.chunks(PROBE_BATCH).map(|c| c.iter().map(|r| r.node_id.clone()).collect()).collect();
        let mut batches = futures::stream::iter(node_chunks)
            .map(|nodes| {
                let rt = rt.clone();
                async move {
                    let n = nodes.len() as i64;
                    (n, rt.client.probe(&nodes, &rt.cancel).await)
                }
            })
            .buffered(2);
        self.engine.progress(SyncPhase::Probe, done, total, Some("Checking for changes".into()));
        while let Some((n, batch)) = batches.next().await {
            let batch = batch.map_err(stop)?;
            let mut records = Vec::new();
            for p in batch.found {
                let Some(repo) = by_node.get(p.repo_node.as_str()) else { continue };
                let d = Dirty {
                    import: repo.import_state != "done",
                    issues: repo.has_issues
                        && p.issue_top.is_some_and(|t| repo.issues_wm.is_none_or(|w| t > w)),
                    prs: p.pr_top.is_some_and(|t| repo.prs_wm.is_none_or(|w| t > w)),
                    reconcile: repo.import_state == "done"
                        && (p.open_issues != repo.local_open_issues
                            || p.open_prs != repo.local_open_prs
                            || repo
                                .last_reconcile_at
                                .is_none_or(|l| zis_store::now_ms() - l > RECONCILE_EVERY_MS)),
                    issue_top: p.issue_top,
                    pr_top: p.pr_top,
                    open_issues: p.open_issues,
                    open_prs: p.open_prs,
                };
                if d.any() || self.full {
                    dirty.insert(
                        repo.id,
                        Dirty {
                            issues: d.issues || self.full,
                            prs: d.prs || self.full,
                            reconcile: d.reconcile || self.full,
                            ..d
                        },
                    );
                }
                records.push((
                    repo.id,
                    ProbeResult {
                        issue_top: p.issue_top,
                        pr_top: p.pr_top,
                        open_issues: p.open_issues,
                        open_prs: p.open_prs,
                        pushed_at: p.pushed_at,
                        archived: p.archived,
                        permission: p.permission,
                        full_name: p.name_with_owner.filter(|n| !n.eq_ignore_ascii_case(&repo.full_name)),
                    },
                ));
                let _ = self.engine.store.record_repo_error(repo.id, None, None).await;
            }
            for (node, error) in batch.missing {
                let Some(repo) = by_node.get(node.as_str()) else { continue };
                let (status, message) = match &error {
                    Some(e) if e.is_saml() => (Some("sso_required"), e.message.clone()),
                    Some(e) if e.is_forbidden() => (Some("forbidden"), e.message.clone()),
                    Some(e) => (None, e.message.clone()),
                    None => (None, "GitHub didn't return this repository".into()),
                };
                let _ = self.engine.store.record_repo_error(repo.id, Some(message.clone()), status).await;
                self.report.errors.push(SyncIssue {
                    repo: Some(repo.full_name.clone()),
                    account_id: Some(self.account),
                    message,
                });
            }
            self.engine
                .store
                .record_probe(records)
                .await
                .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
            done += n;
            self.report.repos_checked += n;
            self.engine.progress(SyncPhase::Probe, done, total, Some("Checking for changes".into()));
        }
        Ok(dirty)
    }

    async fn apply(
        &mut self,
        repo: RepoId,
        items: Vec<RemoteItem>,
        mode: ApplyMode,
    ) -> Result<Option<i64>, Stop> {
        if items.is_empty() {
            return Ok(None);
        }
        match self.engine.store.apply_items(self.account, self.epoch, repo, items, mode).await {
            Ok(r) => {
                self.report.items_touched += r.touched.len() as i64;
                if !matches!(mode, ApplyMode::Import { .. } | ApplyMode::Quiet) {
                    self.report.new_items += r.new_items;
                    self.report.new_comments += r.new_comments;
                }
                Ok(r.max_updated)
            }
            Err(zis_store::StoreError::StaleEpoch) => Err(Stop::Cancelled),
            Err(e) => {
                tracing::warn!("apply failed for repo {repo}: {e}");
                Ok(None)
            }
        }
    }

    async fn fetch(&mut self, repos: &[SyncRepo], dirty: &HashMap<RepoId, Dirty>) -> Result<(), Stop> {
        let settings = self.engine.store.settings();
        let cutoff = zis_store::now_ms() - settings.import_window_days * 86_400_000;
        let targets: Vec<&SyncRepo> = repos.iter().filter(|r| dirty.contains_key(&r.id)).collect();
        let total = targets.len() as i64;
        let mut done = 0;

        let rt = self.rt.clone();
        let pulls = settings.sync_pulls;
        let imports: Vec<(SyncRepo, Dirty)> =
            targets.iter().filter(|r| dirty[&r.id].import).map(|r| ((*r).clone(), dirty[&r.id])).collect();
        if let Some((first, _)) = imports.first() {
            self.engine.progress(SyncPhase::Fetch, done, total, Some(first.full_name.clone()));
        }
        let mut downloads = futures::stream::iter(imports)
            .map(move |(repo, probe)| {
                let rt = rt.clone();
                async move {
                    let result = download(&rt, &repo, probe, cutoff, pulls).await;
                    (repo, probe, result)
                }
            })
            .buffered(2);
        while let Some((repo, probe, result)) = downloads.next().await {
            match result {
                Ok(pages) => {
                    self.import(&repo, &probe, cutoff, pages).await?;
                    self.report.repos_fetched += 1;
                }
                Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                    return Err(stop(e));
                }
                Err(e) => {
                    self.repo_issue(&repo, &e);
                    let _ = self.engine.store.record_repo_error(repo.id, Some(e.to_string()), None).await;
                }
            }
            done += 1;
            self.engine.progress(SyncPhase::Fetch, done, total, Some(repo.full_name.clone()));
        }

        let incremental: Vec<&SyncRepo> = targets.iter().copied().filter(|r| !dirty[&r.id].import).collect();
        let issue_repos: Vec<&SyncRepo> =
            incremental.iter().copied().filter(|r| dirty[&r.id].issues).collect();
        for chunk in issue_repos.chunks(DELTA_BATCH) {
            self.engine.progress(SyncPhase::Fetch, done, total, chunk.first().map(|r| r.full_name.clone()));
            let since = chunk.iter().filter_map(|r| r.issues_wm).min().map(|w| w - OVERLAP_MS);
            let nodes: Vec<String> = chunk.iter().map(|r| r.node_id.clone()).collect();
            let pages = match self.rt.client.issue_delta(&nodes, since, 25, self.cancel()).await {
                Ok(p) => p,
                Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                    return Err(stop(e));
                }
                Err(e) => {
                    for r in chunk {
                        self.repo_issue(r, &e);
                    }
                    continue;
                }
            };
            for page in pages {
                let Some(repo) = chunk.iter().find(|r| r.node_id == page.repo_node) else { continue };
                let mut max = self.apply(repo.id, page.page.items, ApplyMode::Incremental).await?;
                let mut next = page.page.next;
                let mut complete = true;
                let mut guard = 0;
                while let Some(after) = next.take() {
                    guard += 1;
                    if guard > 40 {
                        complete = false;
                        break;
                    }
                    match self
                        .rt
                        .client
                        .issues_page(
                            &repo.node_id,
                            since,
                            None,
                            Some(after),
                            50,
                            false,
                            Priority::Sync,
                            self.cancel(),
                        )
                        .await
                    {
                        Ok(p) => {
                            let m = self.apply(repo.id, p.items, ApplyMode::Incremental).await?;
                            max = max.max(m);
                            next = p.next;
                        }
                        Err(e) if e.is_auth() || e.is_rate() => return Err(stop(e)),
                        Err(e) => {
                            self.repo_issue(repo, &e);
                            complete = false;
                        }
                    }
                }
                if complete {
                    let wm = max.into_iter().chain(dirty[&repo.id].issue_top).max();
                    let _ = self.engine.store.set_watermarks(repo.id, wm, None, None).await;
                    self.report.repos_fetched += 1;
                }
            }
            done += chunk.len() as i64;
        }

        if settings.sync_pulls {
            let pr_repos: Vec<&SyncRepo> = incremental.iter().copied().filter(|r| dirty[&r.id].prs).collect();
            for chunk in pr_repos.chunks(DELTA_BATCH) {
                self.engine.progress(
                    SyncPhase::Fetch,
                    done,
                    total,
                    chunk.first().map(|r| r.full_name.clone()),
                );
                let nodes: Vec<String> = chunk.iter().map(|r| r.node_id.clone()).collect();
                let pages = match self.rt.client.pr_delta(&nodes, 25, self.cancel()).await {
                    Ok(p) => p,
                    Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                        return Err(stop(e));
                    }
                    Err(e) => {
                        for r in chunk {
                            self.repo_issue(r, &e);
                        }
                        continue;
                    }
                };
                for page in pages {
                    let Some(repo) = chunk.iter().find(|r| r.node_id == page.repo_node) else { continue };
                    let wm = repo.prs_wm.map(|w| w - OVERLAP_MS);
                    let mut items = page.page.items;
                    let mut next = page.page.next;
                    let mut guard = 0;
                    let mut max = None;
                    loop {
                        let reached_old = wm.is_some_and(|w| items.iter().any(|i| i.updated_at < w));
                        let fresh: Vec<RemoteItem> =
                            items.into_iter().filter(|i| wm.is_none_or(|w| i.updated_at >= w)).collect();
                        let m = self.apply(repo.id, fresh, ApplyMode::Incremental).await?;
                        max = max.max(m);
                        if reached_old || wm.is_none() {
                            break;
                        }
                        guard += 1;
                        let Some(after) = next.take() else { break };
                        if guard > 20 {
                            break;
                        }
                        match self
                            .rt
                            .client
                            .pulls_page(
                                &repo.node_id,
                                None,
                                Some(after),
                                50,
                                false,
                                Priority::Sync,
                                self.cancel(),
                            )
                            .await
                        {
                            Ok(p) => {
                                items = p.items;
                                next = p.next;
                            }
                            Err(e) if e.is_auth() || e.is_rate() => return Err(stop(e)),
                            Err(e) => {
                                self.repo_issue(repo, &e);
                                break;
                            }
                        }
                    }
                    let new_wm = max.into_iter().chain(dirty[&repo.id].pr_top).max();
                    let _ = self.engine.store.set_watermarks(repo.id, None, new_wm, None).await;
                }
                done += chunk.len() as i64;
            }
        }
        Ok(())
    }

    async fn import(
        &mut self,
        repo: &SyncRepo,
        probe: &Dirty,
        cutoff: i64,
        pages: Download,
    ) -> Result<(), Stop> {
        let mode = ApplyMode::Import { cutoff };
        let mut max_issue = None;
        let mut max_pr = None;
        for items in pages.issues {
            let m = self.apply(repo.id, items, mode).await?;
            max_issue = max_issue.max(m);
        }
        for items in pages.prs {
            let m = self.apply(repo.id, items, mode).await?;
            max_pr = max_pr.max(m);
        }
        let now = zis_store::now_ms();
        self.engine
            .store
            .set_watermarks(
                repo.id,
                Some(max_issue.max(probe.issue_top).unwrap_or(now)),
                Some(max_pr.max(probe.pr_top).unwrap_or(now)),
                Some("done"),
            )
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        let _ = self.engine.store.set_reconciled(repo.id).await;
        Ok(())
    }

    async fn reconcile(&mut self, repos: &[SyncRepo], dirty: &HashMap<RepoId, Dirty>) -> Result<(), Stop> {
        let targets: Vec<&SyncRepo> = repos
            .iter()
            .filter(|r| dirty.get(&r.id).is_some_and(|d| d.reconcile && !d.import))
            .take(if self.full { usize::MAX } else { 25 })
            .collect();
        let total = targets.len() as i64;
        let pulls = self.engine.store.settings().sync_pulls;
        for (i, repo) in targets.into_iter().enumerate() {
            self.engine.progress(SyncPhase::Reconcile, i as i64, total, Some(repo.full_name.clone()));
            let remote =
                match self.rt.client.open_ids(&repo.node_id, repo.has_issues, pulls, self.cancel()).await {
                    Ok(ids) => ids,
                    Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                        return Err(stop(e));
                    }
                    Err(e) => {
                        self.repo_issue(repo, &e);
                        continue;
                    }
                };
            let remote: std::collections::HashSet<String> = remote.into_iter().collect();
            let local = self.engine.store.local_open_nodes(repo.id).await.unwrap_or_default();
            let missing: Vec<String> =
                local.iter().filter(|(_, n)| !remote.contains(n)).map(|(_, n)| n.clone()).collect();
            for chunk in missing.chunks(100) {
                let (found, gone) = self
                    .rt
                    .client
                    .nodes_refresh(chunk, Priority::Reconcile, self.cancel())
                    .await
                    .map_err(stop)?;
                let mut by_repo: HashMap<RepoId, Vec<RemoteItem>> = HashMap::new();
                for (repo_node, _, item) in found {
                    let target = self.engine.store.repo_for_node(self.host(), repo_node).await.ok().flatten();
                    match target {
                        Some(r) => by_repo.entry(r).or_default().push(item),
                        None => {
                            if let Ok(Some(id)) = self.engine.find_node(&self.host(), &item.node_id).await {
                                let _ = self.engine.store.mark_deleted(vec![id]).await;
                            }
                        }
                    }
                }
                for (r, items) in by_repo {
                    self.apply(r, items, ApplyMode::Incremental).await?;
                }
                let mut dead = Vec::new();
                for g in gone {
                    if let Ok(Some(id)) = self.engine.find_node(&self.host(), &g).await {
                        dead.push(id);
                    }
                }
                let _ = self.engine.store.mark_deleted(dead).await;
            }
            let _ = self.engine.store.set_reconciled(repo.id).await;
        }
        Ok(())
    }

    async fn involved(&mut self) -> Result<(), Stop> {
        let settings = self.engine.store.settings();
        let has_mine = self.engine.store.has_only_mine(self.account).await.unwrap_or(false);
        if !settings.track_participating && !has_mine {
            return Ok(());
        }
        let key = format!("involved:{}", self.account);
        let last: Option<i64> = {
            let key = key.clone();
            self.engine
                .store
                .read(move |c| Ok(zis_store::settings::kv_get(c, &key)?.and_then(|v| v.parse().ok())))
                .await
                .unwrap_or(None)
        };
        let started = zis_store::now_ms();
        let login = self.rt.login.clone();
        let issues_only = !settings.sync_pulls;
        let cutoff = started - settings.import_window_days * 86_400_000;
        let (queries, mode) = match last.filter(|_| !self.full) {
            Some(wm) => (
                vec![involved_query(&login, Some(wm - INVOLVED_OVERLAP_MS), false, issues_only)],
                ApplyMode::Incremental,
            ),
            None => (
                vec![
                    involved_query(&login, None, true, issues_only),
                    involved_query(&login, Some(cutoff), false, issues_only),
                ],
                if last.is_some() { ApplyMode::Incremental } else { ApplyMode::Import { cutoff } },
            ),
        };
        self.engine.progress(SyncPhase::Fetch, 0, 0, Some("Your threads".into()));
        let mut complete = true;
        for q in queries {
            let mut after = None;
            for _ in 0..INVOLVED_PAGES {
                let page = match self.rt.client.search_involved(&q, after.take(), self.cancel()).await {
                    Ok(p) => p,
                    Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                        return Err(stop(e));
                    }
                    Err(e) => {
                        self.report.errors.push(SyncIssue {
                            repo: None,
                            account_id: Some(self.account),
                            message: e.to_string(),
                        });
                        complete = false;
                        break;
                    }
                };
                self.apply_involved(page.hits, mode, settings.track_participating).await?;
                match page.next {
                    Some(n) => after = Some(n),
                    None => break,
                }
            }
        }
        self.followed().await?;
        if complete {
            let value = started.to_string();
            let _ = self.engine.store.raw_write(move |c| zis_store::settings::kv_set(c, &key, &value)).await;
        }
        Ok(())
    }

    async fn apply_involved(
        &mut self,
        hits: Vec<(RemoteRepo, RemoteItem)>,
        mode: ApplyMode,
        allow_new: bool,
    ) -> Result<(), Stop> {
        if hits.is_empty() {
            return Ok(());
        }
        let repos: Vec<RemoteRepo> = hits.iter().map(|(r, _)| r.clone()).collect();
        let tracked = self
            .engine
            .store
            .participant_repos(self.account, self.host(), repos, allow_new)
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        let mut by_repo: HashMap<RepoId, Vec<RemoteItem>> = HashMap::new();
        for (repo, item) in hits {
            if let Some(Participation::Tracked(id)) = tracked.get(&repo.node_id) {
                by_repo.entry(*id).or_default().push(item);
            }
        }
        for (repo, items) in by_repo {
            match self.engine.store.apply_items(self.account, self.epoch, repo, items, mode).await {
                Ok(r) => {
                    self.report.items_touched += r.touched.len() as i64;
                    if mode == ApplyMode::Incremental {
                        self.report.new_items += r.new_items;
                        self.report.new_comments += r.new_comments;
                    }
                    let _ = self.engine.store.set_involves_bits(r.touched, involves::PARTICIPATING).await;
                }
                Err(zis_store::StoreError::StaleEpoch) => return Err(Stop::Cancelled),
                Err(e) => tracing::warn!("apply failed for repo {repo}: {e}"),
            }
        }
        Ok(())
    }

    async fn followed(&mut self) -> Result<(), Stop> {
        let nodes = self.engine.store.followed_nodes(self.account, 100).await.unwrap_or_default();
        if nodes.is_empty() {
            return Ok(());
        }
        let (found, gone) =
            self.rt.client.nodes_refresh(&nodes, Priority::Sync, self.cancel()).await.map_err(stop)?;
        let mut by_repo: HashMap<RepoId, Vec<RemoteItem>> = HashMap::new();
        for (repo_node, _, item) in found {
            if let Ok(Some(r)) = self.engine.store.repo_for_node(self.host(), repo_node).await {
                by_repo.entry(r).or_default().push(item);
            }
        }
        for (r, items) in by_repo {
            self.apply(r, items, ApplyMode::Incremental).await?;
        }
        let mut dead = Vec::new();
        for g in gone {
            if let Ok(Some(id)) = self.engine.find_node(&self.host(), &g).await {
                dead.push(id);
            }
        }
        let _ = self.engine.store.mark_deleted(dead).await;
        Ok(())
    }

    async fn subscriptions(&mut self) -> Result<(), Stop> {
        let settings = self.engine.store.settings();
        if !settings.track_participating {
            return Ok(());
        }
        let account = self
            .engine
            .store
            .account(self.account)
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        if !account.notifications_ok {
            return Ok(());
        }
        let since_key = format!("subs_since:{}", self.account);
        let modified_key = format!("subs_modified:{}", self.account);
        let (since, modified) = {
            let (a, b) = (since_key.clone(), modified_key.clone());
            self.engine
                .store
                .read(move |c| {
                    Ok((
                        zis_store::settings::kv_get(c, &a)?.and_then(|v| v.parse::<i64>().ok()),
                        zis_store::settings::kv_get(c, &b)?,
                    ))
                })
                .await
                .unwrap_or((None, None))
        };
        let started = zis_store::now_ms();
        let since = since
            .map(|s| s - INVOLVED_OVERLAP_MS)
            .unwrap_or(started - settings.import_window_days * 86_400_000);
        let resp = match self.rt.client.thread_notifications(since, modified.as_deref(), self.cancel()).await
        {
            Ok(r) => r,
            Err(GhError::Cancelled) => return Err(Stop::Cancelled),
            Err(_) => return Ok(()),
        };
        let mut complete = true;
        if !resp.not_modified {
            let mut added = 0;
            for n in resp.items.into_iter().filter(|n| n.reason == "manual" && n.kind.is_some()) {
                let Some(number) = n.number else { continue };
                if added >= SUBSCRIBED_PER_SWEEP {
                    complete = false;
                    break;
                }
                if let Ok(Some(_)) =
                    self.engine.store.find_item(self.host(), n.repo_full.clone(), number).await
                {
                    continue;
                }
                let (repo, item) =
                    match self.rt.client.item_by_number(&n.repo_full, number, self.cancel()).await {
                        Ok(hit) => hit,
                        Err(e) if e.is_auth() || e.is_rate() || matches!(e, GhError::Cancelled) => {
                            return Err(stop(e));
                        }
                        Err(_) => continue,
                    };
                if self.engine.store.was_unfollowed(self.host(), item.node_id.clone()).await.unwrap_or(false)
                {
                    continue;
                }
                let repo_node = repo.node_id.clone();
                let tracked = self
                    .engine
                    .store
                    .participant_repos(self.account, self.host(), vec![repo], true)
                    .await
                    .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
                let repo_id = match tracked.get(&repo_node) {
                    Some(Participation::Tracked(id)) => *id,
                    _ => match self.engine.store.repo_for_node(self.host(), repo_node).await {
                        Ok(Some(id)) if self.engine.store.repo(id).await.is_ok_and(|r| !r.excluded) => id,
                        _ => continue,
                    },
                };
                match self
                    .engine
                    .store
                    .apply_items(self.account, self.epoch, repo_id, vec![item], ApplyMode::Incremental)
                    .await
                {
                    Ok(r) => {
                        self.report.items_touched += r.touched.len() as i64;
                        self.report.new_items += r.new_items;
                        let _ = self.engine.store.set_involves_bits(r.touched, involves::FOLLOWING).await;
                        added += 1;
                    }
                    Err(zis_store::StoreError::StaleEpoch) => return Err(Stop::Cancelled),
                    Err(e) => tracing::warn!("apply failed for a subscribed thread: {e}"),
                }
            }
        }
        if complete {
            let value = started.to_string();
            let last = resp.last_modified.clone();
            let _ = self
                .engine
                .store
                .raw_write(move |c| {
                    zis_store::settings::kv_set(c, &since_key, &value)?;
                    if let Some(lm) = last {
                        zis_store::settings::kv_set(c, &modified_key, &lm)?;
                    }
                    Ok(())
                })
                .await;
        }
        Ok(())
    }

    async fn signals(&mut self) -> Result<(), Stop> {
        let account = self
            .engine
            .store
            .account(self.account)
            .await
            .map_err(|e| Stop::Account(GhError::Decode(e.to_string())))?;
        let (last_modified, _) = self.engine.store.notif_state(self.account).await.unwrap_or((None, None));
        let resp = match self.rt.client.notifications(last_modified.as_deref(), self.cancel()).await {
            Ok(r) => {
                if !account.notifications_ok {
                    let _ = self.engine.store.set_account_capabilities(self.account, true).await;
                }
                r
            }
            Err(GhError::Forbidden { .. }) | Err(GhError::NotFound(_)) => {
                if account.notifications_ok {
                    let _ = self.engine.store.set_account_capabilities(self.account, false).await;
                }
                return Ok(());
            }
            Err(GhError::Cancelled) => return Err(Stop::Cancelled),
            Err(_) => return Ok(()),
        };
        let _ = self
            .engine
            .store
            .set_notif_state(self.account, resp.last_modified.clone(), resp.poll_interval)
            .await;
        if resp.not_modified {
            return Ok(());
        }
        let mut refresh = Vec::new();
        for n in resp.items {
            let bits = match n.reason.as_str() {
                "mention" => involves::MENTIONED,
                "team_mention" => involves::TEAM_MENTIONED,
                "review_requested" => involves::REVIEW_REQUESTED | involves::TEAM_REVIEW_REQUESTED,
                "assign" => involves::ASSIGNED,
                _ => 0,
            };
            let Some(number) = n.number else { continue };
            if let Ok(Some(id)) = self.engine.store.find_item(self.host(), n.repo_full.clone(), number).await
            {
                if bits & (involves::TEAM_MENTIONED | involves::TEAM_REVIEW_REQUESTED) != 0 {
                    let _ = self
                        .engine
                        .store
                        .set_involves_bits(
                            vec![id],
                            bits & (involves::TEAM_MENTIONED | involves::TEAM_REVIEW_REQUESTED),
                        )
                        .await;
                }
                refresh.push(id);
            }
        }
        if !refresh.is_empty() {
            let _ = self.engine.refresh_items(refresh).await;
        }
        Ok(())
    }

    async fn hot_prs(&mut self) -> Result<(), Stop> {
        let hot = self.engine.store.hot_prs(self.account, 100).await.unwrap_or_default();
        if hot.is_empty() {
            return Ok(());
        }
        let nodes: Vec<String> = hot.iter().map(|(_, n, _)| n.clone()).collect();
        let statuses = self.rt.client.pr_hot(&nodes, self.cancel()).await.map_err(stop)?;
        let rows = statuses
            .into_iter()
            .map(|s| PrStatusRow {
                host: self.host(),
                node_id: s.node_id,
                updated_at: s.updated_at,
                state: s.state,
                draft: s.draft,
                head_oid: s.head_oid,
                mergeable: s.mergeable,
                merge_state: s.merge_state,
                review_decision: s.review_decision,
                checks: s.checks,
            })
            .collect();
        let stale =
            self.engine.store.apply_pr_status(self.account, self.epoch, rows).await.unwrap_or_default();
        if !stale.is_empty() {
            let _ = self.engine.refresh_items(stale).await;
        }
        Ok(())
    }

    async fn backfill(&mut self, repos: &[SyncRepo], window: HistoryWindow) -> Result<(), Stop> {
        if window == HistoryWindow::Off {
            return Ok(());
        }
        let tag = window.as_str().to_string();
        let since = window.days().map(|d| zis_store::now_ms() - d * 86_400_000);
        let mut budget = if self.full { 200 } else { 8 };
        let pulls = self.engine.store.settings().sync_pulls;
        let pending: Vec<&SyncRepo> = repos
            .iter()
            .filter(|r| {
                r.import_state == "done"
                    && (r.backfill_window.as_deref() != Some(&tag) || r.backfill_done_at.is_none())
            })
            .collect();
        let total = pending.len() as i64;
        for (i, repo) in pending.into_iter().enumerate() {
            if budget == 0 {
                break;
            }
            self.engine.progress(SyncPhase::History, i as i64, total, Some(repo.full_name.clone()));
            let fresh = repo.backfill_window.as_deref() != Some(&tag);
            if fresh {
                let _ = self.engine.store.set_backfill(repo.id, Some(tag.clone()), None, None, false).await;
            }
            let mut issue_cursor = if fresh { None } else { repo.backfill_issue_cursor.clone() };
            let mut pr_cursor = if fresh { None } else { repo.backfill_pr_cursor.clone() };
            let mut issues_done =
                !repo.has_issues || (!fresh && repo.backfill_issue_cursor.as_deref() == Some("done"));
            let mut prs_done = !pulls || (!fresh && repo.backfill_pr_cursor.as_deref() == Some("done"));
            while budget > 0 && !(issues_done && prs_done) {
                budget -= 1;
                let result = if !issues_done {
                    self.rt
                        .client
                        .issues_page(
                            &repo.node_id,
                            since,
                            Some(&["CLOSED"]),
                            issue_cursor.clone().filter(|c| c != "done"),
                            100,
                            true,
                            Priority::Backfill,
                            self.cancel(),
                        )
                        .await
                } else {
                    self.rt
                        .client
                        .pulls_page(
                            &repo.node_id,
                            Some(&["CLOSED", "MERGED"]),
                            pr_cursor.clone().filter(|c| c != "done"),
                            100,
                            true,
                            Priority::Backfill,
                            self.cancel(),
                        )
                        .await
                };
                let page = match result {
                    Ok(p) => p,
                    Err(GhError::Deferred { .. }) => return Ok(()),
                    Err(e) if e.is_auth() || matches!(e, GhError::Cancelled) => return Err(stop(e)),
                    Err(_) => break,
                };
                let old =
                    since.is_some_and(|s| page.items.iter().any(|i| i.closed_at.unwrap_or(i.updated_at) < s));
                let count = page.items.len() as i64;
                self.apply(repo.id, page.items, ApplyMode::Quiet).await?;
                self.report.history_loaded += count;
                let next = page.next.filter(|_| !old).unwrap_or_else(|| "done".into());
                if !issues_done {
                    issues_done = next == "done";
                    issue_cursor = Some(next.clone());
                    let _ =
                        self.engine.store.set_backfill(repo.id, None, Some(Some(next)), None, false).await;
                } else {
                    prs_done = next == "done";
                    pr_cursor = Some(next.clone());
                    let _ =
                        self.engine.store.set_backfill(repo.id, None, None, Some(Some(next)), false).await;
                }
            }
            if issues_done && prs_done {
                let _ = self.engine.store.set_backfill(repo.id, None, None, None, true).await;
            }
        }
        Ok(())
    }

    async fn prefetch(&mut self) -> Result<(), Stop> {
        let ids = self.engine.store.prefetch_candidates(self.account, 30).await.unwrap_or_default();
        let total = ids.len() as i64;
        let engine = self.engine;
        let rt = self.rt.clone();
        let mut details = futures::stream::iter(ids)
            .map(|id| {
                let rt = rt.clone();
                async move {
                    let node = engine.item_node(id).await.ok()?;
                    Some((
                        node.repo_id,
                        rt.client.item_detail(&node.node_id, Priority::Hydrate, &rt.cancel).await,
                    ))
                }
            })
            .buffer_unordered(2);
        let mut done = 0;
        self.engine.progress(SyncPhase::Prefetch, done, total, None);
        while let Some(result) = details.next().await {
            done += 1;
            self.engine.progress(SyncPhase::Prefetch, done, total, None);
            let Some((repo_id, result)) = result else { continue };
            match result {
                Ok((_, detail)) => {
                    if let Err(zis_store::StoreError::StaleEpoch) =
                        self.engine.store.save_detail(self.account, self.epoch, repo_id, detail).await
                    {
                        return Err(Stop::Cancelled);
                    }
                }
                Err(GhError::Deferred { .. }) | Err(GhError::RateLimited { .. }) => break,
                Err(GhError::Cancelled) => return Err(Stop::Cancelled),
                Err(e) if e.is_auth() => return Err(Stop::Account(e)),
                Err(_) => continue,
            }
        }
        Ok(())
    }
}

#[derive(Default)]
struct Download {
    issues: Vec<Vec<RemoteItem>>,
    prs: Vec<Vec<RemoteItem>>,
}

async fn download(
    rt: &Runtime,
    repo: &SyncRepo,
    probe: Dirty,
    cutoff: i64,
    pulls: bool,
) -> Result<Download, GhError> {
    let mut out = Download::default();
    let recent_issues = probe.issue_top.is_some_and(|t| t >= cutoff);
    let recent_prs = probe.pr_top.is_some_and(|t| t >= cutoff);
    if repo.has_issues {
        let passes = [
            (Some(&["OPEN"][..]), None, probe.open_issues > 0),
            (Some(&["CLOSED"][..]), Some(cutoff), recent_issues),
        ];
        for (states, since, wanted) in passes {
            if !wanted {
                continue;
            }
            let mut after = None;
            for _ in 0..40 {
                let page = rt
                    .client
                    .issues_page(&repo.node_id, since, states, after, 50, false, Priority::Sync, &rt.cancel)
                    .await?;
                out.issues.push(page.items);
                match page.next {
                    Some(n) => after = Some(n),
                    None => break,
                }
            }
        }
    }
    if pulls && probe.open_prs > 0 {
        let mut after = None;
        for _ in 0..20 {
            let page = rt
                .client
                .pulls_page(&repo.node_id, Some(&["OPEN"]), after, 50, false, Priority::Sync, &rt.cancel)
                .await?;
            out.prs.push(page.items);
            match page.next {
                Some(n) => after = Some(n),
                None => break,
            }
        }
    }
    if pulls && recent_prs {
        let mut after = None;
        for _ in 0..10 {
            let page = rt
                .client
                .pulls_page(
                    &repo.node_id,
                    Some(&["CLOSED", "MERGED"]),
                    after,
                    50,
                    false,
                    Priority::Sync,
                    &rt.cancel,
                )
                .await?;
            let old = page.items.iter().any(|i| i.updated_at < cutoff);
            out.prs.push(page.items.into_iter().filter(|i| i.updated_at >= cutoff).collect());
            match page.next {
                Some(n) if !old => after = Some(n),
                _ => break,
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Copy, Default)]
struct Dirty {
    import: bool,
    issues: bool,
    prs: bool,
    reconcile: bool,
    issue_top: Option<i64>,
    pr_top: Option<i64>,
    open_issues: i64,
    open_prs: i64,
}

impl Dirty {
    fn any(&self) -> bool {
        self.import || self.issues || self.prs || self.reconcile
    }
}
