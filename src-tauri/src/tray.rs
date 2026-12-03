use tauri::{
    AppHandle, Manager, Runtime,
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};

use crate::{shortcut, state::AppState};

pub const TRAY_ID: &str = "main";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<TrayIcon<R>> {
    let open = MenuItem::with_id(app, "open", "Open ZIssueSweep", true, None::<&str>)?;
    let sweep = MenuItem::with_id(app, "sweep", "Sweep now", true, None::<&str>)?;
    let deep = MenuItem::with_id(app, "deep", "Deep sweep", true, None::<&str>)?;
    let session = MenuItem::with_id(app, "session", "Start a sweep session", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &session, &sep, &sweep, &deep, &sep2, &quit])?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("ZIssueSweep")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => shortcut::show_main(app),
            "session" => {
                shortcut::show_main(app);
                use tauri_specta::Event;
                let _ =
                    crate::events::NavigateEvent { item_id: None, section: Some("session".into()) }.emit(app);
            }
            "sweep" | "deep" => {
                let full = event.id.as_ref() == "deep";
                let engine = app.state::<AppState>().engine.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = engine.sweep(full).await;
                    engine.reschedule();
                });
            }
            "quit" => {
                app.state::<AppState>().engine.shutdown();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                shortcut::toggle_main(tray.app_handle());
            }
        });
    match Image::from_bytes(include_bytes!("../icons/tray.png")) {
        Ok(icon) => {
            builder = builder.icon(icon);
            #[cfg(target_os = "macos")]
            {
                builder = builder.icon_as_template(true);
            }
        }
        Err(_) => {
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
        }
    }
    builder.build(app)
}

pub fn set_unread<R: Runtime>(app: &AppHandle<R>, unread: i64) {
    let tooltip = if unread == 0 {
        "ZIssueSweep: all clear".to_string()
    } else {
        format!("ZIssueSweep: {unread} unread")
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(&tooltip));
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(if unread == 0 { None } else { Some(unread.to_string()) });
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if unread == 0 { None } else { Some(unread) });
    }
}
