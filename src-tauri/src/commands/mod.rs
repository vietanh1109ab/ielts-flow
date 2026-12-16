use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::Connection;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::audio::{Accent, AudioPlayResponse, AudioService};
use crate::db::pack_repo::{
    import_custom_pack, list_packs, set_pack_enabled, sync_builtin_stage_packs,
    CustomPackWordInput, VocabPackDto,
};
use crate::db::settings_repo::{save_settings, toggle_word_favorite};
use crate::db::Database;
use crate::learning::fsrs_engine::infer_implicit_rating;
use crate::learning::modes::LearningModeConfig;
use crate::learning::scheduler::{
    get_daily_stats, load_word_card_by_id, mark_fast_track_verify, mark_needs_learning,
    pick_next_ambient_word, pick_review_target_with_distractors, record_active_review,
    record_passive_exposure_gated, total_word_count,
};
use crate::overlay::config::{
    AppSettings, FrameTheme, LearningSummaryDto, ReviewOptionDto, ReviewPreviewDto, UiSyncPayload,
    VocabDisplayMode, WordCardDto,
};
use crate::overlay::geometry::{
    apply_bottom_right_resize, clamp_logical_size, compute_clamped_rect, rect_to_placement_offset,
    PhysicalRect,
};
use crate::overlay::state::OverlayRuntimeState;
use crate::windows_native::monitors::enumerate_monitors;
use crate::windows_native::overlay_style::{
    apply_overlay_window_styles, apply_physical_rect, hide_overlay, set_click_through,
    show_without_focus,
};

pub const STATE_SYNC_EVENT: &str = "ieltsflow://state-sync";
pub const VOCAB_WINDOW_LABEL: &str = "vocab-overlay";
pub const REVIEW_WINDOW_LABEL: &str = "review-overlay";

/// Strict global lock acquisition order to eliminate deadlocks:
/// `settings` -> `runtime` -> `db`.
/// (`audio` is lock-free via internal channel.)
pub struct ManagedAppState {
    pub settings: Mutex<AppSettings>,
    pub runtime: Mutex<OverlayRuntimeState>,
    pub db: Mutex<Database>,
    pub audio: AudioService,
}

pub fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn fallback_word_card() -> WordCardDto {
    WordCardDto {
        id: 1,
        lemma: "Significant".to_string(),
        pos: "adj".to_string(),
        item_type: "word".to_string(),
        ipa_uk: "/sɪɡˈnɪf.ɪ.kənt/".to_string(),
        ipa_us: "/sɪɡˈnɪf.ə.kənt/".to_string(),
        meaning_vi: "Đáng kể, quan trọng".to_string(),
        example_en: "A significant improvement.".to_string(),
        collocation: "significant impact".to_string(),
        stage: "intermediate".to_string(),
        cefr_ref: "B2".to_string(),
        topic: "Science".to_string(),
        is_favorite: false,
        status: "learning".to_string(),
    }
}

pub fn build_review_preview_from_db(
    conn: &Connection,
    mode: &LearningModeConfig,
    review_step: usize,
    now_epoch: i64,
) -> ReviewPreviewDto {
    let (target, distractors) = pick_review_target_with_distractors(conn, mode, review_step, now_epoch)
        .ok()
        .flatten()
        .unwrap_or_else(|| {
            (
                fallback_word_card(),
                vec![
                    "Thay thế, đổi mới".to_string(),
                    "Phát triển mở rộng".to_string(),
                ],
            )
        });

    let correct_slot = ((target.id.unsigned_abs() as usize) + review_step) % 3;
    let mut options = Vec::with_capacity(3);
    let mut d_idx = 0usize;
    for slot in 0..3 {
        if slot == correct_slot {
            options.push(ReviewOptionDto {
                index: slot,
                label: target.meaning_vi.clone(),
                is_correct: true,
            });
        } else {
            let label = distractors
                .get(d_idx)
                .cloned()
                .unwrap_or_else(|| "Thay thế".to_string());
            d_idx += 1;
            options.push(ReviewOptionDto {
                index: slot,
                label,
                is_correct: false,
            });
        }
    }

    let prompt = if target.item_type == "word" {
        format!("{} nghĩa là gì?", target.lemma)
    } else {
        format!("Cụm \"{}\" nghĩa là gì?", target.lemma)
    };
    let question_type_label = if target.status == "fast_track_verify" {
        "VERIFY · Xác nhận đã biết".to_string()
    } else if target.item_type != "word" {
        "QUICK CHECK · Phrase".to_string()
    } else {
        "QUICK CHECK · Meaning".to_string()
    };

    ReviewPreviewDto {
        word_id: target.id,
        prompt,
        question_type_label,
        options,
        example_en: target.example_en,
    }
}

