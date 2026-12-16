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
use crate::commands::control_center::{
    create_manual_backup_cmd, delete_custom_vocabulary_word_cmd, export_vocabulary_data_cmd,
    get_autostart_status_cmd, get_data_licenses_cmd, get_overview_dashboard_cmd,
    get_practice_question_cmd, import_vocabulary_data_cmd, install_piper_voice_cmd,
    list_database_backups_cmd, open_control_center, reset_vocabulary_progress_cmd,
    restore_database_backup_cmd, search_vocabulary_library_cmd, set_autostart_enabled_cmd,
    set_vocabulary_ignored_cmd, submit_practice_answer_cmd, update_studio_settings_cmd,
    upsert_vocabulary_word_cmd,
};
use crate::commands::{
    advance_ambient_word_scheduled, dismiss_review_preview, enter_review_typing_focus,
    exit_review_typing_focus, get_bootstrap_state, import_custom_vocab_pack, list_vocab_packs,
    now_epoch_secs, play_word_audio, resize_overlay_by, restore_overlays, save_overlay_rect,
    set_frame_theme, set_learning_mode, set_vocab_mode, snooze_review, submit_review_answer,
    submit_review_preview_answer, sync_windows_and_broadcast, temporary_hide_overlays,
    toggle_interactive_mode, toggle_position_lock, toggle_vocab_pack, trigger_open_review,
    trigger_review_now, vocab_mark_status, vocab_navigate, vocab_toggle_favorite, ManagedAppState,
    VOCAB_WINDOW_LABEL,
};
use crate::db::backup::{create_snapshot_backup, MAX_ROLLING_BACKUPS};
use crate::db::settings_repo::load_settings;
use crate::db::Database;
use crate::hotkeys::register_global_hotkeys;
use crate::learning::review_scheduler::{ReviewTickAction, ReviewTickInput, ReviewTriggerTracker};
use crate::learning::scheduler::{
    add_daily_active_computer_secs, epoch_to_ymd, has_review_candidate, pick_next_ambient_word,
};
use crate::overlay::state::OverlayRuntimeState;
use crate::tray::setup_system_tray;
use crate::windows_native::input_idle::get_system_idle_ms;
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

            // Create rolling daily VACUUM INTO backup once per local calendar day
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
            runtime.review_tracker = ReviewTriggerTracker::new(now);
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

            // 1. Background Rust Vocabulary Rotation loop (pauses when user is idle!)
            let vocab_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let (interval_sec, idle_threshold_ms) = {
                        let managed = vocab_app.state::<ManagedAppState>();
                        let s = managed.settings.lock().expect("settings lock");
                        (
                            s.rotation_interval_sec.max(15) as u64,
                            (s.idle_threshold_sec.max(15) as u64) * 1000,
                        )
                    };
                    tokio::time::sleep(std::time::Duration::from_secs(interval_sec)).await;

                    if get_system_idle_ms() >= idle_threshold_ms {
                        continue;
                    }

                    let should_advance = {
                        let managed = vocab_app.state::<ManagedAppState>();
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
                        let managed = vocab_app.state::<ManagedAppState>();
                        advance_ambient_word_scheduled(&managed, 1);
                        let _ = sync_windows_and_broadcast(&vocab_app);
                    }
                }
            });

            // 2. Background 1-Second Active Computer Time & Micro-Pause Review Scheduler
            let review_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut unpersisted_active_secs: i64 = 0;
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                    let now = now_epoch_secs();
                    let idle_ms = get_system_idle_ms();

                    let managed = review_app.state::<ManagedAppState>();
                    let (mode, idle_threshold_sec, review_interval_sec, review_enabled) = {
                        let s = managed.settings.lock().expect("settings lock");
                        let interval_min = s
                            .review_interval_min
                            .unwrap_or_else(|| s.learning_mode.intensity.default_review_interval_min());
                        (
                            s.learning_mode.clone(),
                            s.idle_threshold_sec,
                            (interval_min.max(1) as u64) * 60,
                            s.learning_mode.intensity.review_enabled(),
                        )
                    };

                    // Check review candidate only when near/at interval to avoid redundant DB scans every second
                    let (temporarily_hidden, review_visible, near_interval) = {
                        let rt = managed.runtime.lock().expect("runtime lock");
                        (
                            rt.temporarily_hidden,
                            rt.review_visible,
                            rt.review_tracker.active_computer_secs + 1 >= review_interval_sec,
                        )
                    };

                    let candidate_ready = if near_interval && review_enabled && !temporarily_hidden && !review_visible {
                        let db = managed.db.lock().expect("db lock");
                        has_review_candidate(db.conn(), &mode, now).unwrap_or(false)
                    } else {
                        false
                    };

                    let action = {
                        let mut rt = managed.runtime.lock().expect("runtime lock");
                        rt.review_tracker.on_second_tick(ReviewTickInput {
                            now_epoch: now,
                            idle_ms,
                            idle_threshold_sec,
                            review_interval_sec,
                            review_enabled,
                            temporarily_hidden,
                            review_visible,
                            has_review_candidate: candidate_ready,
                        })
                    };

                    if matches!(
                        action,
                        ReviewTickAction::Counting { .. }
                            | ReviewTickAction::WaitingMicroPause { .. }
                            | ReviewTickAction::TriggerReview
                    ) {
                        unpersisted_active_secs += 1;
                        if unpersisted_active_secs >= 60 {
                            let db = managed.db.lock().expect("db lock");
                            if add_daily_active_computer_secs(
                                db.conn(),
                                unpersisted_active_secs,
                                now,
                            )
                            .is_ok()
                            {
                                unpersisted_active_secs = 0;
                            }
                        }
                    }

                    if action == ReviewTickAction::TriggerReview {
                        let _ = trigger_open_review(&review_app, None, false);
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
            snooze_review,
            trigger_review_now,
            enter_review_typing_focus,
            exit_review_typing_focus,
            submit_review_answer,
            submit_review_preview_answer,
            open_control_center,
            get_overview_dashboard_cmd,
            search_vocabulary_library_cmd,
            upsert_vocabulary_word_cmd,
            delete_custom_vocabulary_word_cmd,
            set_vocabulary_ignored_cmd,
            reset_vocabulary_progress_cmd,
            export_vocabulary_data_cmd,
            import_vocabulary_data_cmd,
            get_practice_question_cmd,
            submit_practice_answer_cmd,
            update_studio_settings_cmd,
            list_database_backups_cmd,
            create_manual_backup_cmd,
            restore_database_backup_cmd,
            get_autostart_status_cmd,
            set_autostart_enabled_cmd,
            install_piper_voice_cmd,
            get_data_licenses_cmd,
        ])
        .run(tauri::generate_context!())
        .expect("error while running IELTS Flow desktop application");
}
