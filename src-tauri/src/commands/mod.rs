pub mod control_center;
pub mod phase5;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::ai::has_api_key_secure;
use crate::audio::{Accent, AudioPlayResponse, AudioService};
use crate::db::pack_repo::{
    import_custom_pack, list_packs, query_eligible_word_ids, set_pack_enabled,
    sync_builtin_stage_packs, CustomPackWordInput, VocabPackDto,
};
use crate::db::settings_repo::{save_settings, toggle_word_favorite};
use crate::db::Database;
use crate::hotkeys::{
    sync_ephemeral_review_hotkeys, ReviewHotkeyActionPayload, REVIEW_HOTKEY_ACTION_EVENT,
};
use crate::learning::fsrs_engine::{infer_implicit_rating, FsrsRating};
use crate::learning::modes::LearningModeConfig;
use crate::learning::question_engine::{
    build_adaptive_review_question, generate_question_for_word, grade_typing_answer, QuestionType,
    ReviewQuestionDto,
};
use crate::learning::scheduler::{
    get_daily_stats, load_word_card_by_id, mark_fast_track_verify, mark_needs_learning,
    pick_next_ambient_word, record_active_review, record_passive_exposure_gated, total_word_count,
};
use crate::overlay::config::{
    AppSettings, DisplayLayout, FrameTheme, LearningSummaryDto, UiSyncPayload, VocabDisplayMode,
    WordCardDto,
};
use crate::overlay::geometry::{
    apply_bottom_right_resize, clamp_logical_size, compute_layout_rect,
    effective_region_work_area, is_target_monitor_disconnected, rect_to_placement_offset,
    PhysicalRect,
};
use crate::overlay::state::OverlayRuntimeState;
use crate::tray::sync_tray_checkmarks;
use crate::windows_native::monitors::{enumerate_monitors, monitor_id_for_point};
use crate::windows_native::overlay_style::{
    apply_physical_rect, clear_typing_focus_flag, enter_opt_in_typing_focus,
    exit_opt_in_typing_focus, hide_overlay, set_click_through, show_without_focus,
};

pub const STATE_SYNC_EVENT: &str = "ieltsflow://state-sync";
pub const VOCAB_WINDOW_LABEL: &str = "vocab-overlay";
pub const REVIEW_WINDOW_LABEL: &str = "review-overlay";
const REVIEW_FEEDBACK_HOLD_CORRECT_MS: u64 = 1100;
const REVIEW_FEEDBACK_HOLD_WRONG_MS: u64 = 2400;
static VOCAB_CURRENTLY_HIDDEN: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewSubmissionResult {
    pub accepted: bool,
    pub is_correct: bool,
    pub rating: u8,
    pub feedback_message: String,
}

/// Strict global lock acquisition order to eliminate deadlocks:
/// `settings` -> `runtime` -> `db`.
/// (`audio` is lock-free via internal bounded channel.)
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
        example_vi: "Một sự cải thiện đáng kể.".to_string(),
        collocation: "significant impact".to_string(),
        stage: "intermediate".to_string(),
        cefr_ref: "B2".to_string(),
        topic: "Science".to_string(),
        is_favorite: false,
        status: "learning".to_string(),
        quiz_correct_count: 0,
    }
}

fn idle_review_placeholder() -> ReviewQuestionDto {
    let fb = fallback_word_card();
    ReviewQuestionDto {
        word_id: 0,
        question_type: QuestionType::EnToVi,
        question_tier: 0,
        question_type_label: "ACTIVE RECALL · ANH → VIỆT".to_string(),
        prompt: format!("\"{}\" nghĩa là gì?", fb.lemma),
        prompt_sub: Some(format!("{} · {}", fb.pos, fb.ipa_uk)),
        options: vec![
            crate::overlay::config::ReviewOptionDto {
                index: 0,
                label: fb.meaning_vi.clone(),
                is_correct: true,
            },
            crate::overlay::config::ReviewOptionDto {
                index: 1,
                label: "Thay thế tạm thời".to_string(),
                is_correct: false,
            },
            crate::overlay::config::ReviewOptionDto {
                index: 2,
                label: "Khởi nguồn phát triển".to_string(),
                is_correct: false,
            },
        ],
        example_en: fb.example_en,
        example_vi: fb.example_vi,
        lemma: fb.lemma,
        pos: fb.pos,
        item_type: fb.item_type,
        ipa_uk: fb.ipa_uk,
        meaning_vi: fb.meaning_vi,
        collocation: fb.collocation,
        hint_text: None,
        masked_hint: None,
        expected_answer: None,
        auto_play_audio: false,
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
        example_vi: "Hãy bật ít nhất một giai đoạn hoặc gói từ vựng để tiếp tục.".to_string(),
        collocation: "".to_string(),
        stage: "foundation".to_string(),
        cefr_ref: "—".to_string(),
        topic: "Daily Life".to_string(),
        is_favorite: false,
        status: "unseen".to_string(),
        quiz_correct_count: 0,
    }
}