fn empty_deck_placeholder_card() -> WordCardDto {
    WordCardDto {
        id: 0,
        lemma: "Chưa bật gói từ".to_string(),
        pos: "info".to_string(),
        item_type: "word".to_string(),
        ipa_uk: "/—/".to_string(),
        ipa_us: "/—/".to_string(),
        meaning_vi: "Mở System Tray -> Chế độ học để bật lại lộ trình".to_string(),
        example_en: "Enable at least one stage or vocabulary pack to continue.".to_string(),
        collocation: "".to_string(),
        stage: "foundation".to_string(),
        cefr_ref: "—".to_string(),
        topic: "Daily Life".to_string(),
        is_favorite: false,
        status: "unseen".to_string(),
    }
}

pub fn build_sync_payload(managed: &ManagedAppState) -> UiSyncPayload {
    build_sync_payload_with_review_flag(managed).0
}

fn build_sync_payload_with_review_flag(managed: &ManagedAppState) -> (UiSyncPayload, bool) {
    // Strict lock order: settings -> runtime -> db (each released before next)
    let settings = managed.settings.lock().expect("settings lock").clone();
    let runtime = managed.runtime.lock().expect("runtime lock").clone();
    let now = now_epoch_secs();

    let (current_word, review_preview, stats, total_deck_size) = {
        let db = managed.db.lock().expect("db lock");
        let conn = db.conn();

        let word = if runtime.current_word_id == 0 {
            empty_deck_placeholder_card()
        } else {
            load_word_card_by_id(conn, runtime.current_word_id)
                .ok()
                .flatten()
                .or_else(|| {
                    pick_next_ambient_word(
                        conn,
                        &settings.learning_mode,
                        runtime.rotation_step,
                        &[],
                        now,
                    )
                    .ok()
                    .flatten()
                })
                .unwrap_or_else(fallback_word_card)
        };

        let preview =
            build_review_preview_from_db(conn, &settings.learning_mode, runtime.review_word_index, now);
        let daily = get_daily_stats(conn, &settings.learning_mode, now).unwrap_or(
            crate::learning::scheduler::DailyLearningStats {
                new_words_today: 0,
                effective_new_cap: settings.learning_mode.base_daily_new_limit(),
                due_reviews_count: 0,
                reviews_completed_today: 0,
                mastered_total: 0,
            },
        );
        let deck_size = total_word_count(conn).unwrap_or(0);
        (word, preview, daily, deck_size)
    };

    let (daily_progress_count, daily_progress_target) = if stats.effective_new_cap > 0 {
        (
            stats.new_words_today.min(stats.effective_new_cap),
            stats.effective_new_cap,
        )
    } else {
        let target = (stats.reviews_completed_today + stats.due_reviews_count).max(1);
        (stats.reviews_completed_today.min(target), target)
    };

    let learning_summary = LearningSummaryDto {
        total_deck_size,
        new_words_today: stats.new_words_today,
        effective_new_cap: stats.effective_new_cap,
        due_reviews_count: stats.due_reviews_count,
        reviews_completed_today: stats.reviews_completed_today,
        mastered_total: stats.mastered_total,
        audio_status: managed.audio.capability_status(),
    };

    (
        UiSyncPayload {
            settings,
            interactive_mode: runtime.interactive_mode,
            temporarily_hidden: runtime.temporarily_hidden,
            current_word,
            daily_progress_count,
            daily_progress_target,
            review_preview,
            learning_summary,
            hotkey_warnings: runtime.hotkey_warnings,
        },
        runtime.review_visible,
    )
}

