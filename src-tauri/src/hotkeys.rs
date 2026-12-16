use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::commands::{trigger_toggle_interactive, trigger_toggle_quick_hide};
use crate::overlay::config::AppSettings;

#[derive(Debug, Clone, Default)]
pub struct HotkeyRegistrationReport {
    pub interactive_ok: bool,
    pub quick_hide_ok: bool,
    pub warnings: Vec<String>,
}

pub fn register_global_hotkeys(
    app: &AppHandle,
    settings: &AppSettings,
) -> HotkeyRegistrationReport {
    let mut report = HotkeyRegistrationReport::default();

    let interactive_str = settings.hotkey_interactive.clone();
    match parse_shortcut_label(&interactive_str) {
        Ok(shortcut) => {
            let res = app.global_shortcut().on_shortcut(shortcut, |app, _s, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = trigger_toggle_interactive(app);
                }
            });
            match res {
                Ok(()) => report.interactive_ok = true,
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
            let res = app.global_shortcut().on_shortcut(shortcut, |app, _s, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = trigger_toggle_quick_hide(app);
                }
            });
            match res {
                Ok(()) => report.quick_hide_ok = true,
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

    report
}

pub fn parse_shortcut_label(raw: &str) -> Result<Shortcut, String> {
    raw.parse::<Shortcut>().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_hotkeys_parse_and_invalid_hotkey_returns_err() {
        let defaults = AppSettings::default();
        assert!(parse_shortcut_label(&defaults.hotkey_interactive).is_ok());
        assert!(parse_shortcut_label(&defaults.hotkey_quick_hide).is_ok());
        assert!(parse_shortcut_label("NotAValid+Key+Combo!!!").is_err());
    }
}
