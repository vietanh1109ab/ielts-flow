//! Phase 4 Control Center IPC Commands:
//!   - Destroy-on-Close `control-center` window lifecycle
//!   - Overview analytics, FTS5 Vocabulary Library CRUD & CSV/JSON import-export
//!   - Practice Mode active recall trainer
//!   - Overlay Studio live configuration + live hotkey re-registration
//!   - Backup/Restore, Auto-Start, 1-Click Offline Piper Installer & Data Licenses

use std::path::PathBuf;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use crate::audio::piper_installer::install_piper_voice_pack;
use crate::audio::Accent;
use crate::commands::{
    maybe_auto_speak_current_word, now_epoch_secs, persist_current_settings,
    refresh_word_for_active_mode, sync_windows_and_broadcast, ManagedAppState,
    ReviewSubmissionResult,
};
use crate::db::backup::{create_snapshot_backup, MAX_ROLLING_BACKUPS};
use crate::db::migrations::run_migrations;
use crate::db::library_repo::{
    delete_custom_word, export_vocabulary_csv, export_vocabulary_json, get_overview_dashboard,
    import_vocabulary_payload, reset_word_progress, search_vocabulary_library, set_word_ignored,
    upsert_library_word, LibrarySearchQuery, LibrarySearchResponse, OverviewDashboardDto,
    UpsertWordInput,
};
use crate::db::settings_repo::load_settings;
use crate::hotkeys::register_global_hotkeys;
use crate::learning::fsrs_engine::{infer_implicit_rating, FsrsRating};
use crate::learning::modes::LearningModeConfig;
use crate::learning::question_engine::{
    build_adaptive_review_question, generate_question_for_word, grade_typing_answer, QuestionType,
    ReviewQuestionDto,
};
use crate::learning::scheduler::{epoch_to_ymd, load_word_card_by_id, record_active_review};
use crate::overlay::config::{
    AnchorCorner, AppSettings, ColorScheme, DisplayLayout, FrameTheme, ScreenRegion,
    UiSyncPayload, VocabDisplayMode,
};
use crate::overlay::geometry::clamp_logical_size;
use crate::windows_native::monitors::{list_monitor_dtos, MonitorInfoDto};

pub const CONTROL_CENTER_WINDOW_LABEL: &str = "control-center";
pub const CONTROL_CENTER_NAV_EVENT: &str = "ieltsflow://cc-navigate";

const DATA_LICENSES_MD: &str = include_str!("../../../docs/DATA_LICENSES.md");

fn resolve_app_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("IeltsFlow")
}

/// Opens the Control Center desktop window (lazy-created, **destroyed on close** so it consumes
/// 0 MB WebView2 RAM when closed!).
pub fn open_control_center_window(app: &AppHandle, initial_tab: Option<String>) {
    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(existing) = app_for_main.get_webview_window(CONTROL_CENTER_WINDOW_LABEL) {
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            if let Some(tab) = initial_tab {
                let _ = existing.emit(CONTROL_CENTER_NAV_EVENT, tab);
            }
            return;
        }

        let url = match initial_tab {
            Some(ref tab) if !tab.is_empty() => format!("control-center.html?tab={tab}"),
            _ => "control-center.html".to_string(),
        };

        if let Ok(win) = WebviewWindowBuilder::new(
            &app_for_main,
            CONTROL_CENTER_WINDOW_LABEL,
            WebviewUrl::App(url.into()),
        )
        .title("IELTS Flow — Control Center")
        .inner_size(1140.0, 740.0)
        .min_inner_size(900.0, 600.0)
        .resizable(true)
        .decorations(true)
        .center()
        .visible(true)
        .focused(true)
        .build()
        {
            // Destroy-on-Close: free 100% of Control Center WebView2 RAM when closed!
            let win_clone = win.clone();
            win.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win_clone.destroy();
                }
            });
        }
    });
}

#[tauri::command]
pub fn open_control_center(app: AppHandle, initial_tab: Option<String>) {
    open_control_center_window(&app, initial_tab);
}