pub fn build_review_question_from_db(
    conn: &Connection,
    mode: &LearningModeConfig,
    review_step: usize,
    forced_type: Option<QuestionType>,
    manual_trigger: bool,
    now_epoch: i64,
) -> Option<ReviewQuestionDto> {
    let found = build_adaptive_review_question(
        conn,
        mode,
        review_step,
        forced_type,
        manual_trigger,
        now_epoch,
    )
    .ok()
    .flatten();
    if found.is_some() {
        return found;
    }
    if manual_trigger {
        let fb = fallback_word_card();
        let qt = forced_type.unwrap_or(QuestionType::EnToVi);
        return generate_question_for_word(conn, &fb, qt, review_step).ok();
    }
    None
}

struct SyncSnapshot {
    payload: UiSyncPayload,
    review_visible: bool,
    review_feedback_pending: bool,
    active_review_type: Option<QuestionType>,
    smart_hide_vocab: bool,
}

pub fn build_sync_payload(managed: &ManagedAppState) -> UiSyncPayload {
    build_sync_snapshot(managed).payload
}

fn build_sync_snapshot(managed: &ManagedAppState) -> SyncSnapshot {
    // Strict lock order: settings -> runtime -> db (each released before next)
    let settings = managed.settings.lock().expect("settings lock").clone();
    let runtime = managed.runtime.lock().expect("runtime lock").clone();
    let now = now_epoch_secs();

    let (current_word, stats, total_deck_size) = {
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

        let daily = get_daily_stats(conn, &settings.learning_mode, now).unwrap_or(
            crate::learning::scheduler::DailyLearningStats {
                new_words_today: 0,
                effective_new_cap: settings.learning_mode.base_daily_new_limit(),
                due_reviews_count: 0,
                reviews_completed_today: 0,
                mastered_total: 0,
            },
        );
        let deck_size = query_eligible_word_ids(conn, &settings.learning_mode)
            .map(|v| v.len())
            .unwrap_or_else(|_| total_word_count(conn).unwrap_or(0));
        (word, daily, deck_size)
    };

    // Only emit the cached active question when review is open (avoids wasteful DB queries and close flashes!)
    let active_review_type = runtime
        .active_review_question
        .as_ref()
        .map(|q| q.question_type);
    let review_preview = runtime
        .active_review_question
        .unwrap_or_else(idle_review_placeholder);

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

    SyncSnapshot {
        payload: UiSyncPayload {
            settings,
            interactive_mode: runtime.interactive_mode,
            temporarily_hidden: runtime.temporarily_hidden,
            smart_hide_active: runtime.smart_hide_vocab || runtime.smart_hide_review,
            smart_hide_reason: runtime.smart_hide_reason.clone(),
            ai_key_configured: has_api_key_secure(),
            review_active: runtime.review_visible,
            typing_focus_active: runtime.typing_focus_active,
            current_word,
            daily_progress_count,
            daily_progress_target,
            review_preview,
            learning_summary,
            hotkey_warnings: runtime.hotkey_warnings,
        },
        review_visible: runtime.review_visible,
        review_feedback_pending: runtime.review_feedback_pending,
        active_review_type,
        smart_hide_vocab: runtime.smart_hide_vocab,
    }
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
    let rotation_step = managed
        .runtime
        .lock()
        .expect("runtime lock")
        .rotation_step;

    let now = now_epoch_secs();
    let next_word = {
        let db = managed.db.lock().expect("db lock");
        pick_next_ambient_word(db.conn(), &mode, rotation_step, &[], now)
            .ok()
            .flatten()
    };

    let mut rt = managed.runtime.lock().expect("runtime lock");
    if let Some(word) = next_word {
        // Clear stale history so narrowing CEFR (e.g. C2 -> B2) never lets "Trước" step back into excluded words!
        rt.word_history.clear();
        rt.word_history_pos = 0;
        rt.push_next_word(word.id, now);
    } else {
        rt.word_history.clear();
        rt.word_history_pos = 0;
        rt.current_word_id = 0;
        rt.current_word_shown_epoch = now;
    }
}

