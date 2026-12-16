use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::commands::phase5::open_quick_dict_window;
use crate::commands::{
    trigger_enter_review_typing_focus, trigger_replay_current_audio, trigger_replay_review_audio,
    trigger_snooze_review, trigger_toggle_interactive, trigger_toggle_quick_hide,
};
use crate::learning::question_engine::QuestionType;
use crate::overlay::config::AppSettings;

pub const REVIEW_HOTKEY_ACTION_EVENT: &str = "ieltsflow://review-hotkey-action";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewHotkeyActionPayload {
    pub action: String,
    pub index: Option<usize>,
}

#[derive(Debug, Clone, Default)]
pub struct HotkeyRegistrationReport {
    pub interactive_ok: bool,
    pub quick_hide_ok: bool,
    pub replay_audio_ok: bool,
    pub quick_dict_ok: bool,
    pub warnings: Vec<String>,
}

struct EphemeralState {
    active_type: Option<QuestionType>,
    shortcuts: Vec<Shortcut>,
}

static EPHEMERAL_REVIEW_SHORTCUTS: OnceLock<Mutex<EphemeralState>> = OnceLock::new();

fn ephemeral_store() -> &'static Mutex<EphemeralState> {
    EPHEMERAL_REVIEW_SHORTCUTS.get_or_init(|| {
        Mutex::new(EphemeralState {
            active_type: None,
            shortcuts: Vec::new(),
        })
    })
}

static PRIMARY_SHORTCUTS: OnceLock<Mutex<Vec<Shortcut>>> = OnceLock::new();

fn primary_store() -> &'static Mutex<Vec<Shortcut>> {
    PRIMARY_SHORTCUTS.get_or_init(|| Mutex::new(Vec::new()))
}