#[tauri::command]
pub fn list_monitors_cmd() -> Vec<MonitorInfoDto> {
    list_monitor_dtos()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingSetupPayload {
    pub monitor_id: Option<String>,
    pub region: ScreenRegion,
    pub display_layout: DisplayLayout,
    pub always_interactive: bool,
    pub theme: FrameTheme,
    pub color_scheme: ColorScheme,
    pub vocab_mode: VocabDisplayMode,
    pub learning_mode: Option<LearningModeConfig>,
    pub close_wizard: Option<bool>,
}

#[tauri::command]
pub fn complete_onboarding_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    setup: OnboardingSetupPayload,
) -> Result<UiSyncPayload, String> {
    {
        let mut s = state.settings.lock().expect("settings lock");
        s.vocab_overlay.monitor_id = setup.monitor_id.clone();
        s.vocab_overlay.region = setup.region;
        s.review_overlay.monitor_id = setup.monitor_id;
        s.review_overlay.region = setup.region;
        s.vocab_overlay.anchor = AnchorCorner::TopLeft;
        s.vocab_overlay.offset_x = 18.0;
        s.vocab_overlay.offset_y = 18.0;
        s.vocab_overlay.visible = true;
        s.display_layout = setup.display_layout;
        s.always_interactive = setup.always_interactive;
        s.theme = setup.theme;
        s.color_scheme = setup.color_scheme;
        s.vocab_mode = setup.vocab_mode;
        let (vw, vh) = setup.vocab_mode.recommended_logical_size(setup.theme);
        s.vocab_overlay.width = vw;
        s.vocab_overlay.height = vh;
        let (rw, rh) = setup.theme.recommended_review_size();
        s.review_overlay.width = rw;
        s.review_overlay.height = rh;
        if let Some(lm) = setup.learning_mode {
            s.learning_mode = lm;
        }
        s.onboarding_completed_v2 = true;
    }

    persist_current_settings(&state)?;
    refresh_word_for_active_mode(&state);
    let payload = sync_windows_and_broadcast(&app);
    maybe_auto_speak_current_word(&app, 0);

    if setup.close_wizard.unwrap_or(true) {
        let app_for_main = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(win) = app_for_main.get_webview_window(CONTROL_CENTER_WINDOW_LABEL) {
                let _ = win.destroy();
            }
        });
    }

    Ok(payload)
}

#[tauri::command]
pub fn get_overview_dashboard_cmd(
    state: State<'_, ManagedAppState>,
) -> Result<OverviewDashboardDto, String> {
    let mode = state
        .settings
        .lock()
        .expect("settings lock")
        .learning_mode
        .clone();
    let db = state.db.lock().expect("db lock");
    get_overview_dashboard(db.conn(), &mode, now_epoch_secs()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn search_vocabulary_library_cmd(
    state: State<'_, ManagedAppState>,
    query: LibrarySearchQuery,
) -> Result<LibrarySearchResponse, String> {
    let db = state.db.lock().expect("db lock");
    search_vocabulary_library(db.conn(), &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_vocabulary_word_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    input: UpsertWordInput,
) -> Result<i64, String> {
    let id = {
        let db = state.db.lock().expect("db lock");
        upsert_library_word(db.conn(), &input).map_err(|e| e.to_string())?
    };
    let _ = sync_windows_and_broadcast(&app);
    Ok(id)
}

#[tauri::command]
pub fn delete_custom_vocabulary_word_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
) -> Result<bool, String> {
    let deleted = {
        let db = state.db.lock().expect("db lock");
        delete_custom_word(db.conn(), word_id).map_err(|e| e.to_string())?
    };
    if deleted {
        let _ = sync_windows_and_broadcast(&app);
    }
    Ok(deleted)
}

#[tauri::command]
pub fn set_vocabulary_ignored_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
    ignored: bool,
) -> Result<(), String> {
    {
        let db = state.db.lock().expect("db lock");
        set_word_ignored(db.conn(), word_id, ignored).map_err(|e| e.to_string())?;
    }
    let _ = sync_windows_and_broadcast(&app);
    Ok(())
}

#[tauri::command]
pub fn reset_vocabulary_progress_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
) -> Result<(), String> {
    {
        let db = state.db.lock().expect("db lock");
        reset_word_progress(db.conn(), word_id).map_err(|e| e.to_string())?;
    }
    let _ = sync_windows_and_broadcast(&app);
    Ok(())
}

