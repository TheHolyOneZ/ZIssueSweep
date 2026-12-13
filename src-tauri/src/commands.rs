use base64::{Engine as _, prelude::BASE64_STANDARD};
use tauri::{AppHandle, Manager, State};
use zis_github::{Host, auth::DevicePoll};
use zis_model::*;

use crate::state::{AppState, DeviceFlow, gh_available, gh_token};

type R<T> = Result<T, ApiError>;

fn store_err(e: zis_store::StoreError) -> ApiError {
    e.into()
}

#[tauri::command]
#[specta::specta]
pub fn app_info(app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: if cfg!(target_os = "windows") {
            Platform::Windows
        } else if cfg!(target_os = "macos") {
            Platform::Macos
        } else {
            Platform::Linux
        },
        data_dir: state.data_dir.display().to_string(),
        gh_available: gh_available(),
        wayland: cfg!(target_os = "linux")
            && (std::env::var_os("WAYLAND_DISPLAY").is_some()
                || std::env::var("XDG_SESSION_TYPE").is_ok_and(|v| v == "wayland")),
    }
}

#[tauri::command]
#[specta::specta]
pub async fn cache_stats(state: State<'_, AppState>) -> R<CacheStats> {
    state.store.cache_stats().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn cache_compact(state: State<'_, AppState>) -> R<()> {
    state.store.compact().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn cache_clear(state: State<'_, AppState>) -> R<()> {
    state.store.clear_cache().await.map_err(store_err)?;
    state.engine.kick();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn reset_everything(app: AppHandle) -> R<()> {
    let state = app.state::<AppState>();
    let accounts = state.store.accounts().await.map_err(store_err)?;
    for a in &accounts {
        state.engine.detach(a.id);
    }
    for a in &accounts {
        if let Some(secret) = state.store.remove_account(a.id, true).await.map_err(store_err)? {
            state.vault.delete(&secret);
        }
    }
    let prev = state.store.get_settings().await.map_err(store_err)?;
    let defaults = Settings::default();
    if prev.autostart {
        use tauri_plugin_autostart::ManagerExt;
        let _ = app.autolaunch().disable();
    }
    if prev.global_shortcut != defaults.global_shortcut {
        let _ = crate::shortcut::apply(&app, &defaults.global_shortcut);
    }
    state.store.reset_all().await.map_err(store_err)?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn accounts_list(state: State<'_, AppState>) -> R<Vec<Account>> {
    state.store.accounts().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn account_add_token(state: State<'_, AppState>, host: String, token: String) -> R<Account> {
    if token.trim().len() < 20 {
        return Err(ApiError::validation("That doesn't look like a GitHub token"));
    }
    state.sign_in(&host, token, AccountKind::Pat).await
}

#[tauri::command]
#[specta::specta]
pub async fn account_import_gh(state: State<'_, AppState>, host: String) -> R<Account> {
    let h = Host::new(&host);
    let name = h.name.clone();
    let token = tokio::task::spawn_blocking(move || gh_token(&name, None))
        .await
        .map_err(|e| ApiError::other(e.to_string()))??;
    state.sign_in(&h.name, token, AccountKind::Gh).await
}

#[tauri::command]
#[specta::specta]
pub async fn oauth_client(state: State<'_, AppState>, host: String) -> R<OauthClient> {
    state.oauth_client(&host).await
}

#[tauri::command]
#[specta::specta]
pub async fn oauth_client_set(
    state: State<'_, AppState>,
    host: String,
    client_id: Option<String>,
) -> R<OauthClient> {
    state.set_oauth_client(&host, client_id.as_deref()).await
}

#[tauri::command]
#[specta::specta]
pub async fn device_flow_start(state: State<'_, AppState>, host: String) -> R<DeviceFlowStart> {
    let h = Host::new(&host);
    let id = state.oauth_client(&h.name).await?.client_id.ok_or_else(|| {
        ApiError::new(ErrorKind::Unsupported, "Browser sign-in needs your OAuth App's Client ID first")
    })?;
    let code = zis_github::auth::device_start(state.engine.http(), &h, &id).await?;
    let flow_id = uuid::Uuid::new_v4().to_string();
    let expires_at = zis_store::now_ms() + code.expires_in * 1000;
    state.flows.lock().map_err(|_| ApiError::other("lock"))?.insert(
        flow_id.clone(),
        DeviceFlow { host: h.name.clone(), client_id: id, device_code: code.device_code, expires_at },
    );
    Ok(DeviceFlowStart {
        flow_id,
        user_code: code.user_code,
        verification_uri: code.verification_uri,
        expires_at,
        interval_secs: code.interval.max(5),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn device_flow_poll(state: State<'_, AppState>, flow_id: String) -> R<DeviceFlowPoll> {
    let (host, id, device_code, expires_at) = {
        let flows = state.flows.lock().map_err(|_| ApiError::other("lock"))?;
        let f =
            flows.get(&flow_id).ok_or_else(|| ApiError::not_found("That sign-in expired. Start again."))?;
        (f.host.clone(), f.client_id.clone(), f.device_code.clone(), f.expires_at)
    };
    if zis_store::now_ms() > expires_at {
        state.flows.lock().map_err(|_| ApiError::other("lock"))?.remove(&flow_id);
        return Ok(DeviceFlowPoll::Expired);
    }
    let poll =
        zis_github::auth::device_poll(state.engine.http(), &Host::new(&host), &id, &device_code).await?;
    Ok(match poll {
        DevicePoll::Pending => DeviceFlowPoll::Pending,
        DevicePoll::SlowDown(s) => DeviceFlowPoll::SlowDown { interval_secs: s },
        DevicePoll::Expired => DeviceFlowPoll::Expired,
        DevicePoll::Denied => DeviceFlowPoll::Denied,
        DevicePoll::Token(token) => {
            state.flows.lock().map_err(|_| ApiError::other("lock"))?.remove(&flow_id);
            let account = state.sign_in(&host, token, AccountKind::Oauth).await?;
            DeviceFlowPoll::Done { account }
        }
    })
}

#[tauri::command]
#[specta::specta]
pub async fn account_update(state: State<'_, AppState>, id: AccountId, patch: AccountPatch) -> R<Account> {
    let account = state.store.update_account(id, patch.clone()).await.map_err(store_err)?;
    match patch.enabled {
        Some(false) => state.engine.detach(id),
        Some(true) => state.attach_all().await,
        None => {}
    }
    Ok(account)
}

#[tauri::command]
#[specta::specta]
pub async fn account_remove(state: State<'_, AppState>, id: AccountId, wipe: bool) -> R<()> {
    state.engine.detach(id);
    if let Some(secret) = state.store.remove_account(id, wipe).await.map_err(store_err)? {
        state.vault.delete(&secret);
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn repos_list(state: State<'_, AppState>) -> R<Vec<Repo>> {
    state.store.repos().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn repo_update(state: State<'_, AppState>, id: RepoId, patch: RepoPatch) -> R<Repo> {
    let excluded = patch.excluded;
    let rescoped = patch.scope.is_some();
    let repo = state.store.update_repo(id, patch).await.map_err(store_err)?;
    if excluded == Some(false) || rescoped {
        state.engine.kick();
    }
    Ok(repo)
}

#[tauri::command]
#[specta::specta]
pub async fn repo_add(state: State<'_, AppState>, host: Option<String>, full_name: String) -> R<Repo> {
    let full = full_name
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("github.com/")
        .trim_end_matches(".git")
        .trim_matches('/')
        .to_string();
    if full.split('/').count() != 2 {
        return Err(ApiError::validation("Use the owner/name form, like octocat/hello-world"));
    }
    let host = Host::new(host.as_deref().unwrap_or(GITHUB_HOST)).name;
    let accounts = state.store.accounts().await.map_err(store_err)?;
    let account = accounts
        .iter()
        .find(|a| a.enabled && a.host == host)
        .ok_or_else(|| ApiError::new(ErrorKind::NoAccount, format!("Sign in to {host} first")))?;
    let rt_client = state.engine.client(account.id)?;
    let remote = rt_client.repo_by_name(&full, &tokio_util::sync::CancellationToken::new()).await?;
    let id = state.store.add_manual_repo(account.id, host, remote).await.map_err(store_err)?;
    state.engine.kick();
    state.store.repo(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn repo_remove(state: State<'_, AppState>, id: RepoId) -> R<()> {
    state.store.remove_repo(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn repos_rediscover(state: State<'_, AppState>) -> R<()> {
    state
        .store
        .raw_write(|c| {
            c.execute("DELETE FROM kv WHERE key LIKE 'discovery:%'", [])?;
            Ok(())
        })
        .await
        .map_err(store_err)?;
    state.engine.kick();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn items_query(state: State<'_, AppState>, ctx: QueryCtx, offset: i64, limit: i64) -> R<ItemPage> {
    state.store.list(ctx, offset, limit).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn items_get(state: State<'_, AppState>, ids: Vec<ItemId>) -> R<Vec<ItemSummary>> {
    state.store.summaries(ids).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn item_detail(state: State<'_, AppState>, id: ItemId) -> R<ItemDetail> {
    state.store.detail(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn item_refresh(state: State<'_, AppState>, id: ItemId) -> R<ItemDetail> {
    state.engine.hydrate(id).await
}

#[tauri::command]
#[specta::specta]
pub async fn item_seen(state: State<'_, AppState>, id: ItemId) -> R<bool> {
    state.store.mark_seen_quiet(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn counts(state: State<'_, AppState>, ctx: QueryCtx, chips: Vec<ChipSpec>) -> R<Counts> {
    state.store.counts(ctx, chips).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn facets(state: State<'_, AppState>, scope: Scope) -> R<Facets> {
    state.store.facets(scope).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub fn query_check(q: String) -> QueryCheck {
    zis_query::check(&q)
}

#[tauri::command]
#[specta::specta]
pub async fn act(
    state: State<'_, AppState>,
    action: Action,
    as_account: Option<AccountId>,
) -> R<ActionReceipt> {
    state.engine.act(action, as_account).await
}

#[tauri::command]
#[specta::specta]
pub async fn undo(state: State<'_, AppState>, token: String) -> R<UndoOutcome> {
    state.engine.undo(token).await
}

#[tauri::command]
#[specta::specta]
pub async fn ops_list(state: State<'_, AppState>) -> R<Vec<OpStatus>> {
    state.store.ops().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn create_issue(state: State<'_, AppState>, input: NewIssueInput) -> R<ItemSummary> {
    state.engine.create_issue(input).await
}

#[tauri::command]
#[specta::specta]
pub async fn asset_upload(
    state: State<'_, AppState>,
    host: Option<String>,
    full_name: String,
    as_account: Option<AccountId>,
    name: String,
    data: String,
) -> R<String> {
    let bytes = BASE64_STANDARD
        .decode(data.as_bytes())
        .map_err(|_| ApiError::validation("That file couldn't be read"))?;
    state.engine.upload_asset(host, full_name, as_account, name, bytes).await
}

#[tauri::command]
#[specta::specta]
pub async fn repo_search(state: State<'_, AppState>, host: Option<String>, text: String) -> R<Vec<RepoHit>> {
    state.engine.search_repos(host, text).await
}

#[tauri::command]
#[specta::specta]
pub async fn issue_templates(
    state: State<'_, AppState>,
    host: Option<String>,
    full_name: String,
) -> R<IssueTemplates> {
    state.engine.issue_templates(host, full_name).await
}

#[tauri::command]
#[specta::specta]
pub async fn issues_similar(
    state: State<'_, AppState>,
    host: Option<String>,
    full_name: String,
    text: String,
) -> R<Vec<SimilarIssue>> {
    state.engine.similar_issues(host, full_name, text).await
}

#[tauri::command]
#[specta::specta]
pub async fn item_follow_link(state: State<'_, AppState>, link: String) -> R<ItemSummary> {
    state.engine.follow_link(link).await
}

#[tauri::command]
#[specta::specta]
pub async fn item_follow(state: State<'_, AppState>, id: ItemId, on: bool) -> R<Option<ItemSummary>> {
    state.engine.set_following(id, on).await
}

#[tauri::command]
#[specta::specta]
pub async fn labels_list(state: State<'_, AppState>, repo_id: RepoId, refresh: bool) -> R<Vec<Label>> {
    state.engine.labels(repo_id, refresh).await
}

#[tauri::command]
#[specta::specta]
pub async fn label_save(
    state: State<'_, AppState>,
    repo_id: RepoId,
    current: Option<String>,
    input: LabelInput,
) -> R<Label> {
    state.engine.label_write(repo_id, current, input).await
}

#[tauri::command]
#[specta::specta]
pub async fn label_delete(state: State<'_, AppState>, repo_id: RepoId, name: String) -> R<()> {
    state.engine.label_delete(repo_id, name).await
}

#[tauri::command]
#[specta::specta]
pub async fn issue_types_list(state: State<'_, AppState>, repo_id: RepoId) -> R<Vec<IssueTypeRef>> {
    state.engine.issue_types(repo_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn milestones_list(
    state: State<'_, AppState>,
    repo_id: RepoId,
    refresh: bool,
) -> R<Vec<Milestone>> {
    state.engine.milestones(repo_id, refresh).await
}

#[tauri::command]
#[specta::specta]
pub async fn milestone_create(
    state: State<'_, AppState>,
    repo_id: RepoId,
    input: MilestoneInput,
) -> R<Milestone> {
    state.engine.milestone_create(repo_id, input).await
}

#[tauri::command]
#[specta::specta]
pub async fn users_search(
    state: State<'_, AppState>,
    repo_id: RepoId,
    query: Option<String>,
    mentionable: bool,
) -> R<Vec<UserRef>> {
    state.engine.users(repo_id, query, mentionable).await
}

#[tauri::command]
#[specta::specta]
pub async fn pr_files(state: State<'_, AppState>, item_id: ItemId, refresh: bool) -> R<Vec<FileDiff>> {
    state.engine.pr_files(item_id, refresh).await
}

#[tauri::command]
#[specta::specta]
pub async fn markdown_render(state: State<'_, AppState>, text: String, repo_id: Option<RepoId>) -> R<String> {
    state.engine.markdown(text, repo_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn sweep_now(app: AppHandle, full: bool) -> R<()> {
    let engine = app.state::<AppState>().engine.clone();
    tauri::async_runtime::spawn(async move {
        let _ = engine.sweep(full).await;
        engine.reschedule();
    });
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn sync_status(state: State<'_, AppState>) -> SyncState {
    state.engine.state()
}

#[tauri::command]
#[specta::specta]
pub async fn overview(state: State<'_, AppState>) -> R<Overview> {
    state.store.overview().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn activity(state: State<'_, AppState>, filter: ActivityFilter) -> R<Vec<ActivityEntry>> {
    state.store.activity(filter).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn views_list(state: State<'_, AppState>) -> R<Vec<SavedView>> {
    state.store.views().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn view_save(state: State<'_, AppState>, view: SavedView) -> R<SavedView> {
    state.store.save_view(view).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn view_delete(state: State<'_, AppState>, id: String) -> R<()> {
    state.store.delete_view(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn boards_list(state: State<'_, AppState>) -> R<Vec<Board>> {
    state.store.boards().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn board_save(state: State<'_, AppState>, board: Board) -> R<Board> {
    state.store.save_board(board).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn board_delete(state: State<'_, AppState>, id: String) -> R<()> {
    state.store.delete_board(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn board_data(state: State<'_, AppState>, board: Board) -> R<BoardData> {
    state.store.board_data(board, 200).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn snippets_list(state: State<'_, AppState>) -> R<Vec<Snippet>> {
    state.store.snippets().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn snippet_save(state: State<'_, AppState>, snippet: Snippet) -> R<Snippet> {
    state.store.save_snippet(snippet).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn snippet_delete(state: State<'_, AppState>, id: String) -> R<()> {
    state.store.delete_snippet(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn snippet_expand(state: State<'_, AppState>, body: String, item_id: Option<ItemId>) -> R<String> {
    let mut out = body;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    out = out.replace("{{date}}", &today);
    if let Some(id) = item_id
        && let Some(item) = state.store.summaries(vec![id]).await.map_err(store_err)?.pop()
    {
        let me = state.store.me();
        let my_login = me.for_host(&item.host).first().cloned().unwrap_or_default();
        out = out
            .replace("{{author}}", &item.author.map(|a| format!("@{}", a.login)).unwrap_or_default())
            .replace("{{repo}}", &item.repo_full_name)
            .replace("{{number}}", &item.number.to_string())
            .replace("{{title}}", &item.title)
            .replace("{{me}}", &format!("@{my_login}"));
    }
    Ok(out)
}

#[tauri::command]
#[specta::specta]
pub async fn rules_list(state: State<'_, AppState>) -> R<Vec<Rule>> {
    state.store.rules().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn rule_save(state: State<'_, AppState>, rule: Rule) -> R<Rule> {
    state.store.save_rule(rule).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn rule_delete(state: State<'_, AppState>, id: String) -> R<()> {
    state.store.delete_rule(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn rule_dry_run(state: State<'_, AppState>, rule: Rule) -> R<RuleDryRun> {
    state.store.rule_dry_run(rule).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn settings_get(state: State<'_, AppState>) -> R<Settings> {
    state.store.get_settings().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn settings_set(app: AppHandle, settings: Settings) -> R<Settings> {
    let state = app.state::<AppState>();
    let next = settings.validated().map_err(ApiError::validation)?;
    let prev = state.store.get_settings().await.map_err(store_err)?;
    if next.global_shortcut != prev.global_shortcut {
        crate::shortcut::apply(&app, &next.global_shortcut).map_err(ApiError::validation)?;
    }
    if next.autostart != prev.autostart {
        use tauri_plugin_autostart::ManagerExt;
        let manager = app.autolaunch();
        let result = if next.autostart { manager.enable() } else { manager.disable() };
        if let Err(e) = result {
            if next.global_shortcut != prev.global_shortcut {
                let _ = crate::shortcut::apply(&app, &prev.global_shortcut);
            }
            return Err(ApiError::other(format!("Couldn't change start on login: {e}")));
        }
    }
    let saved = state.store.save_settings(next.clone()).await.map_err(store_err)?;
    if next.sweep_interval_min != prev.sweep_interval_min {
        state.engine.reschedule();
    }
    let discovery_changed = next.include_contributed != prev.include_contributed
        || next.include_forks != prev.include_forks
        || next.include_archived != prev.include_archived;
    if discovery_changed {
        let _ = state
            .store
            .raw_write(|c| {
                c.execute("DELETE FROM kv WHERE key LIKE 'discovery:%'", [])?;
                Ok(())
            })
            .await;
    }
    if discovery_changed
        || next.closed_history != prev.closed_history
        || next.sync_pulls != prev.sync_pulls
        || next.outside_only_mine != prev.outside_only_mine
        || next.track_participating != prev.track_participating
    {
        state.engine.kick();
    }
    Ok(saved)
}

#[tauri::command]
#[specta::specta]
pub async fn history_rebuild(state: State<'_, AppState>) -> R<()> {
    state.store.reset_backfill().await.map_err(store_err)?;
    state.engine.kick();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn settings_export(state: State<'_, AppState>) -> R<String> {
    let settings = state.store.get_settings().await.map_err(store_err)?;
    let views = state.store.views().await.map_err(store_err)?;
    let snippets = state.store.snippets().await.map_err(store_err)?;
    let rules = state.store.rules().await.map_err(store_err)?;
    let boards = state.store.boards().await.map_err(store_err)?;
    serde_json::to_string_pretty(&serde_json::json!({
        "version": 1, "settings": settings, "views": views, "snippets": snippets, "rules": rules, "boards": boards,
    }))
    .map_err(|e| ApiError::other(e.to_string()))
}

#[tauri::command]
#[specta::specta]
pub async fn settings_import(app: AppHandle, json: String) -> R<()> {
    #[derive(serde::Deserialize)]
    struct Bundle {
        settings: Option<Settings>,
        #[serde(default)]
        views: Vec<SavedView>,
        #[serde(default)]
        snippets: Vec<Snippet>,
        #[serde(default)]
        rules: Vec<Rule>,
        #[serde(default)]
        boards: Vec<Board>,
    }
    let bundle: Bundle = serde_json::from_str(&json)
        .map_err(|e| ApiError::validation(format!("That file isn't a ZIssueSweep export: {e}")))?;
    let state = app.state::<AppState>();
    for v in bundle.views {
        state.store.save_view(v).await.map_err(store_err)?;
    }
    for s in bundle.snippets {
        state.store.save_snippet(s).await.map_err(store_err)?;
    }
    for r in bundle.rules {
        state.store.save_rule(r).await.map_err(store_err)?;
    }
    for b in bundle.boards {
        state.store.save_board(b).await.map_err(store_err)?;
    }
    if let Some(s) = bundle.settings {
        settings_set(app.clone(), s).await?;
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn plan_queue(state: State<'_, AppState>, recipe: Recipe) -> R<Queue> {
    state.store.queue(recipe).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn plan_between(state: State<'_, AppState>, from: String, to: String) -> R<Vec<ItemSummary>> {
    state.store.planned_between(from, to).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn plan_auto(state: State<'_, AppState>, recipe: Recipe, horizon_days: i64) -> R<Vec<PlanEntry>> {
    state.store.auto_plan(recipe, horizon_days).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn plan_recipes(state: State<'_, AppState>) -> R<Vec<Recipe>> {
    state.store.recipes().await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn plan_recipe_save(state: State<'_, AppState>, recipe: Recipe) -> R<Recipe> {
    state.store.save_recipe(recipe).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn plan_recipe_delete(state: State<'_, AppState>, id: i64) -> R<()> {
    state.store.delete_recipe(id).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub async fn note_set(state: State<'_, AppState>, item_id: ItemId, body: String) -> R<()> {
    state.store.set_note(item_id, body).await.map_err(store_err)
}

#[tauri::command]
#[specta::specta]
pub fn notify_test(app: AppHandle) {
    crate::notify::show(
        &app,
        "Notifications work".into(),
        "This is how replies, new issues and review requests will reach you.".into(),
        None,
        Some("settings".into()),
    );
}