/// Records passive exposure (when dwell >= `min_dwell_secs`) and rotates to the next scheduled
/// word/phrase respecting Backlog Protection, ContentFocusMode, and 15-minute cooldown.
pub fn advance_ambient_word_scheduled(managed: &ManagedAppState, min_dwell_secs: i64) {
    let mode = managed
        .settings
        .lock()
        .expect("settings lock")
        .learning_mode
        .clone();
    let (outgoing_id, shown_epoch, rotation_step, recent_ids) = {
        let rt = managed.runtime.lock().expect("runtime lock");
        (
            rt.current_word_id,
            rt.current_word_shown_epoch,
            rt.rotation_step,
            rt.recent_word_ids(12),
        )
    };

    let now = now_epoch_secs();
    let next_word = {
        let db = managed.db.lock().expect("db lock");
        let elapsed_secs = if shown_epoch > 0 {
            (now - shown_epoch).max(0)
        } else {
            0
        };
        if outgoing_id > 0 && elapsed_secs >= min_dwell_secs {
            let active_ms = elapsed_secs.min(180) * 1000;
            let allow_new = get_daily_stats(db.conn(), &mode, now)
                .map(|s| s.new_words_today < s.effective_new_cap)
                .unwrap_or(false);
            let _ = record_passive_exposure_gated(db.conn(), outgoing_id, active_ms, allow_new, now);
        }
        pick_next_ambient_word(db.conn(), &mode, rotation_step.wrapping_add(1), &recent_ids, now)
            .ok()
            .flatten()
    };

    let mut rt = managed.runtime.lock().expect("runtime lock");
    if let Some(word) = next_word {
        rt.push_next_word(word.id, now);
    } else {
        rt.current_word_id = 0;
        rt.current_word_shown_epoch = now;
    }
}

/// Picks a fresh matching ambient item immediately after a user changes Learning Mode or Packs.
pub fn refresh_word_for_active_mode(managed: &ManagedAppState) {
    let mode = managed
        .settings
        .lock()
        .expect("settings lock")
        .learning_mode
        .clone();
    let (current_id, rotation_step) = {
        let rt = managed.runtime.lock().expect("runtime lock");
        (rt.current_word_id, rt.rotation_step)
    };

    let now = now_epoch_secs();
    let next_word = {
        let db = managed.db.lock().expect("db lock");
        pick_next_ambient_word(db.conn(), &mode, rotation_step, &[], now)
            .ok()
            .flatten()
    };

    let mut rt = managed.runtime.lock().expect("runtime lock");
    if let Some(word) = next_word {
        if word.id != current_id {
            rt.push_next_word(word.id, now);
        } else {
            rt.current_word_shown_epoch = now;
        }
    } else {
        rt.current_word_id = 0;
        rt.current_word_shown_epoch = now;
    }
}

/// Computes target rects & broadcasts state, marshaling all Win32/WebView2 operations onto the
/// main GUI thread (`run_on_main_thread`) to prevent cross-thread Win32/WebView2 races.
pub fn sync_windows_and_broadcast(app: &AppHandle) -> UiSyncPayload {
    let managed = app.state::<ManagedAppState>();
    let (payload, review_flag) = build_sync_payload_with_review_flag(&managed);
    let monitors = enumerate_monitors();

    let vocab_rect = compute_clamped_rect(&payload.settings.vocab_overlay, &monitors);
    let review_rect = compute_clamped_rect(&payload.settings.review_overlay, &monitors);
    let vocab_visible = payload.settings.vocab_overlay.visible && !payload.temporarily_hidden;
    let review_visible = review_flag && !payload.temporarily_hidden;
    let interactive_mode = payload.interactive_mode;
    let review_width = payload.settings.review_overlay.width;
    let review_height = payload.settings.review_overlay.height;

    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Sync Vocab Overlay
        if let Some(win) = app_for_main.get_webview_window(VOCAB_WINDOW_LABEL) {
            let click_through = !interactive_mode;
            let _ = apply_physical_rect(&win, vocab_rect);
            let _ = set_click_through(&win, click_through);
            if vocab_visible {
                let _ = show_without_focus(&win, click_through);
            } else {
                let _ = hide_overlay(&win);
            }
        }

        // Sync Review Overlay (Lazy-create on demand, destroy on hide to conserve WebView2 RAM)
        if review_visible {
            let review_win = match app_for_main.get_webview_window(REVIEW_WINDOW_LABEL) {
                Some(existing) => Some(existing),
                None => WebviewWindowBuilder::new(
                    &app_for_main,
                    REVIEW_WINDOW_LABEL,
                    WebviewUrl::App("review-overlay.html".into()),
                )
                .title("IELTS Flow Review")
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .focused(false)
                .focusable(false)
                .visible(false)
                .inner_size(review_width, review_height)
                .build()
                .ok()
                .map(|w| {
                    let _ = apply_overlay_window_styles(&w);
                    w
                }),
            };

            if let Some(win) = review_win {
                let _ = apply_physical_rect(&win, review_rect);
                let _ = set_click_through(&win, false);
                let _ = show_without_focus(&win, false);
            }
        } else if let Some(win) = app_for_main.get_webview_window(REVIEW_WINDOW_LABEL) {
            let _ = win.destroy();
        }
    });

    let _ = app.emit(STATE_SYNC_EVENT, &payload);
    payload
}

