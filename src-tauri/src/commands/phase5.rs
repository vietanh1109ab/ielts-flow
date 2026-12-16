//! Phase 5 IPC Commands:
//!   - Quick Dictionary popup (`quick-dict`) + 45k offline lookup + 1-click Add-to-FSRS
//!   - Smart Hide & DND + App Exclusion management
//!   - Adaptive Placement Test
//!   - Optional OpenAI-compatible AI Keyring & explicit Deep Explanation

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::ai::{
    delete_api_key_secure, explain_word_with_ai, has_api_key_secure, save_api_key_secure,
    validate_and_build_chat_url, AiConfig, AiExplanationResponse,
};
use crate::commands::{
    now_epoch_secs, persist_current_settings, refresh_word_for_active_mode,
    sync_windows_and_broadcast, ManagedAppState,
};
use crate::db::dict_repo::{
    add_quick_dict_entry_to_learning, lookup_quick_dictionary, AddQuickDictWordInput,
    QuickDictLookupResponse,
};
use crate::learning::placement::{
    build_next_placement_question, record_and_apply_placement, summarize_placement,
    PlacementAnswerRecord, PlacementQuestionDto, PlacementSummaryDto,
};
use crate::overlay::config::UiSyncPayload;
use crate::windows_native::clipboard::{
    get_cursor_screen_pos, read_clipboard_text_local, sanitize_clipboard_lookup,
};
use crate::windows_native::monitors::{enumerate_monitors, monitor_id_for_point};
use crate::windows_native::smart_hide::normalize_process_name;

pub const QUICK_DICT_WINDOW_LABEL: &str = "quick-dict";
pub const QUICK_DICT_QUERY_EVENT: &str = "ieltsflow://quick-dict-query";

/// Opens the Quick Dictionary popup near the user's cursor, pre-filling ONLY a sanitized
/// single word/short phrase from local clipboard if `initial_query` is None.
/// Never auto-uploads clipboard content anywhere; Destroy-on-Close so idle RAM is 0 MB!
pub fn open_quick_dict_window(app: &AppHandle, initial_query: Option<String>) {
    let query = initial_query
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| read_clipboard_text_local().and_then(|raw| sanitize_clipboard_lookup(&raw)))
        .unwrap_or_default();

    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        let popup_w = 430.0_f64;
        let popup_h = 460.0_f64;

        // Compute safe screen position near cursor inside the monitor work area
        let pos_phys = compute_quick_dict_pos(popup_w, popup_h);

        if let Some(existing) = app_for_main.get_webview_window(QUICK_DICT_WINDOW_LABEL) {
            if let Some((px, py)) = pos_phys {
                let _ = existing.set_position(PhysicalPosition::new(px, py));
            }
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            if !query.is_empty() {
                let _ = existing.emit(QUICK_DICT_QUERY_EVENT, query);
            }
            return;
        }

        let encoded = url_encode_query(&query);
        let url = if encoded.is_empty() {
            "quick-dict.html".to_string()
        } else {
            format!("quick-dict.html?q={encoded}")
        };

        if let Ok(win) = WebviewWindowBuilder::new(
            &app_for_main,
            QUICK_DICT_WINDOW_LABEL,
            WebviewUrl::App(url.into()),
        )
        .title("IELTS Flow — Quick Dictionary")
        .inner_size(popup_w, popup_h)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(true)
        .focused(true)
        .build()
        {
            if let Some((px, py)) = pos_phys {
                let _ = win.set_position(PhysicalPosition::new(px, py));
            }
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

fn compute_quick_dict_pos(logical_w: f64, logical_h: f64) -> Option<(i32, i32)> {
    let (cx, cy) = get_cursor_screen_pos()?;
    let monitors = enumerate_monitors();
    let pt_mon_id = monitor_id_for_point(cx, cy);
    let mon = pt_mon_id
        .as_deref()
        .and_then(|id| monitors.iter().find(|m| m.id == id))
        .or_else(|| monitors.iter().find(|m| cx >= m.left && cx < m.right && cy >= m.top && cy < m.bottom))
        .or_else(|| monitors.iter().find(|m| m.is_primary))
        .or_else(|| monitors.first())?;

    let w_phys = (logical_w * mon.scale_factor).round() as i32;
    let h_phys = (logical_h * mon.scale_factor).round() as i32;

    let min_x = mon.left + 8;
    let max_x = (mon.right - w_phys - 8).max(min_x);
    let min_y = mon.top + 8;
    let max_y = (mon.bottom - h_phys - 8).max(min_y);

    let target_x = (cx + 16).clamp(min_x, max_x);
    let target_y = (cy + 16).clamp(min_y, max_y);
    Some((target_x, target_y))
}

fn url_encode_query(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.' {
            out.push(b as char);
        } else if b == b' ' {
            out.push_str("%20");
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

#[tauri::command]
pub fn open_quick_dict_cmd(app: AppHandle, query: Option<String>) {
    open_quick_dict_window(&app, query);
}

#[tauri::command]
pub fn close_quick_dict_cmd(app: AppHandle) {
    let app_for_main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = app_for_main.get_webview_window(QUICK_DICT_WINDOW_LABEL) {
            let _ = win.destroy();
        }
    });
}

