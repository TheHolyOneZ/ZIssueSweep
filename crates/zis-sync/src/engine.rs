use std::{
    collections::HashMap,
    sync::{Arc, Mutex, RwLock, atomic::AtomicBool},
};

use secrecy::SecretString;
use tokio::sync::{Notify, broadcast};
use tokio_util::sync::CancellationToken;
use zis_github::{GhError, GithubClient, Host, Priority};
use zis_model::{
    AccountBudget, AccountId, Action, ActionReceipt, ApiError, ApiResult, ErrorKind, FileDiff, IssueTypeRef,
    ItemDetail, ItemId, ItemKind, ItemSummary, Label, LabelInput, Milestone, MilestoneInput, NewIssueInput,
    OpStatus, RepoId, SyncPhase, SyncReport, SyncState, UndoOutcome, UserRef,
};
use zis_store::{ApplyMode, Store, Submit, compensate};

#[derive(Debug, Clone)]
pub enum EngineEvent {
    Sync(SyncState),
    Finished(SyncReport),
    Op(OpStatus),
    RulesFired { rule_id: String, rule_name: String, item_ids: Vec<ItemId> },
    RulePaused { rule_id: String, rule_name: String, reason: String },
    Notify { title: String, body: String, item_id: Option<ItemId>, section: Option<String> },
    AuthInvalid { account_id: AccountId, login: String },
}

pub(crate) struct Runtime {
    pub client: GithubClient,
    pub login: String,
    pub cancel: CancellationToken,
}

pub struct Engine {
    pub store: Store,
    pub(crate) http: reqwest::Client,
    pub(crate) runtimes: RwLock<HashMap<AccountId, Arc<Runtime>>>,
    pub(crate) events: broadcast::Sender<EngineEvent>,
    pub(crate) state: Mutex<SyncState>,
    pub(crate) running: AtomicBool,
    pub(crate) pending_full: AtomicBool,
    pub(crate) done: Notify,
    pub(crate) kick: Notify,
    pub(crate) reschedule: Notify,
    pub(crate) outbox_wake: Notify,
    pub(crate) shutdown: CancellationToken,
}

pub fn err<E: Into<ApiError>>(e: E) -> ApiError {
    e.into()
}

impl Engine {
    pub fn new(store: Store, http: reqwest::Client) -> Arc<Engine> {
        let (events, _) = broadcast::channel(512);
        Arc::new(Engine {
            store,
            http,
            runtimes: RwLock::new(HashMap::new()),
            events,
            state: Mutex::new(SyncState {
                running: false,
                full: false,
                phase: SyncPhase::Idle,
                account_id: None,
                done: 0,
                total: 0,
                current: None,
                started_at: None,
                next_at: None,
                last: None,
                last_error: None,
                budgets: Vec::new(),
            }),
            running: AtomicBool::new(false),
            pending_full: AtomicBool::new(false),
            done: Notify::new(),
            kick: Notify::new(),
            reschedule: Notify::new(),
            outbox_wake: Notify::new(),
            shutdown: CancellationToken::new(),
        })
    }

    pub fn start(self: &Arc<Self>) {
        let e = self.clone();
        tokio::spawn(async move { e.run_scheduler().await });
        let e = self.clone();
        tokio::spawn(async move { e.run_outbox().await });
        let e = self.clone();
        tokio::spawn(async move { e.run_automation().await });
    }