pub fn persist_current_settings(managed: &ManagedAppState) -> Result<(), String> {
    let settings = managed.settings.lock().expect("settings lock").clone();
    let db = managed.db.lock().expect("db lock");
    save_settings(db.conn(), &settings).map_err(|e| e.to_string())
}

fn spawn_interactive_deadline(app: &AppHandle, gen_token: u64, timeout_sec: u32) {
    if timeout_sec == 0 {
        return;
    }
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(timeout_sec as u64)).await;
        let should_sync = {
            let managed = app_clone.state::<ManagedAppState>();
            let mut rt = managed.runtime.lock().expect("runtime lock");
            rt.expire_interactive_if_current(gen_token)
        };
        if should_sync {
            let _ = sync_windows_and_broadcast(&app_clone);
        }
    });
}

/// Resets the Interactive Mode inactivity timer whenever the user interacts with an overlay control.
pub fn refresh_interactive_deadline(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let timeout_sec = managed
        .settings
        .lock()
        .expect("settings lock")
        .interactive_timeout_sec;
    let next_gen = managed
        .runtime
        .lock()
        .expect("runtime lock")
        .refresh_interactive_generation();

    if let Some(gen_token) = next_gen {
        spawn_interactive_deadline(app, gen_token, timeout_sec);
    }
}

pub fn trigger_toggle_interactive(app: &AppHandle) -> UiSyncPayload {
    // Strict lock order: read settings BEFORE locking runtime
    let (is_on, gen_token, timeout_sec) = {
        let managed = app.state::<ManagedAppState>();
        let timeout = managed
            .settings
            .lock()
            .expect("settings lock")
            .interactive_timeout_sec;
        let mut rt = managed.runtime.lock().expect("runtime lock");
        let (on, gen_token) = rt.toggle_interactive();
        (on, gen_token, timeout)
    };

    let payload = sync_windows_and_broadcast(app);
    if is_on {
        spawn_interactive_deadline(app, gen_token, timeout_sec);
    }
    payload
}

pub fn trigger_temporary_hide(app: &AppHandle, minutes: Option<u32>) -> UiSyncPayload {
    let (gen_token, duration_sec) = {
        let managed = app.state::<ManagedAppState>();
        let mut rt = managed.runtime.lock().expect("runtime lock");
        let dur = minutes.map(|m| (m as i64) * 60);
        let token = rt.start_temporary_hide(dur, now_epoch_secs());
        (token, dur)
    };

    let payload = sync_windows_and_broadcast(app);

    if let Some(secs) = duration_sec {
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(secs.max(1) as u64)).await;
            let should_sync = {
                let managed = app_clone.state::<ManagedAppState>();
                let mut rt = managed.runtime.lock().expect("runtime lock");
                rt.restore_if_hide_generation_matches(gen_token, now_epoch_secs())
            };
            if should_sync {
                let _ = sync_windows_and_broadcast(&app_clone);
            }
        });
    }

    payload
}