/// Automatically pronounces the newly displayed word when `auto_speak_on_word_change` is enabled
/// and the Vocabulary Overlay is actively visible (never speaks while hidden, Smart-Hidden, DND, or quizzing).
pub fn maybe_auto_speak_current_word(app: &AppHandle, prev_word_id: i64) {
    let managed = app.state::<ManagedAppState>();
    let now = now_epoch_secs();
    let (should_speak, accent, current_id) = {
        let s = managed.settings.lock().expect("settings lock");
        let rt = managed.runtime.lock().expect("runtime lock");
        let in_dnd = s.dnd_until_epoch.map(|u| now < u).unwrap_or(false);
        let ok = s.auto_speak_on_word_change
            && s.onboarding_completed_v2
            && s.vocab_overlay.visible
            && !rt.temporarily_hidden
            && !rt.smart_hide_vocab
            && !rt.review_visible
            && !in_dnd
            && rt.current_word_id > 0
            && rt.current_word_id != prev_word_id;
        (ok, s.auto_speak_accent, rt.current_word_id)
    };
    if !should_speak {
        return;
    }
    let lemma_opt = {
        let db = managed.db.lock().expect("db lock");
        load_word_card_by_id(db.conn(), current_id)
            .ok()
            .flatten()
            .map(|c| c.lemma)
    };
    if let Some(lemma) = lemma_opt {
        let _ = managed.audio.play_async(lemma, accent);
    }
}

/// Global replay hotkey (`Alt+3`) & Tray handler: speaks the currently displayed word immediately
/// without ever stealing keyboard focus from the user's active window.
pub fn trigger_replay_current_audio(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let accent = managed
        .settings
        .lock()
        .expect("settings lock")
        .auto_speak_accent;

    let (review_active, review_lemma_if_allowed, current_id) = {
        let rt = managed.runtime.lock().expect("runtime lock");
        if rt.review_visible {
            let allowed = rt.active_review_question.as_ref().and_then(|q| {
                let hides_answer = !rt.review_feedback_pending
                    && matches!(
                        q.question_type,
                        QuestionType::ViToEn
                            | QuestionType::SentenceCloze
                            | QuestionType::CollocationMatch
                    );
                if hides_answer {
                    None
                } else {
                    Some(q.lemma.clone())
                }
            });
            (true, allowed, rt.current_word_id)
        } else {
            (false, None, rt.current_word_id)
        }
    };

    if review_active {
        if let Some(text) = review_lemma_if_allowed {
            let _ = managed.audio.play_async(text, accent);
        }
        return;
    }

    if current_id > 0 {
        let lemma_opt = {
            let db = managed.db.lock().expect("db lock");
            load_word_card_by_id(db.conn(), current_id)
                .ok()
                .flatten()
                .map(|c| c.lemma)
        };
        if let Some(lemma) = lemma_opt {
            let _ = managed.audio.play_async(lemma, accent);
        }
    }
}

fn restore_typing_focus_on_main(app: &AppHandle, prev_hwnd: Option<isize>) {
    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Unified single-overlay architecture: typing focus lives inside VOCAB_WINDOW_LABEL
        let win = app_for_main.get_webview_window(VOCAB_WINDOW_LABEL);
        exit_opt_in_typing_focus(win.as_ref(), prev_hwnd);
    });
}