#[tauri::command]
pub fn quick_dict_lookup_cmd(
    state: State<'_, ManagedAppState>,
    query: String,
) -> Result<QuickDictLookupResponse, String> {
    let db = state.db.lock().expect("db lock");
    lookup_quick_dictionary(db.conn(), &query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quick_dict_add_word_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    input: AddQuickDictWordInput,
) -> Result<i64, String> {
    let word_id = {
        let db = state.db.lock().expect("db lock");
        add_quick_dict_entry_to_learning(db.conn(), &input, now_epoch_secs())
            .map_err(|e| e.to_string())?
    };
    let _ = sync_windows_and_broadcast(&app);
    Ok(word_id)
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SmartHideSettingsPatch {
    pub smart_hide_enabled: Option<bool>,
    pub smart_hide_all_monitors: Option<bool>,
    pub excluded_processes: Option<Vec<String>>,
}

#[tauri::command]
pub fn update_smart_hide_settings_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    patch: SmartHideSettingsPatch,
) -> Result<UiSyncPayload, String> {
    {
        let mut s = state.settings.lock().expect("settings lock");
        if let Some(en) = patch.smart_hide_enabled {
            s.smart_hide_enabled = en;
        }
        if let Some(all_mon) = patch.smart_hide_all_monitors {
            s.smart_hide_all_monitors = all_mon;
        }
        if let Some(list) = patch.excluded_processes {
            let mut clean: Vec<String> = list
                .into_iter()
                .map(|p| normalize_process_name(&p))
                .filter(|p| !p.is_empty())
                .collect();
            clean.sort();
            clean.dedup();
            s.excluded_processes = clean;
        }
    }
    persist_current_settings(&state)?;
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn set_dnd_minutes_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    minutes: Option<u32>,
) -> Result<UiSyncPayload, String> {
    let now = now_epoch_secs();
    {
        let mut s = state.settings.lock().expect("settings lock");
        s.dnd_until_epoch = minutes.filter(|&m| m > 0).map(|m| now + (m as i64) * 60);
    }
    // Reflect DND immediately in runtime state before next 500ms tick
    {
        let active = minutes.map(|m| m > 0).unwrap_or(false);
        let mut rt = state.runtime.lock().expect("runtime lock");
        rt.smart_hide_vocab = active;
        rt.smart_hide_review = active;
        rt.smart_hide_reason = if active {
            Some("Đang bật Không làm phiền (DND)".to_string())
        } else {
            None
        };
    }
    persist_current_settings(&state)?;
    Ok(sync_windows_and_broadcast(&app))
}

// --- Adaptive Placement Test ---

#[tauri::command]
pub fn placement_next_question_cmd(
    state: State<'_, ManagedAppState>,
    history: Vec<PlacementAnswerRecord>,
) -> Result<Option<PlacementQuestionDto>, String> {
    let db = state.db.lock().expect("db lock");
    build_next_placement_question(db.conn(), &history).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn placement_evaluate_cmd(history: Vec<PlacementAnswerRecord>) -> PlacementSummaryDto {
    summarize_placement(&history)
}

#[tauri::command]
pub fn placement_finish_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    summary: PlacementSummaryDto,
    apply_recommendation: bool,
) -> Result<UiSyncPayload, String> {
    let now = now_epoch_secs();
    let mut mode = state
        .settings
        .lock()
        .expect("settings lock")
        .learning_mode
        .clone();
    {
        let db = state.db.lock().expect("db lock");
        record_and_apply_placement(db.conn(), &summary, apply_recommendation, &mut mode, now)
            .map_err(|e| e.to_string())?;
    }
    {
        let mut s = state.settings.lock().expect("settings lock");
        s.placement_completed = true;
        if apply_recommendation {
            s.learning_mode = mode;
        }
    }
    persist_current_settings(&state)?;
    if apply_recommendation {
        refresh_word_for_active_mode(&state);
    }
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn placement_skip_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
) -> Result<UiSyncPayload, String> {
    {
        let mut s = state.settings.lock().expect("settings lock");
        s.placement_completed = true;
    }
    persist_current_settings(&state)?;
    Ok(sync_windows_and_broadcast(&app))
}

// --- Optional OpenAI-Compatible AI Integration ---

#[tauri::command]
pub fn save_ai_settings_cmd(
    app: AppHandle,
    state: State<'_, ManagedAppState>,
    config: AiConfig,
    api_key: Option<String>,
) -> Result<UiSyncPayload, String> {
    let trimmed_url = config.base_url.trim().to_string();
    if config.enabled || !trimmed_url.is_empty() {
        validate_and_build_chat_url(&trimmed_url)?;
    }
    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            save_api_key_secure(trimmed)?;
        }
    }
    {
        let mut s = state.settings.lock().expect("settings lock");
        s.ai_config = AiConfig {
            enabled: config.enabled,
            base_url: trimmed_url,
            model: config.model.trim().to_string(),
        };
    }
    persist_current_settings(&state)?;
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn clear_ai_api_key_cmd(app: AppHandle) -> Result<UiSyncPayload, String> {
    delete_api_key_secure()?;
    Ok(sync_windows_and_broadcast(&app))
}

#[tauri::command]
pub fn has_ai_api_key_cmd() -> bool {
    has_api_key_secure()
}

#[tauri::command]
pub async fn explain_word_with_ai_cmd(
    state: State<'_, ManagedAppState>,
    word: String,
    offline_meaning: Option<String>,
) -> Result<AiExplanationResponse, String> {
    let cfg = state
        .settings
        .lock()
        .expect("settings lock")
        .ai_config
        .clone();
    explain_word_with_ai(&cfg, &word, offline_meaning.as_deref()).await
}