pub fn register_global_hotkeys(
    app: &AppHandle,
    settings: &AppSettings,
) -> HotkeyRegistrationReport {
    let mut store = primary_store().lock().expect("primary hotkey lock");
    let gs = app.global_shortcut();
    for old in store.drain(..) {
        let _ = gs.unregister(old);
    }

    let mut report = HotkeyRegistrationReport::default();

    let interactive_str = settings.hotkey_interactive.clone();
    match parse_shortcut_label(&interactive_str) {
        Ok(shortcut) => {
            let res = gs.on_shortcut(shortcut, |app, _s, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = trigger_toggle_interactive(app);
                }
            });
            match res {
                Ok(()) => {
                    report.interactive_ok = true;
                    store.push(shortcut);
                }
                Err(e) => {
                    let msg = format!(
                        "Không đăng ký được phím tắt Interactive ({interactive_str}): {e}. Dùng System Tray thay thế."
                    );
                    eprintln!("[IELTS Flow] Warning: {msg}");
                    report.warnings.push(msg);
                }
            }
        }
        Err(e) => {
            let msg = format!("Phím tắt Interactive không hợp lệ ({interactive_str}): {e}");
            eprintln!("[IELTS Flow] Warning: {msg}");
            report.warnings.push(msg);
        }
    }

    let hide_str = settings.hotkey_quick_hide.clone();
    match parse_shortcut_label(&hide_str) {
        Ok(shortcut) => {
            let res = gs.on_shortcut(shortcut, |app, _s, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = trigger_toggle_quick_hide(app);
                }
            });
            match res {
                Ok(()) => {
                    report.quick_hide_ok = true;
                    store.push(shortcut);
                }
                Err(e) => {
                    let msg = format!(
                        "Không đăng ký được phím tắt Quick Hide ({hide_str}): {e}. Dùng System Tray thay thế."
                    );
                    eprintln!("[IELTS Flow] Warning: {msg}");
                    report.warnings.push(msg);
                }
            }
        }
        Err(e) => {
            let msg = format!("Phím tắt Quick Hide không hợp lệ ({hide_str}): {e}");
            eprintln!("[IELTS Flow] Warning: {msg}");
            report.warnings.push(msg);
        }
    }

    let replay_str = settings.hotkey_replay_audio.trim().to_string();
    if replay_str.is_empty() {
        report.replay_audio_ok = true;
    } else {
        match parse_shortcut_label(&replay_str) {
            Ok(shortcut) => {
                let res = gs.on_shortcut(shortcut, |app, _s, event| {
                    if event.state() == ShortcutState::Pressed {
                        trigger_replay_current_audio(app);
                    }
                });
                match res {
                    Ok(()) => {
                        report.replay_audio_ok = true;
                        store.push(shortcut);
                    }
                    Err(e) => {
                        let msg = format!(
                            "Không đăng ký được phím tắt Đọc lại từ ({replay_str}): {e}. Dùng nút UK/US hoặc System Tray thay thế."
                        );
                        eprintln!("[IELTS Flow] Warning: {msg}");
                        report.warnings.push(msg);
                    }
                }
            }
            Err(e) => {
                let msg = format!("Phím tắt Đọc lại từ không hợp lệ ({replay_str}): {e}");
                eprintln!("[IELTS Flow] Warning: {msg}");
                report.warnings.push(msg);
            }
        }
    }

    let dict_str = settings.hotkey_quick_dict.trim().to_string();
    if dict_str.is_empty() {
        report.quick_dict_ok = true;
    } else {
        match parse_shortcut_label(&dict_str) {
            Ok(shortcut) => {
                let res = gs.on_shortcut(shortcut, |app, _s, event| {
                    if event.state() == ShortcutState::Pressed {
                        open_quick_dict_window(app, None);
                    }
                });
                match res {
                    Ok(()) => {
                        report.quick_dict_ok = true;
                        store.push(shortcut);
                    }
                    Err(e) => {
                        let msg = format!(
                            "Không đăng ký được phím tắt Tra từ nhanh ({dict_str}): {e}. Dùng System Tray thay thế."
                        );
                        eprintln!("[IELTS Flow] Warning: {msg}");
                        report.warnings.push(msg);
                    }
                }
            }
            Err(e) => {
                let msg = format!("Phím tắt Tra từ nhanh không hợp lệ ({dict_str}): {e}");
                eprintln!("[IELTS Flow] Warning: {msg}");
                report.warnings.push(msg);
            }
        }
    }

    report
}

/// Cleanly releases all registered primary + ephemeral global shortcuts on application exit.
pub fn unregister_all_hotkeys(app: &AppHandle) {
    let gs = app.global_shortcut();
    {
        let mut store = primary_store().lock().expect("primary hotkey lock");
        for sc in store.drain(..) {
            let _ = gs.unregister(sc);
        }
    }
    {
        let mut eph = ephemeral_store().lock().expect("ephemeral hotkey lock");
        eph.active_type = None;
        for sc in eph.shortcuts.drain(..) {
            let _ = gs.unregister(sc);
        }
    }
}

/// Returns ONLY the exact ephemeral shortcut combos needed for a given `QuestionType`.
/// Uses `Alt+A / B / C / D` for answers so they NEVER collide with `Alt+1` (drag/resize) or `Alt+2` (show/hide).
pub fn ephemeral_bindings_for_question(qtype: QuestionType) -> Vec<(&'static str, &'static str, Option<usize>)> {
    let mut list = vec![
        ("Alt+S", "snooze", None),
        ("Alt+R", "replay_audio", None),
        ("Alt+H", "flip_or_hint", None),
    ];
    match qtype {
        QuestionType::TypingRecall => {
            list.push(("Alt+T", "opt_in_typing", None));
        }
        QuestionType::SelfRecall => {
            list.push(("Alt+A", "pick_option", Some(0)));
            list.push(("Alt+B", "pick_option", Some(1)));
            list.push(("Alt+C", "pick_option", Some(2)));
            list.push(("Alt+D", "pick_option", Some(3)));
        }
        _ => {
            list.push(("Alt+A", "pick_option", Some(0)));
            list.push(("Alt+B", "pick_option", Some(1)));
            list.push(("Alt+C", "pick_option", Some(2)));
        }
    }
    list
}