/// Computes target rect for the unified single overlay & broadcasts state, marshaling all
/// Win32/WebView2 & scoped ephemeral hotkey operations onto the main GUI thread.
pub fn sync_windows_and_broadcast(app: &AppHandle) -> UiSyncPayload {
    let managed = app.state::<ManagedAppState>();
    let snap = build_sync_snapshot(&managed);
    let mut payload = snap.payload;
    let monitors = enumerate_monitors();

    let onboarding_ready = payload.settings.onboarding_completed_v2;
    let review_session_open = snap.review_visible;
    let review_visible_now = onboarding_ready
        && review_session_open
        && !payload.temporarily_hidden
        && !snap.smart_hide_vocab;
    let vocab_visible = onboarding_ready
        && (payload.settings.vocab_overlay.visible || review_session_open)
        && !payload.temporarily_hidden
        && !snap.smart_hide_vocab;

    // Safe Unplug Fallback: if the user's pinned secondary monitor is disconnected, downgrade
    // in-memory layout to compact Widget on Full primary monitor (without overwriting their saved
    // dual-monitor config in SQLite so reconnecting restores CompanionPanel automatically!).
    let disconnected_fallback =
        is_target_monitor_disconnected(&payload.settings.vocab_overlay, &monitors);
    let effective_layout = if disconnected_fallback {
        DisplayLayout::Widget
    } else {
        payload.settings.display_layout
    };
    let effective_always_interactive = if disconnected_fallback {
        false
    } else {
        payload.settings.always_interactive
    };
    if disconnected_fallback {
        payload.settings.display_layout = DisplayLayout::Widget;
        payload.settings.always_interactive = false;
    }

    // While an in-place quiz is active in Widget mode, ensure comfortable min size without
    // overwriting the user's preferred passive vocab size (CompanionPanel is already spacious!).
    let mut effective_placement = payload.settings.vocab_overlay.clone();
    if review_visible_now && effective_layout == DisplayLayout::Widget {
        let is_cloud = payload.settings.theme == FrameTheme::FrostedCloud;
        effective_placement.width = effective_placement.width.max(if is_cloud { 456.0 } else { 424.0 });
        effective_placement.height = effective_placement.height.max(if is_cloud { 318.0 } else { 286.0 });
    }
    let vocab_rect = compute_layout_rect(&effective_placement, effective_layout, &monitors);

    let interactive_mode = payload.interactive_mode;
    let always_interactive = effective_always_interactive;
    let typing_focus_active = payload.typing_focus_active;
    let ephemeral_type = if review_visible_now && !typing_focus_active && !snap.review_feedback_pending
    {
        snap.active_review_type
    } else {
        None
    };
    let tray_settings = payload.settings.clone();
    let payload_for_emit = payload.clone();

    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        sync_tray_checkmarks(&app_for_main, &tray_settings, interactive_mode);

        // Unified Single Overlay (Passive Vocab ⇄ Active Recall Quiz in-place!)
        if let Some(win) = app_for_main.get_webview_window(VOCAB_WINDOW_LABEL) {
            // Click-through ONLY when not always_interactive (secondary monitor mode!), not Alt+1, and not Quiz!
            let click_through = !always_interactive && !interactive_mode && !review_visible_now;
            if vocab_visible {
                VOCAB_CURRENTLY_HIDDEN.store(false, Ordering::SeqCst);
                let _ = apply_physical_rect(&win, vocab_rect);
                if !typing_focus_active {
                    let _ = set_click_through(&win, click_through);
                    let _ = show_without_focus(&win, click_through);
                }
            } else if !VOCAB_CURRENTLY_HIDDEN.swap(true, Ordering::SeqCst) {
                exit_opt_in_typing_focus(Some(&win), None);
                let _ = hide_overlay(&win);
            }
        }

        // Never show a second bottom-left window — destroy any leftover review-overlay instance
        if let Some(stale_rev) = app_for_main.get_webview_window(REVIEW_WINDOW_LABEL) {
            let _ = stale_rev.destroy();
        }

        // Ephemeral Review Hotkeys (`Alt+A/B/C/D`, `Alt+S/R/H/T`) — never collide with Alt+1 / Alt+2!
        sync_ephemeral_review_hotkeys(&app_for_main, ephemeral_type);

        // Emit state sync AFTER WebView2 Resume()/ShowWindow on the main thread
        let _ = app_for_main.emit(STATE_SYNC_EVENT, &payload_for_emit);
    });

    payload
}

pub fn persist_current_settings(managed: &ManagedAppState) -> Result<(), String> {
    let settings = managed.settings.lock().expect("settings lock").clone();
    let db = managed.db.lock().expect("db lock");
    save_settings(db.conn(), &settings).map_err(|e| e.to_string())
}

fn spawn_review_auto_hide_timer(app: &AppHandle, gen_token: u64, timeout_sec: u32) {
    if timeout_sec == 0 {
        return;
    }
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(timeout_sec as u64)).await;
        let (dismissed, prev_hwnd) = {
            let managed = app_clone.state::<ManagedAppState>();
            let mut rt = managed.runtime.lock().expect("runtime lock");
            rt.auto_dismiss_review_if_current(gen_token)
        };
        if dismissed {
            if prev_hwnd.is_some() {
                restore_typing_focus_on_main(&app_clone, prev_hwnd);
            }
            let _ = sync_windows_and_broadcast(&app_clone);
        }
    });
}

fn spawn_review_feedback_close_timer(app: &AppHandle, gen_token: u64, hold_ms: u64) {
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(hold_ms)).await;
        let closed = {
            let managed = app_clone.state::<ManagedAppState>();
            let mut rt = managed.runtime.lock().expect("runtime lock");
            rt.finish_review_feedback_if_current(gen_token)
        };
        if closed {
            let _ = sync_windows_and_broadcast(&app_clone);
        }
    });
}

