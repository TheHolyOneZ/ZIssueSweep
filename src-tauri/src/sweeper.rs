use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use zis_core::models::{IssueFilter, Lens, SweepEvent, SweepEventKind, SweepReport};
use zis_core::{Error, Result};

use crate::state::AppState;
use crate::tray;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Scheduled {
    next_at: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SweepFailure {
    kind: &'static str,
    message: String,
}

pub fn spawn_scheduler(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let mut sweep_due = true;
        loop {
            let state = app.state::<AppState>();
            if sweep_due && state.has_engine() {
                let _ = run(&app, false).await;
            }
            sweep_due = true;
            let minutes = state.store.settings().map(|s| s.sweep_interval_min).unwrap_or(5).clamp(1, 240);
            let next = chrono::Utc::now() + chrono::Duration::minutes(i64::from(minutes));
            let next_iso = next.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
            *state.next_sweep_at.lock().unwrap_or_else(|e| e.into_inner()) =
                state.has_engine().then(|| next_iso.clone());
            let _ =
                app.emit("sweep://scheduled", Scheduled { next_at: state.has_engine().then_some(next_iso) });
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(u64::from(minutes) * 60)) => {}
                _ = state.kick.notified() => {}
                _ = state.reschedule.notified() => { sweep_due = false; }
            }
        }
    });
}

pub async fn run(app: &AppHandle, full: bool) -> Result<SweepReport> {
    let state = app.state::<AppState>();
    let finished = state.sweep_done.notified();
    tokio::pin!(finished);
    finished.as_mut().enable();
    if state.sweeping.swap(true, Ordering::SeqCst) {
        finished.await;
        if let Some(message) = state.last_error.lock().unwrap_or_else(|e| e.into_inner()).clone() {
            return Err(Error::Other(message));
        }
        return state
            .last_report
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
            .ok_or_else(|| Error::Other("The sweep finished without a report".into()));
    }
    let _ = app.emit("sweep://started", full);
    let engine = match state.engine() {
        Ok(engine) => engine,
        Err(err) => {
            state.sweeping.store(false, Ordering::SeqCst);
            state.sweep_done.notify_waiters();
            return Err(err);
        }
    };
    let emitter = app.clone();
    let result = engine
        .sweep(full, move |progress| {
            let _ = emitter.emit("sweep://progress", progress);
        })
        .await;
    match &result {
        Ok(report) => {
            *state.last_report.lock().unwrap_or_else(|e| e.into_inner()) = Some(report.clone());
            *state.last_error.lock().unwrap_or_else(|e| e.into_inner()) = None;
        }
        Err(err) => {
            *state.last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.to_string());
        }
    }
    state.sweeping.store(false, Ordering::SeqCst);
    state.sweep_done.notify_waiters();
    match &result {
        Ok(report) => {
            let _ = app.emit("sweep://done", report);
            notify(app, &report.events);
        }
        Err(err) => {
            let _ = app.emit("sweep://error", SweepFailure { kind: err.kind(), message: err.to_string() });
        }
    }
    refresh_badges(app);
    result
}

pub fn refresh_badges(app: &AppHandle) {
    let state = app.state::<AppState>();
    let viewer = state.store.viewer().ok().flatten().map(|v| v.login).unwrap_or_default();
    let unread = state
        .store
        .list_issues(&IssueFilter { lens: Lens::Inbox, ..Default::default() }, &viewer, 30, 1, 0)
        .map(|p| p.total)
        .unwrap_or(0);
    tray::set_unread(app, unread);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_badge_count(if unread > 0 { Some(unread) } else { None });
    }
}

fn notify(app: &AppHandle, events: &[SweepEvent]) {
    let state = app.state::<AppState>();
    let Ok(settings) = state.store.settings() else { return };
    let focused = app
        .get_webview_window("main")
        .and_then(|w| Some(w.is_focused().ok()? && w.is_visible().ok()?))
        .unwrap_or(false);
    if focused {
        return;
    }
    let wanted: Vec<&SweepEvent> = events
        .iter()
        .filter(|e| match e.kind {
            SweepEventKind::NewIssue => settings.notify_new_issues,
            SweepEventKind::NewComment => settings.notify_new_comments,
            _ => false,
        })
        .filter(|e| !settings.notify_mentions_only || e.mentions_viewer)
        .collect();
    if wanted.is_empty() {
        return;
    }
    if wanted.len() <= 3 {
        for e in wanted {
            let title = match e.kind {
                SweepEventKind::NewIssue => format!("New issue in {}", e.repo_full_name),
                _ => format!("New comment on {}#{}", e.repo_full_name, e.number),
            };
            let who = e.actor.as_deref().map(|a| format!("@{a}: ")).unwrap_or_default();
            let _ = app.notification().builder().title(title).body(format!("{who}{}", e.title)).show();
        }
        return;
    }
    let issues = wanted.iter().filter(|e| e.kind == SweepEventKind::NewIssue).count();
    let comments = wanted.len() - issues;
    let mut repos: Vec<&str> = wanted.iter().map(|e| e.repo_full_name.as_str()).collect();
    repos.sort_unstable();
    repos.dedup();
    let mut parts = Vec::new();
    if issues > 0 {
        parts.push(format!("{issues} new issue{}", if issues == 1 { "" } else { "s" }));
    }
    if comments > 0 {
        parts.push(format!("{comments} new comment{}", if comments == 1 { "" } else { "s" }));
    }
    let _ = app
        .notification()
        .builder()
        .title("Sweep found new activity")
        .body(format!(
            "{} across {} repo{}",
            parts.join(" and "),
            repos.len(),
            if repos.len() == 1 { "" } else { "s" }
        ))
        .show();
}
