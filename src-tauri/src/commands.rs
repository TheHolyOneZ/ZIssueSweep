use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;
use zis_core::models::{
    ActivityEntry, AssignableUser, BulkResult, CloseReason, Facets, IssueDetail, IssueFilter, IssuePage,
    IssueSummary, Label, LabelInput, LensCount, NewIssueInput, Overview, ReactionContent, Repo, SavedView,
    Settings, SweepReport, Viewer,
};
use zis_core::{Engine, Error, GitHub, Result};

use crate::auth::{self, Storage};
use crate::shortcut;
use crate::state::{AppState, SweepStatus};
use crate::sweeper;

type Cmd<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub signed_in: bool,
    pub viewer: Option<Viewer>,
    pub storage: Option<Storage>,
    pub gh_available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub platform: &'static str,
    pub version: &'static str,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFlags {
    pub pinned: Option<bool>,
    pub muted: Option<bool>,
    pub excluded: Option<bool>,
}

fn viewer_login(state: &AppState) -> Result<String> {
    Ok(state.store.viewer()?.map(|v| v.login).unwrap_or_default())
}

fn stale_days(state: &AppState) -> u32 {
    state.store.settings().map(|s| s.stale_days).unwrap_or(30)
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    let platform = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    AppInfo { platform, version: env!("CARGO_PKG_VERSION") }
}

#[tauri::command]
pub async fn auth_status(state: State<'_, AppState>) -> Cmd<AuthStatus> {
    let gh_available = tauri::async_runtime::spawn_blocking(auth::gh_cli_available).await.unwrap_or(false);
    Ok(AuthStatus {
        signed_in: state.has_engine(),
        viewer: if state.has_engine() { state.store.viewer()? } else { None },
        storage: state.storage(),
        gh_available,
    })
}

async fn adopt_token(app: &AppHandle, state: &AppState, token: String) -> Cmd<Viewer> {
    let token = token.trim().to_string();
    if token.is_empty() {
        return Err(Error::NoToken);
    }
    let probe = Engine::new(GitHub::new(&token)?, state.store.clone());
    let viewer = probe.verify().await?;
    let storage =
        state.vault.save(&token).map_err(|e| Error::Other(format!("could not store the token: {e}")))?;
    state.install_token(&token, storage)?;
    state.kick.notify_one();
    sweeper::refresh_badges(app);
    Ok(viewer)
}

#[tauri::command]
pub async fn sign_in(app: AppHandle, state: State<'_, AppState>, token: String) -> Cmd<Viewer> {
    adopt_token(&app, &state, token).await
}

