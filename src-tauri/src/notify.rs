use std::{
    path::PathBuf,
    sync::{
        OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
};

use notify_rust::{Notification, NotificationResponse};
use tauri::{AppHandle, Manager, Runtime};
use tauri_specta::Event;
use zis_model::ItemId;

use crate::{
    events::{NavigateEvent, NoticeEvent},
    shortcut::show_main,
};

const MAX_WAITING: usize = 6;
static WAITING: AtomicUsize = AtomicUsize::new(0);

pub fn deliver<R: Runtime>(
    app: &AppHandle<R>,
    title: String,
    body: String,
    item_id: Option<ItemId>,
    section: Option<String>,
) {
    let focused = app
        .get_webview_window("main")
        .map(|w| w.is_focused().unwrap_or(false) && w.is_visible().unwrap_or(false))
        .unwrap_or(false);
    if focused {
        let _ = NoticeEvent { title, body, item_id, section }.emit(app);
    } else {
        show(app, title, body, item_id, section);
    }
}

pub fn show<R: Runtime>(
    app: &AppHandle<R>,
    title: String,
    body: String,
    item_id: Option<ItemId>,
    section: Option<String>,
) {
    let app = app.clone();
    let identifier = app.config().identifier.clone();
    let icon = icon_path(&app);
    let spawned =
        std::thread::Builder::new().name("zis-notify".into()).stack_size(256 * 1024).spawn(move || {
            let mut n = Notification::new();
            n.summary(&title).body(&body).appname("ZIssueSweep");
            #[cfg(target_os = "linux")]
            {
                match &icon {
                    Some(path) => n.icon(&path.to_string_lossy()),
                    None => n.icon("zissuesweep"),
                };
                n.action("default", "Open");
            }
            #[cfg(windows)]
            {
                if !tauri::is_dev() {
                    n.app_id(&identifier);
                }
                if let Some(path) = &icon {
                    n.image_path(&path.to_string_lossy());
                }
            }
            #[cfg(target_os = "macos")]
            mac_identity(&identifier);
            let _ = (&identifier, &icon);

            if WAITING.fetch_add(1, Ordering::SeqCst) >= MAX_WAITING {
                WAITING.fetch_sub(1, Ordering::SeqCst);
                send_without_waiting(&n);
                return;
            }
            if let Ok(handle) = n.show() {
                let _ = handle.wait_for_response(|response: &NotificationResponse| {
                    let opened = match response {
                        NotificationResponse::Default => true,
                        NotificationResponse::Action(a) => a == "default",
                        _ => false,
                    };
                    if opened {
                        show_main(&app);
                        let _ = NavigateEvent { item_id, section: section.clone() }.emit(&app);
                    }
                });
            }
            WAITING.fetch_sub(1, Ordering::SeqCst);
        });
    if let Err(e) = spawned {
        tracing::warn!("couldn't start the notification thread: {e}");
    }
}

fn send_without_waiting(n: &Notification) {
    #[cfg(target_os = "macos")]
    {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        let _ = n.schedule_raw(now + 0.2);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = n.show();
    }
}

#[cfg(target_os = "macos")]
fn mac_identity(identifier: &str) {
    static SET: OnceLock<()> = OnceLock::new();
    SET.get_or_init(|| {
        if let Err(e) = notify_rust::set_application(identifier) {
            tracing::info!("notifications use the default sender: {e}");
        }
    });
}

fn icon_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    static PATH: OnceLock<Option<PathBuf>> = OnceLock::new();
    PATH.get_or_init(|| {
        let dir = app.path().app_data_dir().ok()?;
        let path = dir.join("notification-icon.png");
        let bytes: &[u8] = include_bytes!("../icons/128x128.png");
        let current = std::fs::metadata(&path).map(|m| m.len() == bytes.len() as u64).unwrap_or(false);
        if !current {
            std::fs::create_dir_all(&dir).ok()?;
            std::fs::write(&path, bytes).ok()?;
        }
        Some(path)
    })
    .clone()
}