pub fn trigger_toggle_quick_hide(app: &AppHandle) -> UiSyncPayload {
    let currently_hidden = {
        let managed = app.state::<ManagedAppState>();
        let hidden = managed
            .runtime
            .lock()
            .expect("runtime lock")
            .temporarily_hidden;
        hidden
    };

    if currently_hidden {
        let managed = app.state::<ManagedAppState>();
        managed
            .runtime
            .lock()
            .expect("runtime lock")
            .restore_from_hide(now_epoch_secs());
        sync_windows_and_broadcast(app)
    } else {
        trigger_temporary_hide(app, None)
    }
}

/// Pure lock-safe resize core extracted for direct unit testing (prevents self-deadlock).
pub fn apply_resize_overlay_inner(
    managed: &ManagedAppState,
    label: &str,
    delta_width: f64,
    delta_height: f64,
) -> (bool, UiSyncPayload) {
    let is_vocab = match label {
        VOCAB_WINDOW_LABEL => true,
        REVIEW_WINDOW_LABEL => false,
        _ => return (false, build_sync_payload(managed)),
    };

    let resized = {
        let mut settings = managed.settings.lock().expect("settings lock");
        let rt = managed.runtime.lock().expect("runtime lock");
        if !rt.can_move_or_resize(is_vocab, &settings) {
            false
        } else {
            let target = if is_vocab {
                &mut settings.vocab_overlay
            } else {
                &mut settings.review_overlay
            };
            apply_bottom_right_resize(target, delta_width, delta_height);
            true
        }
    };

    let payload = build_sync_payload(managed);
    (resized, payload)
}

#[tauri::command]
pub fn get_bootstrap_state(state: State<'_, ManagedAppState>) -> UiSyncPayload {
    build_sync_payload(&state)
}

