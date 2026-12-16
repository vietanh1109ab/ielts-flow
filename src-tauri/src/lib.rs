pub mod audio;
pub mod commands;
pub mod db;
pub mod hotkeys;
pub mod learning;
pub mod overlay;
pub mod tray;
pub mod windows_native;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

use crate::audio::AudioService;
use crate::commands::{
    advance_ambient_word_scheduled, dismiss_review_preview, get_bootstrap_state,
    import_custom_vocab_pack, list_vocab_packs, now_epoch_secs, play_word_audio, resize_overlay_by,
    restore_overlays, save_overlay_rect, set_frame_theme, set_learning_mode, set_vocab_mode,
    submit_review_preview_answer, sync_windows_and_broadcast, temporary_hide_overlays,
    toggle_interactive_mode, toggle_position_lock, toggle_vocab_pack, vocab_mark_status,
    vocab_navigate, vocab_toggle_favorite, ManagedAppState, VOCAB_WINDOW_LABEL,
};
use crate::db::backup::{create_snapshot_backup, MAX_ROLLING_BACKUPS};
use crate::db::settings_repo::load_settings;
use crate::db::Database;
use crate::hotkeys::register_global_hotkeys;
use crate::learning::scheduler::{epoch_to_ymd, pick_next_ambient_word};
use crate::overlay::state::OverlayRuntimeState;
use crate::tray::setup_system_tray;
use crate::windows_native::overlay_style::{
    apply_overlay_window_styles, register_display_change_app_handle,
};

fn resolve_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("IeltsFlow")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-background-networking --disable-component-update --disable-extensions --disable-sync --no-first-run --disable-features=msEdgeEnableNurturingFramework,msSmartScreenProtection",
        );
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .setup(|app| {
            let data_dir = resolve_data_dir();
            let db_path = data_dir.join("ieltsflow.db");
            let db = Database::open(&db_path)
                .map_err(|e| format!("Failed to initialize SQLite database: {e}"))?;
            let settings = load_settings(db.conn())
                .map_err(|e| format!("Failed to load settings: {e}"))?;

            // Create rolling daily VACUUM INTO backup once per calendar day
            let now = now_epoch_secs();
            let today_ymd = epoch_to_ymd(now);
            let backup_dir = data_dir.join("backups");
            let today_backup = backup_dir.join(format!("daily_{today_ymd}.db"));
            if !today_backup.exists() {
                let _ = create_snapshot_backup(
                    db.conn(),
                    &backup_dir,
                    "daily",
                    &today_ymd,
                    MAX_ROLLING_BACKUPS,
                );
            }

            let audio = AudioService::new(&data_dir);

            let mut runtime = OverlayRuntimeState::new();
            if let Ok(Some(initial_word)) =
                pick_next_ambient_word(db.conn(), &settings.learning_mode, 0, &[], now)
            {
                runtime.set_initial_word(initial_word.id, now);
            } else {
                runtime.set_initial_word(1, now);
            }

            let hotkey_report = register_global_hotkeys(app.handle(), &settings);
            runtime.hotkey_warnings = hotkey_report.warnings.clone();

            register_display_change_app_handle(app.handle().clone());

            app.manage(ManagedAppState {
                settings: Mutex::new(settings),
                runtime: Mutex::new(runtime),
                db: Mutex::new(db),
                audio,
            });

            if let Some(win) = app.get_webview_window(VOCAB_WINDOW_LABEL) {
                let _ = apply_overlay_window_styles(&win);
            }

            setup_system_tray(app.handle(), &hotkey_report)?;
            let _ = sync_windows_and_broadcast(app.handle());

            // Background Rust rotation loop (never relies on throttled JS timers)
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let interval_sec = {
                        let managed = app_handle.state::<ManagedAppState>();
                        let sec = managed
                            .settings
                            .lock()
                            .expect("settings lock")
                            .rotation_interval_sec;
                        sec.max(15) as u64
                    };
                    tokio::time::sleep(std::time::Duration::from_secs(interval_sec)).await;

                    let should_advance = {
                        let managed = app_handle.state::<ManagedAppState>();
                        // Strict lock order: settings -> runtime
                        let vocab_visible = managed
                            .settings
                            .lock()
                            .expect("settings lock")
                            .vocab_overlay
                            .visible;
                        let rt = managed.runtime.lock().expect("runtime lock");
                        vocab_visible && !rt.temporarily_hidden && !rt.interactive_mode
                    };
                    if should_advance {
                        let managed = app_handle.state::<ManagedAppState>();
                        advance_ambient_word_scheduled(&managed, 1);
                        let _ = sync_windows_and_broadcast(&app_handle);
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_bootstrap_state,
            set_frame_theme,
            set_vocab_mode,
            set_learning_mode,
            play_word_audio,
            list_vocab_packs,
            toggle_vocab_pack,
            import_custom_vocab_pack,
            toggle_interactive_mode,
            temporary_hide_overlays,
            restore_overlays,
            toggle_position_lock,
            save_overlay_rect,
            resize_overlay_by,
            vocab_navigate,
            vocab_toggle_favorite,
            vocab_mark_status,
            dismiss_review_preview,
            submit_review_preview_answer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running IELTS Flow desktop application");
}