/// Opens a fresh adaptive Active Recall question (from automatic micro-pause trigger or manual Tray click).
pub fn trigger_open_review(
    app: &AppHandle,
    forced_type: Option<QuestionType>,
    manual_trigger: bool,
) -> UiSyncPayload {
    let managed = app.state::<ManagedAppState>();
    let (mode, auto_hide_sec) = {
        let s = managed.settings.lock().expect("settings lock");
        (s.learning_mode.clone(), s.review_auto_hide_sec)
    };
    let (review_step, already_blocked) = {
        let rt = managed.runtime.lock().expect("runtime lock");
        let blocked =
            !manual_trigger && (rt.temporarily_hidden || rt.smart_hide_review || rt.review_visible);
        (rt.review_word_index, blocked)
    };
    if already_blocked {
        return build_sync_payload(&managed);
    }

    let now = now_epoch_secs();
    let question_opt = {
        let db = managed.db.lock().expect("db lock");
        build_review_question_from_db(
            db.conn(),
            &mode,
            review_step,
            forced_type,
            manual_trigger,
            now,
        )
    };
    let Some(question) = question_opt else {
        return build_sync_payload(&managed);
    };

    let auto_play_lemma = if question.auto_play_audio {
        Some(question.lemma.clone())
    } else {
        None
    };

    clear_typing_focus_flag();
    let (gen_token, stale_prev) = {
        let mut rt = managed.runtime.lock().expect("runtime lock");
        if manual_trigger && rt.temporarily_hidden {
            rt.restore_from_hide(now);
        }
        rt.open_review_session(question)
    };
    if stale_prev.is_some() {
        restore_typing_focus_on_main(app, stale_prev);
    }

    let payload = sync_windows_and_broadcast(app);
    spawn_review_auto_hide_timer(app, gen_token, auto_hide_sec);

    // Slight 260ms delay lets WebView2 render the audio card before speech begins
    if let Some(lemma) = auto_play_lemma {
        let app_audio = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(260)).await;
            let managed = app_audio.state::<ManagedAppState>();
            let still_same = managed
                .runtime
                .lock()
                .expect("runtime lock")
                .review_generation
                == gen_token;
            if still_same {
                let _ = managed.audio.play_async(lemma, Accent::Uk);
            }
        });
    }

    payload
}

/// Snoozes the currently open Review Overlay with ZERO FSRS penalty and restores focus if typing.
pub fn trigger_snooze_review(app: &AppHandle) -> UiSyncPayload {
    let managed = app.state::<ManagedAppState>();
    let snooze_min = managed
        .settings
        .lock()
        .expect("settings lock")
        .snooze_minutes;
    let (already_pending, prev_hwnd) = {
        let mut rt = managed.runtime.lock().expect("runtime lock");
        if rt.review_feedback_pending {
            // Answer already committed — drop runtime lock BEFORE calling build_sync_payload!
            (true, None)
        } else {
            let prev = rt.close_review_session(false);
            rt.review_tracker.snooze(snooze_min, now_epoch_secs());
            (false, prev)
        }
    };
    if already_pending {
        return build_sync_payload(&managed);
    }
    clear_typing_focus_flag();
    if prev_hwnd.is_some() {
        restore_typing_focus_on_main(app, prev_hwnd);
    }
    sync_windows_and_broadcast(app)
}

/// Replays pronunciation of the active Review card (`Alt+R` or Replay button).
pub fn trigger_replay_review_audio(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let lemma = managed
        .runtime
        .lock()
        .expect("runtime lock")
        .active_review_question
        .as_ref()
        .map(|q| q.lemma.clone());
    if let Some(text) = lemma {
        let _ = managed.audio.play_async(text, Accent::Uk);
    }
}

/// Explicitly enters opt-in typing focus for Type 6 (`TypingRecall`), saving the user's prior HWND.
pub fn trigger_enter_review_typing_focus(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let can_type = {
        let rt = managed.runtime.lock().expect("runtime lock");
        rt.review_visible
            && !rt.temporarily_hidden
            && !rt.review_feedback_pending
            && rt
                .active_review_question
                .as_ref()
                .map(|q| q.question_type == QuestionType::TypingRecall)
                .unwrap_or(false)
    };
    if !can_type {
        return;
    }

    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Re-check live state on main thread before taking focus!
        let still_valid = {
            let managed = app_for_main.state::<ManagedAppState>();
            let rt = managed.runtime.lock().expect("runtime lock");
            rt.review_visible && !rt.temporarily_hidden && !rt.review_feedback_pending
        };
        if !still_valid {
            return;
        }
        sync_ephemeral_review_hotkeys(&app_for_main, None);
        if let Some(win) = app_for_main.get_webview_window(VOCAB_WINDOW_LABEL) {
            let prev = enter_opt_in_typing_focus(&win);
            {
                let managed = app_for_main.state::<ManagedAppState>();
                let mut rt = managed.runtime.lock().expect("runtime lock");
                if rt.typing_prev_hwnd.is_none() {
                    rt.typing_prev_hwnd = prev;
                }
                rt.typing_focus_active = true;
            }
            let _ = sync_windows_and_broadcast(&app_for_main);
            let _ = app_for_main.emit(
                REVIEW_HOTKEY_ACTION_EVENT,
                ReviewHotkeyActionPayload {
                    action: "focus_typing".to_string(),
                    index: None,
                },
            );
        }
    });
}