    pub fn shutdown(&self) {
        self.shutdown.cancel();
    }

    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.events.subscribe()
    }

    pub(crate) fn emit(&self, e: EngineEvent) {
        let _ = self.events.send(e);
    }

    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn attach(&self, account: AccountId, host: &str, login: &str, token: SecretString) -> GithubClient {
        self.attach_host(account, Host::new(host), login, token)
    }

    pub fn attach_host(
        &self,
        account: AccountId,
        host: Host,
        login: &str,
        token: SecretString,
    ) -> GithubClient {
        let client = GithubClient::new(self.http.clone(), host, token);
        let rt = Arc::new(Runtime {
            client: client.clone(),
            login: login.to_string(),
            cancel: self.shutdown.child_token(),
        });
        if let Ok(mut map) = self.runtimes.write()
            && let Some(old) = map.insert(account, rt)
        {
            old.cancel.cancel();
        }
        client
    }

    pub fn detach(&self, account: AccountId) {
        if let Ok(mut map) = self.runtimes.write()
            && let Some(old) = map.remove(&account)
        {
            old.cancel.cancel();
        }
        self.store.bump_epoch(account);
    }

    pub fn has_accounts(&self) -> bool {
        self.runtimes.read().map(|m| !m.is_empty()).unwrap_or(false)
    }

    pub(crate) fn runtime(&self, account: AccountId) -> ApiResult<Arc<Runtime>> {
        self.runtimes
            .read()
            .ok()
            .and_then(|m| m.get(&account).cloned())
            .ok_or_else(|| ApiError::new(ErrorKind::NoAccount, "That account is signed out"))
    }

    pub fn client(&self, account: AccountId) -> ApiResult<GithubClient> {
        self.runtime(account).map(|rt| rt.client.clone())
    }

    pub(crate) fn runtimes(&self) -> Vec<(AccountId, Arc<Runtime>)> {
        self.runtimes.read().map(|m| m.iter().map(|(k, v)| (*k, v.clone())).collect()).unwrap_or_default()
    }

    pub(crate) async fn runtime_for_repo(
        &self,
        repo: RepoId,
        prefer: Option<AccountId>,
    ) -> ApiResult<(AccountId, Arc<Runtime>)> {
        if let Some(a) = prefer
            && let Ok(rt) = self.runtime(a)
        {
            return Ok((a, rt));
        }
        let target = self.store.repo_target(repo).await.map_err(err)?;
        if let Some(a) = target.sync_account_id
            && let Ok(rt) = self.runtime(a)
        {
            return Ok((a, rt));
        }
        let repo_info = self.store.repo(repo).await.map_err(err)?;
        for access in repo_info.access {
            if let Ok(rt) = self.runtime(access.account_id) {
                return Ok((access.account_id, rt));
            }
        }
        self.runtimes().into_iter().find(|(_, rt)| rt.client.host.name == target.host).ok_or_else(|| {
            ApiError::new(ErrorKind::NoAccount, "No signed-in account can reach this repository")
        })
    }

    pub(crate) async fn runtime_for_item(
        &self,
        item: ItemId,
    ) -> ApiResult<(AccountId, Arc<Runtime>, ItemNode)> {
        let node = self.item_node(item).await?;
        let (a, rt) = self.runtime_for_repo(node.repo_id, None).await?;
        Ok((a, rt, node))
    }

    pub(crate) async fn item_node(&self, item: ItemId) -> ApiResult<ItemNode> {
        let rows = self.store.item_nodes(vec![item]).await.map_err(err)?;
        let (id, host, node_id, repo_id, kind, number) = rows
            .into_iter()
            .next()
            .ok_or_else(|| ApiError::not_found("That item is no longer in the cache"))?;
        let target = self.store.repo_target(repo_id).await.map_err(err)?;
        Ok(ItemNode { id, host, node_id, repo_id, kind, number, repo_full: target.full_name() })
    }

    pub fn state(&self) -> SyncState {
        let mut s = self.state.lock().map(|s| s.clone()).unwrap_or_else(|p| p.into_inner().clone());
        s.budgets = self
            .runtimes()
            .into_iter()
            .filter_map(|(id, rt)| {
                rt.client.governor.budget().map(|rate| AccountBudget { account_id: id, rate })
            })
            .collect();
        s
    }

    pub(crate) fn update_state(&self, f: impl FnOnce(&mut SyncState)) {
        let snapshot = {
            let mut s = self.state.lock().unwrap_or_else(|p| p.into_inner());
            f(&mut s);
            s.clone()
        };
        self.emit(EngineEvent::Sync(snapshot));
    }

    pub fn kick(&self) {
        self.kick.notify_one();
    }

    pub fn reschedule(&self) {
        self.reschedule.notify_one();
    }

    pub async fn hydrate(&self, item: ItemId) -> ApiResult<ItemDetail> {
        let (account, rt, node) = self.runtime_for_item(item).await?;
        let epoch = self.store.epoch(account);
        let (repo_node, detail) =
            rt.client.item_detail(&node.node_id, Priority::Interactive, &rt.cancel).await.map_err(err)?;
        let repo_id = match repo_node {
            Some(rn) => {
                self.store.repo_for_node(node.host.clone(), rn).await.map_err(err)?.unwrap_or(node.repo_id)
            }
            None => node.repo_id,
        };
        let id = self.store.save_detail(account, epoch, repo_id, detail).await.map_err(err)?;
        self.store.detail(id).await.map_err(err)
    }

    pub async fn pr_files(&self, item: ItemId, refresh: bool) -> ApiResult<Vec<FileDiff>> {
        let head = self.store.head_oid(item).await.map_err(err)?.unwrap_or_default();
        if !refresh
            && let Some((cached_head, files)) = self.store.pr_files(item).await.map_err(err)?
            && cached_head == head
        {
            return Ok(files);
        }
        let (_, rt, node) = self.runtime_for_item(item).await?;
        let files = rt.client.pr_files(&node.repo_full, node.number, &rt.cancel).await.map_err(err)?;
        self.store.save_pr_files(item, head, files.clone()).await.map_err(err)?;
        Ok(files)
    }

    pub async fn labels(&self, repo: RepoId, refresh: bool) -> ApiResult<Vec<Label>> {
        let synced = self.store.labels_synced_at(repo).await.map_err(err)?;
        let stale = synced.is_none_or(|s| s < zis_store::now_ms() - 10 * 60_000);
        if refresh || stale {
            let (_, rt) = self.runtime_for_repo(repo, None).await?;
            let target = self.store.repo_target(repo).await.map_err(err)?;
            match rt.client.labels(&target.node_id, &rt.cancel).await {
                Ok(labels) => self.store.replace_labels(repo, labels).await.map_err(err)?,
                Err(e) if synced.is_some() => tracing::warn!("label refresh failed: {e}"),
                Err(e) => return Err(err(e)),
            }
        }
        self.store.labels(repo).await.map_err(err)
    }

    pub async fn label_write(
        &self,
        repo: RepoId,
        current: Option<String>,
        input: LabelInput,
    ) -> ApiResult<Label> {
        let name = input.name.trim();
        if name.is_empty() || name.len() > 50 {
            return Err(ApiError::validation("Label names need 1 to 50 characters"));
        }
        let color = input.color.trim_start_matches('#').to_lowercase();
        if color.len() != 6 || !color.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(ApiError::validation("Pick a 6-digit hex color"));
        }
        let (_, rt) = self.runtime_for_repo(repo, None).await?;
        let target = self.store.repo_target(repo).await.map_err(err)?;
        let label = rt
            .client
            .label_write(
                &target.full_name(),
                current.as_deref(),
                name,
                &color,
                input.description.as_deref(),
                &rt.cancel,
            )
            .await
            .map_err(err)?;
        self.store.put_label(repo, label.clone(), current).await.map_err(err)?;
        Ok(Label { name: label.name, color: label.color, description: label.description })
    }

    pub async fn label_delete(&self, repo: RepoId, name: String) -> ApiResult<()> {
        let (_, rt) = self.runtime_for_repo(repo, None).await?;
        let target = self.store.repo_target(repo).await.map_err(err)?;
        rt.client.label_delete(&target.full_name(), &name, &rt.cancel).await.map_err(err)?;
        self.store.delete_label(repo, name).await.map_err(err)
    }

    pub async fn milestones(&self, repo: RepoId, refresh: bool) -> ApiResult<Vec<Milestone>> {
        let cached = self.store.milestones(repo).await.map_err(err)?;
        if refresh || cached.is_empty() {
            let (_, rt) = self.runtime_for_repo(repo, None).await?;
            let target = self.store.repo_target(repo).await.map_err(err)?;
            let ms = rt.client.milestones(&target.node_id, &rt.cancel).await.map_err(err)?;
            self.store.replace_milestones(repo, ms).await.map_err(err)?;
            return self.store.milestones(repo).await.map_err(err);
        }
        Ok(cached)
    }

    pub async fn issue_types(&self, repo: RepoId) -> ApiResult<Vec<IssueTypeRef>> {
        let (_, rt) = self.runtime_for_repo(repo, None).await?;
        let target = self.store.repo_target(repo).await.map_err(err)?;
        rt.client.issue_types(&target.node_id, &rt.cancel).await.map_err(err)
    }

    pub async fn milestone_create(&self, repo: RepoId, input: MilestoneInput) -> ApiResult<Milestone> {
        if input.title.trim().is_empty() {
            return Err(ApiError::validation("A milestone needs a title"));
        }
        let (_, rt) = self.runtime_for_repo(repo, None).await?;
        let target = self.store.repo_target(repo).await.map_err(err)?;
        let m = rt
            .client
            .milestone_create(
                &target.full_name(),
                input.title.trim(),
                input.due_on,
                input.description.as_deref(),
                &rt.cancel,
            )
            .await
            .map_err(err)?;
        let node = m.node_id.clone();
        self.store.replace_milestones(repo, vec![m]).await.map_err(err)?;
        self.store
            .milestones(repo)
            .await
            .map_err(err)?
            .into_iter()
            .find(|x| x.id == node)
            .ok_or_else(|| ApiError::other("Milestone created but not found"))
    }

    pub async fn users(
        &self,
        repo: RepoId,
        query: Option<String>,
        mentionable: bool,
    ) -> ApiResult<Vec<UserRef>> {
        let (_, rt) = self.runtime_for_repo(repo, None).await?;
        let target = self.store.repo_target(repo).await.map_err(err)?;
        rt.client.users(&target.node_id, query.as_deref(), mentionable, &rt.cancel).await.map_err(err)
    }

    pub async fn markdown(&self, text: String, repo: Option<RepoId>) -> ApiResult<String> {
        if text.trim().is_empty() {
            return Ok(String::new());
        }
        let (rt, context) = match repo {
            Some(r) => {
                let (_, rt) = self.runtime_for_repo(r, None).await?;
                let target = self.store.repo_target(r).await.map_err(err)?;
                (rt, Some(target.full_name()))
            }
            None => (
                self.runtimes()
                    .into_iter()
                    .next()
                    .map(|(_, rt)| rt)
                    .ok_or_else(|| ApiError::new(ErrorKind::NoAccount, "Sign in to preview Markdown"))?,
                None,
            ),
        };
        rt.client.render_markdown(&text, context.as_deref(), &rt.cancel).await.map_err(err)
    }

    pub async fn create_issue(&self, input: NewIssueInput) -> ApiResult<ItemSummary> {
        if input.title.trim().is_empty() {
            return Err(ApiError::validation("An issue needs a title"));
        }
        let (account, rt) = self.runtime_for_repo(input.repo_id, None).await?;
        let target = self.store.repo_target(input.repo_id).await.map_err(err)?;
        let milestone = match &input.milestone_id {
            Some(node) => rt.client.milestone_number(node, &rt.cancel).await.map_err(err)?,
            None => None,
        };
        let (node, _number) = rt
            .client
            .create_issue(
                &target.full_name(),
                input.title.trim(),
                &input.body,
                &input.labels,
                &input.assignees,
                milestone,
                &rt.cancel,
            )
            .await
            .map_err(err)?;
        let epoch = self.store.epoch(account);
        let (found, _) =
            rt.client.nodes_refresh(&[node], Priority::Interactive, &rt.cancel).await.map_err(err)?;
        let items: Vec<_> = found.into_iter().map(|(_, _, item)| item).collect();
        let report = self
            .store
            .apply_items(account, epoch, input.repo_id, items, ApplyMode::Targeted)
            .await
            .map_err(err)?;
        let id = *report
            .touched
            .first()
            .ok_or_else(|| ApiError::other("Created, but GitHub hasn't indexed it yet"))?;
        self.store.mark_seen_quiet(id).await.map_err(err)?;
        self.store.summaries(vec![id]).await.map_err(err)?.pop().ok_or_else(|| ApiError::other("missing"))
    }

    pub async fn act(&self, action: Action, as_account: Option<AccountId>) -> ApiResult<ActionReceipt> {
        let settings = self.store.settings();
        let undo_ms = match &action {
            Action::Merge { .. } => settings.undo_seconds.max(3) * 1000,
            a if a.is_local() => settings.undo_seconds.max(1) * 1000,
            _ => settings.undo_seconds * 1000,
        };
        if let Action::Comment { body, .. } | Action::EditComment { body, .. } = &action
            && body.trim().is_empty()
        {
            return Err(ApiError::validation("Write something first"));
        }
        let account = match (&action, as_account) {
            (_, Some(a)) => Some(a),
            (a, None) if a.is_local() => None,
            _ => None,
        };
        let receipt = self.store.submit(Submit { action, account, undo_ms }).await.map_err(err)?;
        if !receipt.ops.is_empty() {
            self.outbox_wake.notify_one();
        }
        Ok(receipt)
    }

    pub async fn undo(&self, token: String) -> ApiResult<UndoOutcome> {
        let (outcome, done_ops) = self.store.undo(token).await.map_err(err)?;
        for op in done_ops {
            if let Some(inverse) = compensate(&op.action) {
                self.store
                    .submit(Submit { action: inverse, account: op.account_id, undo_ms: 0 })
                    .await
                    .map_err(err)?;
                self.outbox_wake.notify_one();
            }
        }
        Ok(outcome)
    }

    pub async fn refresh_items(&self, ids: Vec<ItemId>) -> ApiResult<()> {
        let rows = self.store.item_nodes(ids).await.map_err(err)?;
        let mut by_repo: HashMap<RepoId, Vec<String>> = HashMap::new();
        for (_, _, node, repo, _, _) in rows {
            by_repo.entry(repo).or_default().push(node);
        }
        for (repo, nodes) in by_repo {
            let Ok((account, rt)) = self.runtime_for_repo(repo, None).await else { continue };
            let epoch = self.store.epoch(account);
            for chunk in nodes.chunks(100) {
                let (found, gone) =
                    rt.client.nodes_refresh(chunk, Priority::Interactive, &rt.cancel).await.map_err(err)?;
                let items: Vec<_> = found.into_iter().map(|(_, _, i)| i).collect();
                self.store
                    .apply_items(account, epoch, repo, items, ApplyMode::Targeted)
                    .await
                    .map_err(err)?;
                if !gone.is_empty() {
                    let host = rt.client.host.name.clone();
                    let mut dead = Vec::new();
                    for g in gone {
                        if let Ok(Some(id)) = self.find_node(&host, &g).await {
                            dead.push(id);
                        }
                    }
                    self.store.mark_deleted(dead).await.map_err(err)?;
                }
            }
        }
        Ok(())
    }

    pub(crate) async fn find_node(&self, host: &str, node: &str) -> ApiResult<Option<ItemId>> {
        self.store.find_node(host.to_string(), node.to_string()).await.map_err(err)
    }

    pub fn is_auth_error(e: &GhError) -> bool {
        e.is_auth()
    }
}

#[derive(Debug, Clone)]
pub struct ItemNode {
    pub id: ItemId,
    pub host: String,
    pub node_id: String,
    pub repo_id: RepoId,
    pub kind: ItemKind,
    pub number: i64,
    pub repo_full: String,
}