#[tauri::command]
pub fn export_vocabulary_data_cmd(
    state: State<'_, ManagedAppState>,
    format: String,
    query: LibrarySearchQuery,
) -> Result<String, String> {
    let db = state.db.lock().expect("db lock");
    if format.eq_ignore_ascii_case("json") {
        export_vocabulary_json(db.conn(), &query).map_err(|e| e.to_string())
    } else {
        export_vocabulary_csv(db.conn(), &query).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn import_vocabulary_data_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    format: String,
    content: String,
    pack_name: String,
) -> Result<usize, String> {
    let count = {
        let db = state.db.lock().expect("db lock");
        import_vocabulary_payload(db.conn(), &format, &content, &pack_name)
            .map_err(|e| e.to_string())?
    };
    let _ = sync_windows_and_broadcast(&app);
    Ok(count)
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PracticeRequest {
    pub scope: String, // "due" | "struggling" | "stage" | "topic" | "all"
    pub stage: Option<String>,
    pub topic: Option<String>,
    pub forced_type: Option<String>,
    pub step: usize,
}

#[tauri::command]
pub fn get_practice_question_cmd(
    state: State<'_, ManagedAppState>,
    req: PracticeRequest,
) -> Result<Option<ReviewQuestionDto>, String> {
    let base_mode = state
        .settings
        .lock()
        .expect("settings lock")
        .learning_mode
        .clone();
    let forced = req
        .forced_type
        .as_deref()
        .filter(|s| *s != "adaptive")
        .and_then(QuestionType::from_str_opt);
    let now = now_epoch_secs();
    let db = state.db.lock().expect("db lock");
    let conn = db.conn();

    if req.scope == "struggling" {
        let stage_filter = req.stage.as_deref().filter(|s| !s.is_empty() && *s != "all");
        let topic_filter = req.topic.as_deref().filter(|t| !t.is_empty() && *t != "all");
        let mut stmt = conn
            .prepare(
                "SELECT u.word_id
                 FROM user_word_state u
                 JOIN words w ON w.id = u.word_id
                 WHERE u.is_ignored = 0
                   AND (u.lapses >= 1 OR u.status = 'relearning' OR (u.reps >= 1 AND u.recognition_score < 65.0))
                   AND (?1 IS NULL OR w.stage = ?1)
                   AND (?2 IS NULL OR w.topic = ?2)
                 ORDER BY u.lapses DESC, u.recognition_score ASC, u.word_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let ids: Vec<i64> = stmt
            .query_map(rusqlite::params![stage_filter, topic_filter], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();
        if ids.is_empty() {
            return Ok(None);
        }
        let wid = ids[req.step % ids.len()];
        if let Some(card) = load_word_card_by_id(conn, wid).map_err(|e| e.to_string())? {
            let qt = crate::learning::question_engine::choose_adaptive_question_type(
                conn, &card, req.step, forced,
            )
            .map_err(|e| e.to_string())?;
            return generate_question_for_word(conn, &card, qt, req.step)
                .map(Some)
                .map_err(|e| e.to_string());
        }
        return Ok(None);
    }

    let mut mode: LearningModeConfig = base_mode;
    if let Some(st) = req.stage.filter(|s| !s.is_empty() && s != "all") {
        mode.active_stages = vec![st];
    }
    if let Some(tp) = req.topic.filter(|t| !t.is_empty() && t != "all") {
        mode.active_topics = vec![tp];
    }

    let manual = req.scope != "due";
    build_adaptive_review_question(conn, &mode, req.step, forced, manual, now)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn submit_practice_answer_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
    question_type: QuestionType,
    is_correct: bool,
    used_hint: bool,
    response_ms: Option<u32>,
    explicit_rating: Option<u8>,
    typed_answer: Option<String>,
) -> Result<ReviewSubmissionResult, String> {
    let now = now_epoch_secs();
    let latency = response_ms.unwrap_or(3500).clamp(200, 60_000);

    let (verified_correct, expected_disp) = {
        let db = state.db.lock().expect("db lock");
        let card = load_word_card_by_id(db.conn(), word_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Không tìm thấy từ vựng".to_string())?;
        let ok = match question_type {
            QuestionType::TypingRecall => typed_answer
                .as_deref()
                .map(|t| grade_typing_answer(t, &card.lemma))
                .unwrap_or(false),
            QuestionType::SelfRecall => {
                explicit_rating.unwrap_or(if is_correct { 3 } else { 1 }) >= 2
            }
            _ => is_correct,
        };
        (ok, card.lemma)
    };

    let rating = match (question_type, explicit_rating) {
        (QuestionType::SelfRecall, Some(1)) => FsrsRating::Again,
        (QuestionType::SelfRecall, Some(2)) => FsrsRating::Hard,
        (QuestionType::SelfRecall, Some(3)) => FsrsRating::Good,
        (QuestionType::SelfRecall, Some(4)) => FsrsRating::Easy,
        _ => infer_implicit_rating(verified_correct, used_hint, latency, question_type.tier()),
    };

    let sched_res = {
        let db = state.db.lock().expect("db lock");
        record_active_review(
            db.conn(),
            word_id,
            question_type.as_str(),
            "practice_mode",
            rating,
            latency as i64,
            used_hint,
            now,
        )
        .map_err(|e| e.to_string())?
    };

    let q_cnt = sched_res.quiz_correct_count;
    let mastery_tag = if q_cnt >= 3 {
        format!("Đã nhớ ({q_cnt}/3 ✓ · Thành thạo)")
    } else {
        let remain = 3u32.saturating_sub(q_cnt);
        format!("Đúng {q_cnt}/3 lần (thêm {remain} lần để nhớ)")
    };

    let feedback_message = match (question_type, rating) {
        (QuestionType::TypingRecall, FsrsRating::Again) => {
            format!("Đáp án đúng: {expected_disp}")
        }
        (QuestionType::TypingRecall, _) => format!("Chính xác: {expected_disp} · {mastery_tag}"),
        (_, FsrsRating::Again) => "Chưa nhớ · Sẽ ôn lại sau 5 phút".to_string(),
        (_, FsrsRating::Hard) => format!("Nhớ mang máng · {mastery_tag}"),
        _ => format!("Chính xác! {mastery_tag}"),
    };

    let _ = sync_windows_and_broadcast(&app);

    Ok(ReviewSubmissionResult {
        accepted: true,
        is_correct: verified_correct,
        rating: rating as u8,
        feedback_message,
    })
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StudioSettingsPatch {
    pub theme: Option<FrameTheme>,
    pub color_scheme: Option<ColorScheme>,
    pub opacity: Option<f32>,
    pub border_opacity: Option<f32>,
    pub vocab_mode: Option<VocabDisplayMode>,
    pub rotation_interval_sec: Option<u32>,
    pub review_interval_min: Option<u32>,
    pub review_auto_hide_sec: Option<u32>,
    pub interactive_timeout_sec: Option<u32>,
    pub idle_threshold_sec: Option<u32>,
    pub snooze_minutes: Option<u32>,
    pub hotkey_interactive: Option<String>,
    pub hotkey_quick_hide: Option<String>,
    pub hotkey_replay_audio: Option<String>,
    pub hotkey_quick_dict: Option<String>,
    pub auto_speak_on_word_change: Option<bool>,
    pub auto_speak_accent: Option<Accent>,
    pub vocab_visible: Option<bool>,
    pub vocab_locked: Option<bool>,
    pub vocab_anchor: Option<AnchorCorner>,
    pub vocab_monitor_id: Option<String>,
    pub vocab_region: Option<ScreenRegion>,
    pub display_layout: Option<DisplayLayout>,
    pub always_interactive: Option<bool>,
    pub vocab_width: Option<f64>,
    pub vocab_height: Option<f64>,
    pub review_locked: Option<bool>,
    pub review_anchor: Option<AnchorCorner>,
}

#[tauri::command]
pub fn update_studio_settings_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    patch: StudioSettingsPatch,
) -> Result<UiSyncPayload, String> {
    let mut hotkeys_changed = false;
    let updated_settings: AppSettings = {
        let mut s = state.settings.lock().expect("settings lock");
        if let Some(theme) = patch.theme {
            s.theme = theme;
            let (vw, vh) = s.vocab_mode.recommended_logical_size(theme);
            s.vocab_overlay.width = vw;
            s.vocab_overlay.height = vh;
            let (rw, rh) = theme.recommended_review_size();
            s.review_overlay.width = rw;
            s.review_overlay.height = rh;
        }
        if let Some(cs) = patch.color_scheme {
            s.color_scheme = cs;
        }
        if let Some(op) = patch.opacity {
            if op.is_finite() {
                s.opacity = op.clamp(0.35, 1.0);
            }
        }
        if let Some(bop) = patch.border_opacity {
            if bop.is_finite() {
                s.border_opacity = bop.clamp(0.0, 1.0);
            }
        }
        if let Some(vm) = patch.vocab_mode {
            s.vocab_mode = vm;
            let (vw, vh) = vm.recommended_logical_size(s.theme);
            s.vocab_overlay.width = vw;
            s.vocab_overlay.height = vh;
        }
        if let Some(rot) = patch.rotation_interval_sec {
            s.rotation_interval_sec = rot.clamp(15, 1800);
        }
        if let Some(rev_min) = patch.review_interval_min {
            s.review_interval_min = Some(rev_min.clamp(2, 120));
        }
        if let Some(auto_hide) = patch.review_auto_hide_sec {
            s.review_auto_hide_sec = auto_hide.clamp(8, 120);
        }
        if let Some(ito) = patch.interactive_timeout_sec {
            s.interactive_timeout_sec = ito.clamp(5, 120);
        }
        if let Some(idle) = patch.idle_threshold_sec {
            s.idle_threshold_sec = idle.clamp(30, 600);
        }
        if let Some(snooze) = patch.snooze_minutes {
            s.snooze_minutes = snooze.clamp(5, 120);
        }
        if let Some(hi) = patch.hotkey_interactive {
            let trimmed = hi.trim().to_string();
            if !trimmed.is_empty() && trimmed != s.hotkey_interactive {
                s.hotkey_interactive = trimmed;
                hotkeys_changed = true;
            }
        }
        if let Some(hh) = patch.hotkey_quick_hide {
            let trimmed = hh.trim().to_string();
            if !trimmed.is_empty() && trimmed != s.hotkey_quick_hide {
                s.hotkey_quick_hide = trimmed;
                hotkeys_changed = true;
            }
        }
        if let Some(hr) = patch.hotkey_replay_audio {
            let trimmed = hr.trim().to_string();
            if trimmed != s.hotkey_replay_audio {
                s.hotkey_replay_audio = trimmed;
                hotkeys_changed = true;
            }
        }
        if let Some(auto_sp) = patch.auto_speak_on_word_change {
            s.auto_speak_on_word_change = auto_sp;
        }
        if let Some(acc) = patch.auto_speak_accent {
            s.auto_speak_accent = acc;
        }
        if let Some(hd) = patch.hotkey_quick_dict {
            let trimmed = hd.trim().to_string();
            if trimmed != s.hotkey_quick_dict {
                s.hotkey_quick_dict = trimmed;
                hotkeys_changed = true;
            }
        }
        if let Some(vis) = patch.vocab_visible {
            s.vocab_overlay.visible = vis;
        }
        if let Some(lk) = patch.vocab_locked {
            s.vocab_overlay.position_locked = lk;
        }
        if let Some(anc) = patch.vocab_anchor {
            s.vocab_overlay.anchor = anc;
        }
        if let Some(mid) = patch.vocab_monitor_id {
            let next_id = if mid.trim().is_empty() { None } else { Some(mid) };
            s.vocab_overlay.monitor_id = next_id.clone();
            s.review_overlay.monitor_id = next_id;
        }
        if let Some(reg) = patch.vocab_region {
            s.vocab_overlay.region = reg;
            s.review_overlay.region = reg;
        }
        if let Some(lay) = patch.display_layout {
            s.display_layout = lay;
        }
        if let Some(ai) = patch.always_interactive {
            s.always_interactive = ai;
        }
        if let (Some(w), Some(h)) = (patch.vocab_width, patch.vocab_height) {
            let (cw, ch) = clamp_logical_size(w, h);
            s.vocab_overlay.width = cw;
            s.vocab_overlay.height = ch;
        }
        if let Some(lk) = patch.review_locked {
            s.review_overlay.position_locked = lk;
        }
        if let Some(anc) = patch.review_anchor {
            s.review_overlay.anchor = anc;
        }
        s.clone()
    };

    if hotkeys_changed {
        let report = register_global_hotkeys(&app, &updated_settings);
        let mut rt = state.runtime.lock().expect("runtime lock");
        rt.hotkey_warnings = report.warnings;
    }

    persist_current_settings(&state)?;
    Ok(sync_windows_and_broadcast(&app))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileDto {
    pub filename: String,
    pub size_bytes: u64,
}

#[tauri::command]
pub fn list_database_backups_cmd() -> Result<Vec<BackupFileDto>, String> {
    let dir = resolve_app_data_dir().join("backups");
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut list: Vec<BackupFileDto> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            let name = path.file_name()?.to_str()?.to_string();
            if !name.ends_with(".db") || name.contains(".tmp.") || name.contains(".prev.") {
                return None;
            }
            let size = e.metadata().ok()?.len();
            Some(BackupFileDto {
                filename: name,
                size_bytes: size,
            })
        })
        .collect();
    list.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(list)
}

#[tauri::command]
pub fn create_manual_backup_cmd(state: State<'_, ManagedAppState>) -> Result<BackupFileDto, String> {
    let dir = resolve_app_data_dir().join("backups");
    let now = now_epoch_secs();
    // Zero-padded monotonic timestamp guarantees chronological lexicographic sorting & rolling pruning
    let tag = format!("{}_{:010}", epoch_to_ymd(now), now.max(0));
    let path = {
        let db = state.db.lock().expect("db lock");
        create_snapshot_backup(db.conn(), &dir, "manual", &tag, MAX_ROLLING_BACKUPS)
            .map_err(|e| e.to_string())?
    };
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("manual.db")
        .to_string();
    Ok(BackupFileDto {
        filename,
        size_bytes: size,
    })
}

#[tauri::command]
pub fn restore_database_backup_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    filename: String,
) -> Result<UiSyncPayload, String> {
    use std::path::{Component, Path};

    // 1. Strict single-component filename validation (prevents traversal, drive-relative paths & temp files)
    let path_obj = Path::new(&filename);
    let mut comps = path_obj.components();
    let is_single_normal = matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none();
    if !is_single_normal
        || filename.contains(':')
        || filename.contains(".tmp.")
        || filename.contains(".prev.")
        || !filename.ends_with(".db")
    {
        return Err("Tên tệp sao lưu không hợp lệ".to_string());
    }

    let data_dir = resolve_app_data_dir();
    let backup_dir = data_dir.join("backups");
    let canon_dir = std::fs::canonicalize(&backup_dir)
        .map_err(|_| "Thư mục sao lưu không tồn tại".to_string())?;
    let src = backup_dir.join(&filename);
    let canon_src = std::fs::canonicalize(&src)
        .map_err(|_| "Không tìm thấy tệp sao lưu".to_string())?;
    if !canon_src.starts_with(&canon_dir) {
        return Err("Đường dẫn sao lưu nằm ngoài thư mục hợp lệ".to_string());
    }

    // 2. Stage backup into a temp copy, verify PRAGMA integrity_check AND run forward migrations
    //    so restoring older schema backups (e.g., pre_migration_v1.db) never downgrades the app!
    let now = now_epoch_secs();
    let staging_path = backup_dir.join(format!("restore_staging.{}.{}.tmp", std::process::id(), now));
    let _ = std::fs::remove_file(&staging_path);
    std::fs::copy(&canon_src, &staging_path)
        .map_err(|e| format!("Không thể tạo bản tạm kiểm định: {e}"))?;

    let restore_res = (|| -> Result<AppSettings, String> {
        let staging_conn =
            Connection::open(&staging_path).map_err(|e| format!("Tệp sao lưu hỏng: {e}"))?;
        let check: String = staging_conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .map_err(|e| format!("Kiểm tra toàn vẹn thất bại: {e}"))?;
        if check != "ok" {
            return Err(format!("Tệp sao lưu không toàn vẹn: {check}"));
        }
        run_migrations(&staging_conn)
            .map_err(|e| format!("Không thể nâng cấp lược đồ của bản sao lưu: {e}"))?;

        // 3. Create safety pre-restore snapshot, then restore atomically using SQLite's online
        //    Backup API directly into the live connection (zero file-handle swap, zero tmp_mem bricking!)
        let mut db = state.db.lock().expect("db lock");
        let _ = create_snapshot_backup(
            db.conn(),
            &backup_dir,
            "pre_restore",
            &format!("{}_{:010}", epoch_to_ymd(now), now.max(0)),
            MAX_ROLLING_BACKUPS,
        );

        {
            let backup = rusqlite::backup::Backup::new(&staging_conn, db.conn_mut())
                .map_err(|e| format!("Khởi tạo SQLite online restore thất bại: {e}"))?;
            backup
                .run_to_completion(100, std::time::Duration::from_millis(5), None)
                .map_err(|e| format!("Khôi phục dữ liệu SQLite thất bại: {e}"))?;
        }
        db.conn()
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(|e| e.to_string())?;
        let settings = load_settings(db.conn()).map_err(|e| e.to_string())?;
        Ok(settings)
    })();

    let _ = std::fs::remove_file(&staging_path);
    let _ = std::fs::remove_file(format!("{}-wal", staging_path.display()));
    let _ = std::fs::remove_file(format!("{}-shm", staging_path.display()));

    let reloaded_settings = restore_res?;

    // 4. Re-sync settings, reset stale runtime history/review session, and re-register hotkeys
    let hotkey_report = register_global_hotkeys(&app, &reloaded_settings);
    {
        *state.settings.lock().expect("settings lock") = reloaded_settings;
        let mut rt = state.runtime.lock().expect("runtime lock");
        let _ = rt.close_review_session(false);
        rt.word_history.clear();
        rt.word_history_pos = 0;
        rt.hotkey_warnings = hotkey_report.warnings;
    }
    refresh_word_for_active_mode(&state);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn get_autostart_status_cmd(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn set_autostart_enabled_cmd(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let mgr = app.autolaunch();
    if enabled {
        mgr.enable().map_err(|e| e.to_string())?;
    } else {
        mgr.disable().map_err(|e| e.to_string())?;
    }
    let now_on = mgr.is_enabled().unwrap_or(enabled);
    crate::tray::set_autostart_cached(now_on);
    let _ = sync_windows_and_broadcast(&app);
    Ok(now_on)
}

#[tauri::command]
pub async fn install_piper_voice_cmd(
    app: AppHandle,
    accent: Accent,
) -> Result<String, String> {
    let data_dir = resolve_app_data_dir();
    let msg = install_piper_voice_pack(&app, &data_dir, accent).await?;
    let _ = sync_windows_and_broadcast(&app);
    Ok(msg)
}

#[tauri::command]
pub fn get_data_licenses_cmd() -> String {
    DATA_LICENSES_MD.to_string()
}