/// Exits opt-in typing focus via `Esc`, returns focus to the prior window, and re-arms auto-hide.
pub fn trigger_exit_review_typing_focus(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let auto_hide_sec = managed
        .settings
        .lock()
        .expect("settings lock")
        .review_auto_hide_sec;
    let (prev_hwnd, new_gen, should_rearm) = {
        let mut rt = managed.runtime.lock().expect("runtime lock");
        rt.typing_focus_active = false;
        let prev = rt.typing_prev_hwnd.take();
        if rt.review_visible && !rt.review_feedback_pending {
            rt.review_generation = rt.review_generation.wrapping_add(1);
            (prev, rt.review_generation, true)
        } else {
            (prev, rt.review_generation, false)
        }
    };
    restore_typing_focus_on_main(app, prev_hwnd);
    let _ = sync_windows_and_broadcast(app);
    if should_rearm {
        spawn_review_auto_hide_timer(app, new_gen, auto_hide_sec);
    }
}

/// Called by Win32 `WM_ACTIVATE(WA_INACTIVE)` when user clicks another app while typing:
/// exits typing mode, re-enforces `WS_EX_NOACTIVATE`, re-arms auto-hide — NEVER steals focus back!
pub fn handle_review_typing_blur(app: &AppHandle) {
    let managed = app.state::<ManagedAppState>();
    let auto_hide_sec = managed
        .settings
        .lock()
        .expect("settings lock")
        .review_auto_hide_sec;
    let (was_typing, new_gen, should_rearm) = {
        let mut rt = managed.runtime.lock().expect("runtime lock");
        if !rt.typing_focus_active {
            return;
        }
        rt.typing_focus_active = false;
        rt.typing_prev_hwnd = None; // Do NOT steal focus back from the window user just clicked!
        if rt.review_visible && !rt.review_feedback_pending {
            rt.review_generation = rt.review_generation.wrapping_add(1);
            (true, rt.review_generation, true)
        } else {
            (true, rt.review_generation, false)
        }
    };
    if was_typing {
        restore_typing_focus_on_main(app, None);
        let _ = sync_windows_and_broadcast(app);
        if should_rearm {
            spawn_review_auto_hide_timer(app, new_gen, auto_hide_sec);
        }
    }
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
    let (gen_token, duration_sec, prev_hwnd) = {
        let managed = app.state::<ManagedAppState>();
        let mut rt = managed.runtime.lock().expect("runtime lock");
        let prev = if rt.typing_focus_active {
            rt.typing_focus_active = false;
            rt.typing_prev_hwnd.take()
        } else {
            None
        };
        let dur = minutes.map(|m| (m as i64) * 60);
        let token = rt.start_temporary_hide(dur, now_epoch_secs());
        (token, dur, prev)
    };

    clear_typing_focus_flag();
    if prev_hwnd.is_some() {
        restore_typing_focus_on_main(app, prev_hwnd);
    }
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
    let prev_id = state
        .runtime
        .lock()
        .expect("runtime lock")
        .current_word_id;
    persist_current_settings(&state)?;
    refresh_word_for_active_mode(&state);
    refresh_interactive_deadline(&app);
    let payload = sync_windows_and_broadcast(&app);
    maybe_auto_speak_current_word(&app, prev_id);
    Ok(payload)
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
    // Keep `learning_mode.active_stages` synchronized whenever a built-in `stage_*` pack toggles!
    let stage_opt = match slug.as_str() {
        "stage_foundation" => Some("foundation"),
        "stage_intermediate" => Some("intermediate"),
        "stage_academic" => Some("academic"),
        "stage_advanced" => Some("advanced"),
        _ => None,
    };
    if let Some(st) = stage_opt {
        {
            let mut s = state.settings.lock().expect("settings lock");
            if enabled {
                if !s.learning_mode.active_stages.iter().any(|x| x == st) {
                    s.learning_mode.active_stages.push(st.to_string());
                }
            } else {
                s.learning_mode.active_stages.retain(|x| x != st);
            }
        }
        persist_current_settings(&state)?;
    }
    let prev_id = state
        .runtime
        .lock()
        .expect("runtime lock")
        .current_word_id;
    {
        let db = state.db.lock().expect("db lock");
        set_pack_enabled(db.conn(), &slug, enabled).map_err(|e| e.to_string())?;
    }
    refresh_word_for_active_mode(&state);
    let payload = sync_windows_and_broadcast(&app);
    maybe_auto_speak_current_word(&app, prev_id);
    Ok(payload)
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
    let pt_mon_id = monitor_id_for_point(cx, cy);
    let mon = pt_mon_id
        .as_deref()
        .and_then(|id| monitors.iter().find(|m| m.id == id))
        .or_else(|| {
            monitors
                .iter()
                .find(|m| cx >= m.left && cx <= m.right && cy >= m.top && cy <= m.bottom)
        })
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
        // If dragged onto a DIFFERENT monitor, clear any LeftHalf/RightHalf region pin so
        // dragging a Widget onto primary monitor never snaps back to the left half!
        if target.monitor_id.as_deref() != Some(mon.id.as_str()) {
            target.region = crate::overlay::config::ScreenRegion::Full;
        }
        let region_mon = effective_region_work_area(mon, target.region);
        let (ox, oy) = rect_to_placement_offset(rect, &region_mon, target.anchor);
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
    persist: Option<bool>,
) -> Result<UiSyncPayload, String> {
    let (resized, payload) =
        apply_resize_overlay_inner(&state, &label, delta_width, delta_height);
    if !resized {
        return Ok(payload);
    }
    if persist.unwrap_or(true) {
        persist_current_settings(&state)?;
    }
    refresh_interactive_deadline(&app);
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn vocab_navigate(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    delta: i32,
) -> UiSyncPayload {
    let prev_id = state
        .runtime
        .lock()
        .expect("runtime lock")
        .current_word_id;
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
            advance_ambient_word_scheduled(&state, 3);
        }
    }
    refresh_interactive_deadline(&app);
    let payload = sync_windows_and_broadcast(&app);
    maybe_auto_speak_current_word(&app, prev_id);
    payload
}

