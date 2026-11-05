use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                crate::tray::toggle_main(app);
            }
        })
        .build()
}

pub fn apply(app: &AppHandle, accelerator: Option<&str>) -> Result<(), String> {
    let manager = app.global_shortcut();
    manager.unregister_all().map_err(|e| e.to_string())?;
    let Some(accelerator) = accelerator.map(str::trim).filter(|a| !a.is_empty()) else {
        return Ok(());
    };
    let shortcut: Shortcut = accelerator.parse().map_err(|e| format!("{e}"))?;
    manager.register(shortcut).map_err(|e| e.to_string())
}