/// Registers context-scoped Review Overlay hotkeys ONLY for the exact active `QuestionType`
/// while the card is visible, not typing, and not pending feedback; unregisters ALL immediately on exit.
pub fn sync_ephemeral_review_hotkeys(app: &AppHandle, active_type: Option<QuestionType>) {
    let mut store = ephemeral_store().lock().expect("ephemeral hotkey lock");

    if store.active_type == active_type {
        return;
    }

    // Always unregister previous set before switching or disabling
    let gs = app.global_shortcut();
    for sc in store.shortcuts.drain(..) {
        let _ = gs.unregister(sc);
    }
    store.active_type = active_type;

    let Some(qtype) = active_type else {
        return;
    };

    for (combo, action_name, idx_opt) in ephemeral_bindings_for_question(qtype) {
        let Ok(shortcut) = parse_shortcut_label(combo) else {
            continue;
        };
        let act = action_name.to_string();
        let idx = idx_opt;
        let res = gs.on_shortcut(shortcut, move |app, _s, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            match act.as_str() {
                "snooze" => {
                    let _ = trigger_snooze_review(app);
                }
                "replay_audio" => {
                    trigger_replay_review_audio(app);
                }
                "opt_in_typing" => {
                    trigger_enter_review_typing_focus(app);
                }
                _ => {
                    let _ = app.emit(
                        REVIEW_HOTKEY_ACTION_EVENT,
                        ReviewHotkeyActionPayload {
                            action: act.clone(),
                            index: idx,
                        },
                    );
                }
            }
        });
        match res {
            Ok(()) => store.shortcuts.push(shortcut),
            Err(err) => {
                eprintln!("[IELTS Flow] Ephemeral hotkey {combo} unavailable: {err}");
            }
        }
    }
}

pub fn parse_shortcut_label(raw: &str) -> Result<Shortcut, String> {
    raw.parse::<Shortcut>().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_and_scoped_ephemeral_hotkeys_parse_cleanly() {
        let defaults = AppSettings::default();
        assert!(parse_shortcut_label(&defaults.hotkey_interactive).is_ok());
        assert!(parse_shortcut_label(&defaults.hotkey_quick_hide).is_ok());
        assert!(parse_shortcut_label(&defaults.hotkey_replay_audio).is_ok());
        assert_eq!(defaults.hotkey_replay_audio, "Alt+3");

        for qt in [
            QuestionType::EnToVi,
            QuestionType::SelfRecall,
            QuestionType::TypingRecall,
        ] {
            let bindings = ephemeral_bindings_for_question(qt);
            for (combo, _, _) in &bindings {
                assert!(
                    parse_shortcut_label(combo).is_ok(),
                    "ephemeral shortcut failed to parse: {combo}"
                );
                // Never hijack Windows System Menu Alt+Space
                assert_ne!(*combo, "Alt+Space");
            }
            if qt == QuestionType::TypingRecall {
                assert!(bindings.iter().any(|(c, _, _)| *c == "Alt+T"));
                assert!(!bindings.iter().any(|(c, _, _)| *c == "Alt+A"));
            }
            if qt == QuestionType::EnToVi {
                assert!(!bindings.iter().any(|(c, _, _)| *c == "Alt+T"));
                assert!(!bindings.iter().any(|(c, _, _)| *c == "Alt+D"));
            }
            // Never collide with Alt+1 (drag/resize), Alt+2 (show/hide), or Alt+3 (replay audio)
            assert!(!bindings
                .iter()
                .any(|(c, _, _)| *c == "Alt+1" || *c == "Alt+2" || *c == "Alt+3"));
        }
        assert!(parse_shortcut_label("NotAValid+Key+Combo!!!").is_err());
    }
}
