mod auth;
mod commands;
mod shortcut;
mod state;
mod sweeper;
mod tray;

use std::sync::Arc;

use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use zis_core::Store;

use crate::auth::TokenVault;
use crate::state::AppState;

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .try_init();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(shortcut::plugin())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let store = Arc::new(Store::open(&data_dir.join("zissuesweep.db"))?);
            let settings = store.settings().unwrap_or_default();
            app.manage(AppState::new(store, TokenVault::new(&data_dir)));

            let handle = app.handle().clone();
            if let Err(err) = tray::build(&handle) {
                tracing::warn!("tray unavailable: {err}");
            }
            if let Err(err) = shortcut::apply(&handle, settings.global_shortcut.as_deref()) {
                tracing::warn!("global shortcut unavailable: {err}");
            }
            if std::env::args().any(|a| a == "--hidden") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }
            sweeper::refresh_badges(&handle);
            sweeper::spawn_scheduler(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let to_tray = state.store.settings().map(|s| s.close_to_tray).unwrap_or(true);
                if to_tray && window.app_handle().tray_by_id(tray::TRAY_ID).is_some() {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::auth_status,
            commands::sign_in,
            commands::import_gh_token,
            commands::sign_out,
            commands::list_repos,
            commands::set_repo_flags,
            commands::add_repo,
            commands::remove_repo,
            commands::discover_repos,
            commands::list_issues,
            commands::lens_counts,
            commands::facets,
            commands::get_issue,
            commands::cached_detail,
            commands::issue_detail,
            commands::mark_read,
            commands::mark_unread,
            commands::mark_filter_read,
            commands::snooze,
            commands::unsnooze,
            commands::add_comment,
            commands::update_comment,
            commands::delete_comment,
            commands::set_reaction,
            commands::repo_labels,
            commands::create_label,
            commands::update_label,
            commands::delete_label,
            commands::set_labels,
            commands::assignable_users,
            commands::mentionable_users,
            commands::set_assignees,
            commands::close_issue,
            commands::reopen_issue,
            commands::update_issue,
            commands::create_issue,
            commands::render_markdown,
            commands::sweep_now,
            commands::sweep_status,
            commands::recent_activity,
            commands::overview,
            commands::get_settings,
            commands::set_settings,
            commands::saved_views,
            commands::save_view,
            commands::delete_view,
            commands::bulk_assign_self,
            commands::bulk_add_label,
            commands::bulk_close,
            commands::rebuild_history,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start ZIssueSweep");
}