#[tauri::command]
pub async fn import_gh_token(app: AppHandle, state: State<'_, AppState>) -> Cmd<Viewer> {
    let token =
        tauri::async_runtime::spawn_blocking(auth::gh_cli_token).await.ok().flatten().ok_or_else(|| {
            Error::Other("The GitHub CLI is not signed in. Run `gh auth login` first.".into())
        })?;
    adopt_token(&app, &state, token).await
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>, wipe: bool) -> Cmd<()> {
    state.vault.clear();
    state.clear_engine();
    if wipe {
        state.store.reset_cache()?;
    }
    *state.next_sweep_at.lock().unwrap_or_else(|e| e.into_inner()) = None;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub fn list_repos(state: State<'_, AppState>) -> Cmd<Vec<Repo>> {
    state.store.list_repos()
}

#[tauri::command]
pub fn set_repo_flags(app: AppHandle, state: State<'_, AppState>, id: String, flags: RepoFlags) -> Cmd<()> {
    state.store.set_repo_flags(&id, flags.pinned, flags.muted, flags.excluded)?;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub async fn add_repo(state: State<'_, AppState>, full_name: String) -> Cmd<Repo> {
    state.engine()?.add_repo(&full_name).await
}

#[tauri::command]
pub fn remove_repo(state: State<'_, AppState>, id: String) -> Cmd<()> {
    state.store.remove_repo(&id)
}

#[tauri::command]
pub async fn discover_repos(state: State<'_, AppState>) -> Cmd<usize> {
    state.engine()?.discover().await
}

#[tauri::command]
pub fn list_issues(
    state: State<'_, AppState>,
    filter: IssueFilter,
    limit: i64,
    offset: i64,
) -> Cmd<IssuePage> {
    let viewer = viewer_login(&state)?;
    state.store.list_issues(&filter, &viewer, stale_days(&state), limit.clamp(1, 500), offset.max(0))
}

#[tauri::command]
pub fn lens_counts(state: State<'_, AppState>) -> Cmd<Vec<LensCount>> {
    let viewer = viewer_login(&state)?;
    state.store.lens_counts(&viewer, stale_days(&state))
}

#[tauri::command]
pub fn facets(state: State<'_, AppState>) -> Cmd<Facets> {
    state.store.facets()
}

#[tauri::command]
pub fn get_issue(state: State<'_, AppState>, id: String) -> Cmd<IssueSummary> {
    let viewer = viewer_login(&state)?;
    state.store.get_issue(&id, &viewer)
}

#[tauri::command]
pub fn cached_detail(state: State<'_, AppState>, id: String) -> Cmd<Option<IssueDetail>> {
    match state.engine() {
        Ok(engine) => engine.cached_detail(&id),
        Err(_) => state.store.load_detail(&id),
    }
}

#[tauri::command]
pub async fn issue_detail(state: State<'_, AppState>, id: String) -> Cmd<IssueDetail> {
    state.engine()?.issue_detail(&id).await
}

#[tauri::command]
pub fn mark_read(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> Cmd<()> {
    state.store.mark_read(&ids)?;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub fn mark_unread(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> Cmd<()> {
    state.store.mark_unread(&ids)?;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub fn mark_filter_read(app: AppHandle, state: State<'_, AppState>, filter: IssueFilter) -> Cmd<usize> {
    let viewer = viewer_login(&state)?;
    let ids = state.store.issue_ids(&filter, &viewer, stale_days(&state))?;
    state.store.mark_read(&ids)?;
    sweeper::refresh_badges(&app);
    Ok(ids.len())
}

#[tauri::command]
pub fn snooze(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>, until: String) -> Cmd<()> {
    state.store.snooze(&ids, &until)?;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub fn unsnooze(app: AppHandle, state: State<'_, AppState>, ids: Vec<String>) -> Cmd<()> {
    state.store.unsnooze(&ids)?;
    sweeper::refresh_badges(&app);
    Ok(())
}

#[tauri::command]
pub async fn add_comment(state: State<'_, AppState>, issue_id: String, body: String) -> Cmd<IssueDetail> {
    state.engine()?.add_comment(&issue_id, &body).await
}

#[tauri::command]
pub async fn update_comment(
    state: State<'_, AppState>,
    issue_id: String,
    comment_id: String,
    body: String,
) -> Cmd<IssueDetail> {
    state.engine()?.update_comment(&issue_id, &comment_id, &body).await
}

#[tauri::command]
pub async fn delete_comment(
    state: State<'_, AppState>,
    issue_id: String,
    comment_id: String,
) -> Cmd<IssueDetail> {
    state.engine()?.delete_comment(&issue_id, &comment_id).await
}

#[tauri::command]
pub async fn set_reaction(
    state: State<'_, AppState>,
    issue_id: String,
    subject_id: String,
    content: ReactionContent,
    on: bool,
) -> Cmd<IssueDetail> {
    state.engine()?.set_reaction(&issue_id, &subject_id, content, on).await
}

#[tauri::command]
pub async fn repo_labels(state: State<'_, AppState>, repo_id: String) -> Cmd<Vec<Label>> {
    state.engine()?.repo_labels(&repo_id).await
}

#[tauri::command]
pub async fn create_label(state: State<'_, AppState>, repo_id: String, input: LabelInput) -> Cmd<Label> {
    state.engine()?.create_label(&repo_id, &input).await
}

#[tauri::command]
pub async fn update_label(
    state: State<'_, AppState>,
    repo_id: String,
    current_name: String,
    input: LabelInput,
) -> Cmd<Label> {
    state.engine()?.update_label(&repo_id, &current_name, &input).await
}

#[tauri::command]
pub async fn delete_label(state: State<'_, AppState>, repo_id: String, name: String) -> Cmd<()> {
    state.engine()?.delete_label(&repo_id, &name).await
}

#[tauri::command]
pub async fn set_labels(
    state: State<'_, AppState>,
    issue_id: String,
    add: Vec<String>,
    remove: Vec<String>,
) -> Cmd<IssueDetail> {
    state.engine()?.set_labels(&issue_id, &add, &remove).await
}

#[tauri::command]
pub async fn assignable_users(
    state: State<'_, AppState>,
    repo_id: String,
    query: Option<String>,
) -> Cmd<Vec<AssignableUser>> {
    state.engine()?.assignable_users(&repo_id, query.as_deref()).await
}

#[tauri::command]
pub async fn mentionable_users(
    state: State<'_, AppState>,
    repo_id: String,
    query: Option<String>,
) -> Cmd<Vec<AssignableUser>> {
    state.engine()?.mentionable_users(&repo_id, query.as_deref()).await
}

#[tauri::command]
pub async fn set_assignees(
    state: State<'_, AppState>,
    issue_id: String,
    add_ids: Vec<String>,
    remove_logins: Vec<String>,
) -> Cmd<IssueDetail> {
    state.engine()?.set_assignees(&issue_id, &add_ids, &remove_logins).await
}

#[tauri::command]
pub async fn close_issue(
    state: State<'_, AppState>,
    issue_id: String,
    reason: CloseReason,
) -> Cmd<IssueDetail> {
    state.engine()?.close_issue(&issue_id, reason).await
}

#[tauri::command]
pub async fn reopen_issue(state: State<'_, AppState>, issue_id: String) -> Cmd<IssueDetail> {
    state.engine()?.reopen_issue(&issue_id).await
}

#[tauri::command]
pub async fn update_issue(
    state: State<'_, AppState>,
    issue_id: String,
    title: Option<String>,
    body: Option<String>,
) -> Cmd<IssueDetail> {
    state.engine()?.update_issue(&issue_id, title.as_deref(), body.as_deref()).await
}

#[tauri::command]
pub async fn create_issue(state: State<'_, AppState>, input: NewIssueInput) -> Cmd<IssueSummary> {
    state.engine()?.create_issue(&input).await
}

#[tauri::command]
pub async fn render_markdown(
    state: State<'_, AppState>,
    text: String,
    repo_id: Option<String>,
) -> Cmd<String> {
    state.engine()?.render_markdown(&text, repo_id.as_deref()).await
}

#[tauri::command]
pub async fn sweep_now(app: AppHandle, state: State<'_, AppState>, full: bool) -> Cmd<SweepReport> {
    let report = sweeper::run(&app, full).await?;
    state.reschedule.notify_one();
    Ok(report)
}

#[tauri::command]
pub fn sweep_status(state: State<'_, AppState>) -> SweepStatus {
    state.status()
}

#[tauri::command]
pub fn recent_activity(state: State<'_, AppState>, limit: i64) -> Cmd<Vec<ActivityEntry>> {
    state.store.recent_events(limit.clamp(1, 500))
}

#[tauri::command]
pub fn overview(state: State<'_, AppState>) -> Cmd<Overview> {
    let viewer = viewer_login(&state)?;
    state.store.overview(&viewer, stale_days(&state))
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Cmd<Settings> {
    state.store.settings()
}

#[tauri::command]
pub fn set_settings(app: AppHandle, state: State<'_, AppState>, settings: Settings) -> Cmd<Settings> {
    let previous = state.store.settings()?;
    state.store.set_settings(&settings)?;
    if previous.sweep_interval_min != settings.sweep_interval_min {
        state.reschedule.notify_one();
    }
    if previous.autostart != settings.autostart {
        let manager = app.autolaunch();
        let result = if settings.autostart { manager.enable() } else { manager.disable() };
        result.map_err(|e| Error::Other(format!("could not change autostart: {e}")))?;
    }
    if previous.global_shortcut != settings.global_shortcut {
        shortcut::apply(&app, settings.global_shortcut.as_deref())
            .map_err(|e| Error::Other(format!("could not register the shortcut: {e}")))?;
    }
    if previous.closed_history != settings.closed_history {
        state.kick.notify_one();
    }
    if previous.include_archived != settings.include_archived
        || previous.include_forks != settings.include_forks
        || previous.include_contributed != settings.include_contributed
    {
        state.store.meta_delete("last_discovery")?;
    }
    Ok(settings)
}

#[tauri::command]
pub fn saved_views(state: State<'_, AppState>) -> Cmd<Vec<SavedView>> {
    state.store.saved_views()
}

#[tauri::command]
pub fn save_view(
    state: State<'_, AppState>,
    id: Option<i64>,
    name: String,
    query: String,
    icon: String,
) -> Cmd<SavedView> {
    state.store.save_view(id, name.trim(), query.trim(), &icon)
}

#[tauri::command]
pub fn delete_view(state: State<'_, AppState>, id: i64) -> Cmd<()> {
    state.store.delete_view(id)
}

#[tauri::command]
pub async fn bulk_assign_self(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Cmd<BulkResult> {
    let result = state.engine()?.bulk_assign_self(&ids).await?;
    sweeper::refresh_badges(&app);
    Ok(result)
}

#[tauri::command]
pub async fn bulk_add_label(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
    name: String,
) -> Cmd<BulkResult> {
    let result = state.engine()?.bulk_add_label(&ids, &name).await?;
    sweeper::refresh_badges(&app);
    Ok(result)
}

#[tauri::command]
pub async fn bulk_close(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
    reason: CloseReason,
) -> Cmd<BulkResult> {
    let result = state.engine()?.bulk_close(&ids, reason).await?;
    sweeper::refresh_badges(&app);
    Ok(result)
}

#[tauri::command]
pub fn rebuild_history(state: State<'_, AppState>) -> Cmd<()> {
    state.store.reset_history()
}