#[tauri::command]
pub fn set_frame_theme(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    theme: FrameTheme,
) -> Result<UiSyncPayload, String> {
    {
        let mut settings = state.settings.lock().expect("settings lock");
        settings.theme = theme;
        let (vw, vh) = settings.vocab_mode.recommended_logical_size(theme);
        settings.vocab_overlay.width = vw;
        settings.vocab_overlay.height = vh;
        let (rw, rh) = theme.recommended_review_size();
        settings.review_overlay.width = rw;
        settings.review_overlay.height = rh;
    }
    persist_current_settings(&state)?;
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn set_vocab_mode(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    mode: VocabDisplayMode,
) -> Result<UiSyncPayload, String> {
    {
        let mut settings = state.settings.lock().expect("settings lock");
        settings.vocab_mode = mode;
        let (vw, vh) = mode.recommended_logical_size(settings.theme);
        settings.vocab_overlay.width = vw;
        settings.vocab_overlay.height = vh;
    }
    persist_current_settings(&state)?;
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn set_learning_mode(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    mode: LearningModeConfig,
) -> Result<UiSyncPayload, String> {
    let stages = mode.active_stages.clone();
    {
        let mut settings = state.settings.lock().expect("settings lock");
        settings.learning_mode = mode;
    }
    {
        let db = state.db.lock().expect("db lock");
        sync_builtin_stage_packs(db.conn(), &stages).map_err(|e| e.to_string())?;
    }
    persist_current_settings(&state)?;
    refresh_word_for_active_mode(&state);
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn play_word_audio(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    text: String,
    accent: Accent,
) -> AudioPlayResponse {
    refresh_interactive_deadline(&app);
    state.audio.play_async(text, accent)
}

#[tauri::command]
pub fn list_vocab_packs(state: State<'_, ManagedAppState>) -> Result<Vec<VocabPackDto>, String> {
    let db = state.db.lock().expect("db lock");
    list_packs(db.conn()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_vocab_pack(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    slug: String,
    enabled: bool,
) -> Result<UiSyncPayload, String> {
    {
        let db = state.db.lock().expect("db lock");
        set_pack_enabled(db.conn(), &slug, enabled).map_err(|e| e.to_string())?;
    }
    refresh_word_for_active_mode(&state);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn import_custom_vocab_pack(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    slug: String,
    name: String,
    description: String,
    items: Vec<CustomPackWordInput>,
) -> Result<usize, String> {
    let count = {
        let db = state.db.lock().expect("db lock");
        import_custom_pack(db.conn(), &slug, &name, &description, &items)
            .map_err(|e| e.to_string())?
    };
    let _ = sync_windows_and_broadcast(&app);
    Ok(count)
}

#[tauri::command]
pub fn toggle_interactive_mode(app: AppHandle) -> UiSyncPayload {
    trigger_toggle_interactive(&app)
}

#[tauri::command]
pub fn temporary_hide_overlays(app: AppHandle, minutes: Option<u32>) -> UiSyncPayload {
    trigger_temporary_hide(&app, minutes)
}

#[tauri::command]
pub fn restore_overlays(app: AppHandle, state: State<'_, ManagedAppState>) -> UiSyncPayload {
    state
        .runtime
        .lock()
        .expect("runtime lock")
        .restore_from_hide(now_epoch_secs());
    sync_windows_and_broadcast(&app)
}

#[tauri::command]
pub fn toggle_position_lock(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    label: String,
) -> Result<UiSyncPayload, String> {
    {
        let mut settings = state.settings.lock().expect("settings lock");
        if label == VOCAB_WINDOW_LABEL {
            settings.vocab_overlay.position_locked = !settings.vocab_overlay.position_locked;
        } else if label == REVIEW_WINDOW_LABEL {
            settings.review_overlay.position_locked = !settings.review_overlay.position_locked;
        }
    }
    persist_current_settings(&state)?;
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn save_overlay_rect(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    label: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let is_vocab = match label.as_str() {
        VOCAB_WINDOW_LABEL => true,
        REVIEW_WINDOW_LABEL => false,
        _ => return Ok(()),
    };

    let monitors = enumerate_monitors();
    let cx = x + (width as i32) / 2;
    let cy = y + (height as i32) / 2;
    let mon = monitors
        .iter()
        .find(|m| cx >= m.left && cx <= m.right && cy >= m.top && cy <= m.bottom)
        .or_else(|| monitors.iter().find(|m| m.is_primary))
        .unwrap_or(&monitors[0]);

    {
        let mut settings = state.settings.lock().expect("settings lock");
        let rt = state.runtime.lock().expect("runtime lock");
        if !rt.can_move_or_resize(is_vocab, &settings) {
            return Ok(());
        }
        let target = if is_vocab {
            &mut settings.vocab_overlay
        } else {
            &mut settings.review_overlay
        };
        let rect = PhysicalRect {
            x,
            y,
            width,
            height,
        };
        let (ox, oy) = rect_to_placement_offset(rect, mon, target.anchor);
        target.monitor_id = Some(mon.id.clone());
        target.offset_x = ox;
        target.offset_y = oy;
        let (lw, lh) = clamp_logical_size(
            (width as f64) / mon.scale_factor,
            (height as f64) / mon.scale_factor,
        );
        target.width = lw;
        target.height = lh;
    }

    refresh_interactive_deadline(&app);
    persist_current_settings(&state)
}

#[tauri::command]
pub fn resize_overlay_by(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    label: String,
    delta_width: f64,
    delta_height: f64,
) -> Result<UiSyncPayload, String> {
    let (resized, payload) =
        apply_resize_overlay_inner(&state, &label, delta_width, delta_height);
    if !resized {
        return Ok(payload);
    }
    persist_current_settings(&state)?;
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn vocab_navigate(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    delta: i32,
) -> UiSyncPayload {
    let now = now_epoch_secs();
    if delta < 0 {
        let mut rt = state.runtime.lock().expect("runtime lock");
        let _ = rt.step_history_back(now);
    } else {
        let stepped_cached = {
            let mut rt = state.runtime.lock().expect("runtime lock");
            rt.step_history_forward_cached(now)
        };
        if !stepped_cached {
            // Require >= 3 seconds dwell before counting manual skip as passive exposure
            advance_ambient_word_scheduled(&state, 3);
        }
    }
    refresh_interactive_deadline(&app);
    sync_windows_and_broadcast(&app)
}

#[tauri::command]
pub fn vocab_toggle_favorite(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
) -> Result<UiSyncPayload, String> {
    {
        let db = state.db.lock().expect("db lock");
        let _ = toggle_word_favorite(db.conn(), word_id).map_err(|e| e.to_string())?;
    }
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn vocab_mark_status(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
    status: String,
) -> Result<UiSyncPayload, String> {
    let now = now_epoch_secs();
    {
        let db = state.db.lock().expect("db lock");
        if status == "known" {
            mark_fast_track_verify(db.conn(), word_id, now).map_err(|e| e.to_string())?;
        } else {
            mark_needs_learning(db.conn(), word_id, now).map_err(|e| e.to_string())?;
        }
    }
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn dismiss_review_preview(app: AppHandle, state: State<'_, ManagedAppState>) -> UiSyncPayload {
    {
        let mut rt = state.runtime.lock().expect("runtime lock");
        rt.review_visible = false;
    }
    sync_windows_and_broadcast(&app)
}

#[tauri::command]
pub fn submit_review_preview_answer(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
    is_correct: bool,
    response_ms: Option<u32>,
) -> Result<UiSyncPayload, String> {
    let now = now_epoch_secs();
    let latency = response_ms.unwrap_or(3500).clamp(200, 60_000);
    // Tier 0 (EN->VI MCQ) caps speed at Good; slow responses (>6.5s) rate Hard; wrong rates Again
    let rating = infer_implicit_rating(is_correct, false, latency, 0);
    {
        let db = state.db.lock().expect("db lock");
        record_active_review(
            db.conn(),
            word_id,
            "en_to_vi",
            "review_overlay",
            rating,
            latency as i64,
            false,
            now,
        )
        .map_err(|e| e.to_string())?;
    }
    {
        let mut rt = state.runtime.lock().expect("runtime lock");
        rt.review_visible = false;
        rt.review_word_index = rt.review_word_index.wrapping_add(1);
    }
    Ok(sync_windows_and_broadcast(&app))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::run_migrations;
    use rusqlite::Connection;

    fn test_managed_state() -> ManagedAppState {
        let conn = Connection::open_in_memory().expect("in-memory db");
        run_migrations(&conn).expect("migrations");
        let db = Database::from_connection(conn);
        let temp_audio_dir =
            std::env::temp_dir().join(format!("ielts_cmd_test_audio_{}", std::process::id()));
        ManagedAppState {
            settings: Mutex::new(AppSettings::default()),
            runtime: Mutex::new(OverlayRuntimeState::new()),
            db: Mutex::new(db),
            audio: AudioService::new(&temp_audio_dir),
        }
    }

    #[test]
    fn test_resize_overlay_locked_or_non_interactive_does_not_deadlock() {
        let managed = test_managed_state();
        let (resized, payload) =
            apply_resize_overlay_inner(&managed, VOCAB_WINDOW_LABEL, 20.0, 20.0);
        assert!(!resized);
        assert_eq!(
            payload.settings.vocab_overlay.width,
            AppSettings::default().vocab_overlay.width
        );

        {
            let mut settings = managed.settings.lock().unwrap();
            let mut rt = managed.runtime.lock().unwrap();
            rt.toggle_interactive();
            settings.vocab_overlay.position_locked = true;
        }
        let (resized2, _payload2) =
            apply_resize_overlay_inner(&managed, VOCAB_WINDOW_LABEL, 20.0, 20.0);
        assert!(!resized2);
    }

    #[test]
    fn test_review_preview_distributes_correct_option_across_slots() {
        let managed = test_managed_state();
        let db = managed.db.lock().unwrap();
        let mode = LearningModeConfig::default();
        let mut seen_correct_slots = std::collections::HashSet::new();
        for step in 0..6 {
            let preview = build_review_preview_from_db(db.conn(), &mode, step, 1_765_000_000);
            assert_eq!(preview.options.len(), 3);
            let correct_opt = preview
                .options
                .iter()
                .find(|o| o.is_correct)
                .expect("one correct option");
            seen_correct_slots.insert(correct_opt.index);
        }
        assert!(seen_correct_slots.len() >= 2);
    }
}