#[tauri::command]
pub fn vocab_toggle_favorite(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
) -> Result<UiSyncPayload, String> {
    if word_id <= 0 {
        return Ok(build_sync_payload(&state));
    }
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
    if word_id <= 0 {
        return Ok(build_sync_payload(&state));
    }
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
pub fn dismiss_review_preview(app: AppHandle) -> UiSyncPayload {
    trigger_snooze_review(&app)
}

#[tauri::command]
pub fn snooze_review(app: AppHandle) -> UiSyncPayload {
    trigger_snooze_review(&app)
}

#[tauri::command]
pub fn trigger_review_now(app: AppHandle, forced_type: Option<String>) -> UiSyncPayload {
    let parsed = forced_type.as_deref().and_then(QuestionType::from_str_opt);
    trigger_open_review(&app, parsed, true)
}

#[tauri::command]
pub fn enter_review_typing_focus(app: AppHandle) {
    trigger_enter_review_typing_focus(&app);
}

#[tauri::command]
pub fn exit_review_typing_focus(app: AppHandle) {
    trigger_exit_review_typing_focus(&app);
}

/// Immediately validates and commits the Active Recall result into FSRS-6 in Rust,
/// cancels auto-dismiss + revokes ephemeral hotkeys + restores prior focus immediately,
/// and holds the Review window open for `1.05s` so the user sees crisp visual feedback
/// with ZERO risk of race-condition answer loss.
#[tauri::command]
pub fn submit_review_answer(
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
    // 1. Validate against active open session (prevents stale/duplicate commits!)
    let (active_question, feedback_gen, prev_hwnd) = {
        let mut rt = state.runtime.lock().expect("runtime lock");
        if !rt.review_visible || rt.review_feedback_pending {
            return Ok(ReviewSubmissionResult {
                accepted: false,
                is_correct: false,
                rating: 0,
                feedback_message: String::new(),
            });
        }
        let Some(active) = rt.active_review_question.clone() else {
            return Ok(ReviewSubmissionResult {
                accepted: false,
                is_correct: false,
                rating: 0,
                feedback_message: String::new(),
            });
        };
        if active.word_id != word_id || active.question_type != question_type {
            return Ok(ReviewSubmissionResult {
                accepted: false,
                is_correct: false,
                rating: 0,
                feedback_message: String::new(),
            });
        }
        let (fgen, prev) = rt.begin_review_feedback_hold();
        (active, fgen, prev)
    };

    // 2. Immediately restore user's foreground window if they were typing
    clear_typing_focus_flag();
    if prev_hwnd.is_some() {
        restore_typing_focus_on_main(&app, prev_hwnd);
    }

    // 3. Authoritative server-side grading for TypingRecall
    let verified_correct = match question_type {
        QuestionType::TypingRecall => {
            let expected = active_question
                .expected_answer
                .as_deref()
                .unwrap_or(&active_question.lemma);
            typed_answer
                .as_deref()
                .map(|t| grade_typing_answer(t, expected))
                .unwrap_or(false)
        }
        QuestionType::SelfRecall => explicit_rating.unwrap_or(if is_correct { 3 } else { 1 }) >= 2,
        _ => is_correct,
    };

    let now = now_epoch_secs();
    let latency = response_ms.unwrap_or(3500).clamp(200, 60_000);
    let rating = match (question_type, explicit_rating) {
        (QuestionType::SelfRecall, Some(1)) => FsrsRating::Again,
        (QuestionType::SelfRecall, Some(2)) => FsrsRating::Hard,
        (QuestionType::SelfRecall, Some(3)) => FsrsRating::Good,
        (QuestionType::SelfRecall, Some(4)) => FsrsRating::Easy,
        _ => infer_implicit_rating(verified_correct, used_hint, latency, question_type.tier()),
    };

    let db_res = {
        let db = state.db.lock().expect("db lock");
        record_active_review(
            db.conn(),
            word_id,
            question_type.as_str(),
            "review_overlay",
            rating,
            latency as i64,
            used_hint,
            now,
        )
    };
    let sched_res = match db_res {
        Ok(r) => r,
        Err(err) => {
            // Roll back feedback hold on DB error so Review Overlay never locks up permanently!
            let mut rt = state.runtime.lock().expect("runtime lock");
            rt.review_feedback_pending = false;
            return Err(err.to_string());
        }
    };

    let expected_disp = active_question
        .expected_answer
        .as_deref()
        .unwrap_or(&active_question.lemma);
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
        (QuestionType::SelfRecall, FsrsRating::Again) => "Chưa nhớ · Ôn lại sau 5 phút".to_string(),
        (QuestionType::SelfRecall, FsrsRating::Hard) => format!("Nhớ mang máng · {mastery_tag}"),
        (QuestionType::SelfRecall, _) => format!("Tốt lắm · {mastery_tag}"),
        (_, FsrsRating::Again) => {
            if !active_question.meaning_vi.is_empty() {
                format!("Đáp án: {} · Ôn lại sau 5p", active_question.meaning_vi)
            } else {
                "Chưa nhớ · Sẽ ôn lại sau 5 phút".to_string()
            }
        }
        (_, FsrsRating::Hard) if used_hint => format!("Đúng (có gợi ý) · {mastery_tag}"),
        _ => format!("Chính xác! {mastery_tag}"),
    };

    let hold_ms = if verified_correct {
        REVIEW_FEEDBACK_HOLD_CORRECT_MS
    } else {
        REVIEW_FEEDBACK_HOLD_WRONG_MS
    };

    // Unregister ephemeral hotkeys immediately and broadcast updated daily progress while holding feedback
    let _ = sync_windows_and_broadcast(&app);
    spawn_review_feedback_close_timer(&app, feedback_gen, hold_ms);

    Ok(ReviewSubmissionResult {
        accepted: true,
        is_correct: verified_correct,
        rating: rating as u8,
        feedback_message,
    })
}

#[tauri::command]
pub fn submit_review_preview_answer(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    word_id: i64,
    is_correct: bool,
    response_ms: Option<u32>,
) -> Result<ReviewSubmissionResult, String> {
    submit_review_answer(
        app,
        state,
        word_id,
        QuestionType::EnToVi,
        is_correct,
        false,
        response_ms,
        None,
        None,
    )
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
    fn test_review_question_distributes_correct_option_across_slots() {
        let managed = test_managed_state();
        let db = managed.db.lock().unwrap();
        let mode = LearningModeConfig::default();
        let mut seen_correct_slots = std::collections::HashSet::new();
        for step in 0..6 {
            let preview = build_review_question_from_db(
                db.conn(),
                &mode,
                step,
                Some(QuestionType::EnToVi),
                true,
                1_765_000_000,
            )
            .expect("review question");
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

    #[test]
    fn test_feedback_hold_cancels_auto_dismiss_race_and_closes_cleanly() {
        let mut rt = OverlayRuntimeState::new();
        let q = idle_review_placeholder();
        let (open_gen, _) = rt.open_review_session(q);
        assert!(rt.review_visible);

        // User answers at t=24.3s -> enters feedback hold
        let (fb_gen, _) = rt.begin_review_feedback_hold();
        assert!(rt.review_feedback_pending);
        assert_ne!(fb_gen, open_gen);

        // At t=25.0s, stale auto-dismiss MUST NOT cancel feedback or close early!
        let (dismissed, _) = rt.auto_dismiss_review_if_current(open_gen);
        assert!(!dismissed);
        assert!(rt.review_visible);

        // At t=25.35s, feedback timer closes and advances step cleanly!
        assert!(rt.finish_review_feedback_if_current(fb_gen));
        assert!(!rt.review_visible);
        assert!(!rt.review_feedback_pending);
    }
}
