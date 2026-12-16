//! Phase 5 — 5-Layer Smart Hide & App Exclusion (Zero DLL injection, Zero hooks).
//!
//! Layers:
//!   1. Do Not Disturb (`dnd_until_epoch`)
//!   2. Process Exclusion (`QueryFullProcessImageNameW` with `PROCESS_QUERY_LIMITED_INFORMATION`)
//!   3. Windows Shell Notification State (`SHQueryUserNotificationState`: D3D fullscreen, presentation, busy)
//!   4. Borderless Fullscreen Window Geometry (`GetWindowRect` covering >= 98% of `rcMonitor`)
//!   5. Per-Monitor vs All-Monitors resolution so secondary monitor overlays stay visible if configured.

use crate::overlay::config::AppSettings;
use crate::overlay::geometry::MonitorWorkArea;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShellBusyState {
    AcceptsNotifications,
    FullscreenOrGame,
    PresentationMode,
    UserAbsent,
}

#[derive(Debug, Clone)]
pub struct ForegroundProbe {
    pub process_name: Option<String>,
    pub window_class: Option<String>,
    pub monitor_id: Option<String>,
    pub is_borderless_fullscreen: bool,
    pub shell_state: ShellBusyState,
    pub is_own_process: bool,
}

impl Default for ForegroundProbe {
    fn default() -> Self {
        Self {
            process_name: None,
            window_class: None,
            monitor_id: None,
            is_borderless_fullscreen: false,
            shell_state: ShellBusyState::AcceptsNotifications,
            is_own_process: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SmartHideDecision {
    pub hide_vocab: bool,
    pub hide_review: bool,
    pub reason: Option<String>,
}

pub fn normalize_process_name(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"');
    let base = trimmed
        .rsplit(|c| c == '\\' || c == '/')
        .next()
        .unwrap_or(trimmed);
    base.to_ascii_lowercase()
}

pub fn is_excluded_process(process_name: Option<&str>, excluded: &[String]) -> Option<String> {
    let proc_low = normalize_process_name(process_name?);
    if proc_low.is_empty() {
        return None;
    }
    for entry in excluded {
        let ex_low = normalize_process_name(entry);
        if !ex_low.is_empty() && ex_low == proc_low {
            return Some(proc_low);
        }
    }
    None
}

pub fn is_desktop_shell_class(class_name: &str) -> bool {
    matches!(
        class_name,
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "Windows.UI.Core.CoreWindow"
            | "XamlExplorerHostIslandWindow"
    )
}

/// Checks whether a window rect covers virtually the entire physical monitor rect (borderless fullscreen).
pub fn rect_covers_monitor(
    win_l: i32,
    win_t: i32,
    win_r: i32,
    win_b: i32,
    mon_l: i32,
    mon_t: i32,
    mon_r: i32,
    mon_b: i32,
) -> bool {
    let mon_w = (mon_r - mon_l).max(1);
    let mon_h = (mon_b - mon_t).max(1);
    let win_w = (win_r - win_l).max(0);
    let win_h = (win_b - win_t).max(0);

    let tol = 4;
    let covers_edges =
        win_l <= mon_l + tol && win_t <= mon_t + tol && win_r >= mon_r - tol && win_b >= mon_b - tol;
    let covers_ratio = (win_w as f64) >= (mon_w as f64 * 0.98)
        && (win_h as f64) >= (mon_h as f64 * 0.98);
    covers_edges && covers_ratio
}

fn resolve_overlay_monitor_id(
    configured: Option<&str>,
    monitors: &[MonitorWorkArea],
) -> Option<String> {
    if let Some(id) = configured {
        if monitors.iter().any(|m| m.id == id) {
            return Some(id.to_string());
        }
    }
    monitors
        .iter()
        .find(|m| m.is_primary)
        .or_else(|| monitors.first())
        .map(|m| m.id.clone())
}

/// Pure, deterministic 5-layer Smart Hide evaluator (fully unit-testable).
pub fn evaluate_smart_hide(
    settings: &AppSettings,
    probe: &ForegroundProbe,
    monitors: &[MonitorWorkArea],
    now_epoch: i64,
) -> SmartHideDecision {
    // Layer 1: Explicit Do Not Disturb always overrides everything
    if let Some(until) = settings.dnd_until_epoch {
        if now_epoch < until {
            return SmartHideDecision {
                hide_vocab: true,
                hide_review: true,
                reason: Some("Đang bật Không làm phiền (DND)".to_string()),
            };
        }
    }

    if !settings.smart_hide_enabled {
        return SmartHideDecision::default();
    }

    // Never hide because of our own Control Center or Quick Dictionary window
    if probe.is_own_process {
        return SmartHideDecision::default();
    }

    // Layer 3 (global): Windows presentation mode / lock screen hides all monitors
    match probe.shell_state {
        ShellBusyState::PresentationMode => {
            return SmartHideDecision {
                hide_vocab: true,
                hide_review: true,
                reason: Some("Chế độ trình chiếu (Presentation Mode)".to_string()),
            };
        }
        ShellBusyState::UserAbsent => {
            return SmartHideDecision {
                hide_vocab: true,
                hide_review: true,
                reason: Some("Màn hình đang khóa / Screensaver".to_string()),
            };
        }
        _ => {}
    }

    // Layer 2: App Exclusion list (matched by lowercase .exe basename)
    let mut trigger_reason: Option<String> = None;
    let mut global_trigger = false;

    if let Some(matched_exe) =
        is_excluded_process(probe.process_name.as_deref(), &settings.excluded_processes)
    {
        trigger_reason = Some(format!("Ứng dụng loại trừ: {matched_exe}"));
    } else if probe.shell_state == ShellBusyState::FullscreenOrGame {
        trigger_reason = Some(
            probe
                .process_name
                .as_ref()
                .map(|p| format!("Toàn màn hình / Game: {p}"))
                .unwrap_or_else(|| "Ứng dụng toàn màn hình / Game".to_string()),
        );
        if probe.monitor_id.is_none() {
            global_trigger = true;
        }
    } else if probe.is_borderless_fullscreen {
        let is_shell = probe
            .window_class
            .as_deref()
            .map(is_desktop_shell_class)
            .unwrap_or(false);
        if !is_shell {
            trigger_reason = Some(
                probe
                    .process_name
                    .as_ref()
                    .map(|p| format!("Toàn màn hình: {p}"))
                    .unwrap_or_else(|| "Video / Ứng dụng toàn màn hình".to_string()),
            );
        }
    }

    let Some(reason) = trigger_reason else {
        return SmartHideDecision::default();
    };

    // Layer 5: Per-Monitor vs All-Monitors decision
    if settings.smart_hide_all_monitors || global_trigger || probe.monitor_id.is_none() {
        return SmartHideDecision {
            hide_vocab: true,
            hide_review: true,
            reason: Some(reason),
        };
    }

    let fg_mon = probe.monitor_id.as_deref();
    let vocab_mon = resolve_overlay_monitor_id(settings.vocab_overlay.monitor_id.as_deref(), monitors);
    // In unified single-overlay mode, in-place Quiz renders inside the Vocab overlay window,
    // so review Smart Hide MUST track vocab_overlay's monitor rather than a stale primary fallback!
    let review_target_mon = if settings.unified_single_overlay_v2 {
        settings.vocab_overlay.monitor_id.as_deref()
    } else {
        settings.review_overlay.monitor_id.as_deref()
    };
    let review_mon = resolve_overlay_monitor_id(review_target_mon, monitors);

    let hide_vocab = vocab_mon.as_deref() == fg_mon;
    let hide_review = review_mon.as_deref() == fg_mon;

    if !hide_vocab && !hide_review {
        SmartHideDecision::default()
    } else {
        SmartHideDecision {
            hide_vocab,
            hide_review,
            reason: Some(reason),
        }
    }
}

#[cfg(target_os = "windows")]
pub fn probe_foreground_context() -> ForegroundProbe {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP, QUNS_BUSY,
        QUNS_NOT_PRESENT, QUNS_PRESENTATION_MODE, QUNS_QUIET_TIME, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic,
    };

    let mut out = ForegroundProbe::default();

    unsafe {
        if let Ok(qstate) = SHQueryUserNotificationState() {
            out.shell_state = if qstate == QUNS_PRESENTATION_MODE {
                ShellBusyState::PresentationMode
            } else if qstate == QUNS_NOT_PRESENT {
                ShellBusyState::UserAbsent
            } else if qstate == QUNS_RUNNING_D3D_FULL_SCREEN || qstate == QUNS_BUSY {
                ShellBusyState::FullscreenOrGame
            } else if qstate == QUNS_ACCEPTS_NOTIFICATIONS
                || qstate == QUNS_QUIET_TIME
                || qstate == QUNS_APP
            {
                ShellBusyState::AcceptsNotifications
            } else {
                ShellBusyState::AcceptsNotifications
            };
        }

        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return out;
        }

        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == std::process::id() {
            out.is_own_process = true;
            return out;
        }

        // Read window class name (safe read-only query)
        let mut class_buf = [0u16; 128];
        let class_len = GetClassNameW(hwnd, &mut class_buf);
        if class_len > 0 {
            let cname = OsString::from_wide(&class_buf[..class_len as usize])
                .to_string_lossy()
                .to_string();
            out.window_class = Some(cname);
        }

        // Read process executable basename via limited-info handle (anti-cheat safe!)
        if pid != 0 {
            if let Ok(proc_handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut path_buf = [0u16; 520];
                let mut len = path_buf.len() as u32;
                if QueryFullProcessImageNameW(
                    proc_handle,
                    PROCESS_NAME_WIN32,
                    PWSTR(path_buf.as_mut_ptr()),
                    &mut len,
                )
                .is_ok()
                    && len > 0
                {
                    let full = OsString::from_wide(&path_buf[..len as usize])
                        .to_string_lossy()
                        .to_string();
                    out.process_name = Some(normalize_process_name(&full));
                }
                let _ = CloseHandle(proc_handle);
            }
        }

        // Resolve monitor & check borderless fullscreen geometry
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        if !hmon.0.is_null() {
            let mut mi = MONITORINFOEXW::default();
            mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
            if GetMonitorInfoW(hmon, &mut mi.monitorInfo as *mut _).as_bool() {
                let nul_pos = mi
                    .szDevice
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(mi.szDevice.len());
                let mon_id = OsString::from_wide(&mi.szDevice[..nul_pos])
                    .to_string_lossy()
                    .to_string();
                out.monitor_id = Some(mon_id);

                if !IsIconic(hwnd).as_bool() {
                    let mut wrect = RECT::default();
                    if GetWindowRect(hwnd, &mut wrect).is_ok() {
                        let m = mi.monitorInfo.rcMonitor;
                        out.is_borderless_fullscreen = rect_covers_monitor(
                            wrect.left, wrect.top, wrect.right, wrect.bottom, m.left, m.top,
                            m.right, m.bottom,
                        );
                    }
                }
            }
        }
    }

    out
}

#[cfg(not(target_os = "windows"))]
pub fn probe_foreground_context() -> ForegroundProbe {
    ForegroundProbe::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn two_monitors() -> Vec<MonitorWorkArea> {
        vec![
            MonitorWorkArea {
                id: r"\\.\DISPLAY1".to_string(),
                is_primary: true,
                left: 0,
                top: 0,
                right: 1920,
                bottom: 1032,
                scale_factor: 1.25,
            },
            MonitorWorkArea {
                id: r"\\.\DISPLAY2".to_string(),
                is_primary: false,
                left: 1920,
                top: 0,
                right: 3840,
                bottom: 1040,
                scale_factor: 1.0,
            },
        ]
    }

    #[test]
    fn test_smart_hide_per_monitor_game_vs_all_monitors_and_dnd() {
        let monitors = two_monitors();
        let mut settings = AppSettings::default();
        settings.unified_single_overlay_v2 = false;
        settings.vocab_overlay.monitor_id = Some(r"\\.\DISPLAY2".to_string());
        settings.review_overlay.monitor_id = Some(r"\\.\DISPLAY1".to_string());

        // Excluded game running on DISPLAY1 -> hides Review (on DISPLAY1) but keeps Vocab (on DISPLAY2)!
        let game_probe = ForegroundProbe {
            process_name: Some("cs2.exe".to_string()),
            window_class: Some("SDL_app".to_string()),
            monitor_id: Some(r"\\.\DISPLAY1".to_string()),
            is_borderless_fullscreen: true,
            shell_state: ShellBusyState::FullscreenOrGame,
            is_own_process: false,
        };
        let dec = evaluate_smart_hide(&settings, &game_probe, &monitors, 1000);
        assert!(!dec.hide_vocab);
        assert!(dec.hide_review);
        assert!(dec.reason.as_deref().unwrap_or("").contains("cs2.exe"));

        // When smart_hide_all_monitors = true -> hides both overlays
        settings.smart_hide_all_monitors = true;
        let dec_all = evaluate_smart_hide(&settings, &game_probe, &monitors, 1000);
        assert!(dec_all.hide_vocab && dec_all.hide_review);

        // Desktop shell (Progman/WorkerW) covering full monitor must NEVER trigger fullscreen hide!
        let desktop_probe = ForegroundProbe {
            process_name: Some("explorer.exe".to_string()),
            window_class: Some("Progman".to_string()),
            monitor_id: Some(r"\\.\DISPLAY1".to_string()),
            is_borderless_fullscreen: true,
            shell_state: ShellBusyState::AcceptsNotifications,
            is_own_process: false,
        };
        let dec_desk = evaluate_smart_hide(&settings, &desktop_probe, &monitors, 1000);
        assert!(!dec_desk.hide_vocab && !dec_desk.hide_review);

        // Explicit DND overrides even when smart_hide_enabled = false
        settings.smart_hide_enabled = false;
        settings.dnd_until_epoch = Some(2000);
        let dec_dnd = evaluate_smart_hide(&settings, &desktop_probe, &monitors, 1000);
        assert!(dec_dnd.hide_vocab && dec_dnd.hide_review);
        let dec_after = evaluate_smart_hide(&settings, &desktop_probe, &monitors, 2500);
        assert!(!dec_after.hide_vocab && !dec_after.hide_review);
    }

    #[test]
    fn test_borderless_fullscreen_rect_threshold() {
        assert!(rect_covers_monitor(0, 0, 1920, 1080, 0, 0, 1920, 1080));
        assert!(rect_covers_monitor(-2, -2, 1922, 1082, 0, 0, 1920, 1080));
        // Maximized normal window stops above taskbar -> NOT fullscreen!
        assert!(!rect_covers_monitor(0, 0, 1920, 1032, 0, 0, 1920, 1080));
    }

    #[test]
    fn test_smart_hide_unified_overlay_on_secondary_keeps_quiz_alive_during_primary_fullscreen() {
        let mut settings = AppSettings::default();
        settings.unified_single_overlay_v2 = true;
        settings.smart_hide_all_monitors = false;
        settings.vocab_overlay.monitor_id = Some(r"\\.\DISPLAY1".to_string());
        settings.review_overlay.monitor_id = None;

        let monitors = vec![
            MonitorWorkArea {
                id: r"\\.\DISPLAY5".to_string(),
                is_primary: true,
                left: 0,
                top: 0,
                right: 1920,
                bottom: 1032,
                scale_factor: 1.0,
            },
            MonitorWorkArea {
                id: r"\\.\DISPLAY1".to_string(),
                is_primary: false,
                left: -1920,
                top: 81,
                right: 0,
                bottom: 1101,
                scale_factor: 1.25,
            },
        ];

        let primary_fullscreen = ForegroundProbe {
            process_name: Some("chrome.exe".to_string()),
            window_class: Some("Chrome_WidgetWin_1".to_string()),
            monitor_id: Some(r"\\.\DISPLAY5".to_string()),
            is_borderless_fullscreen: true,
            shell_state: ShellBusyState::AcceptsNotifications,
            is_own_process: false,
        };

        let dec = evaluate_smart_hide(&settings, &primary_fullscreen, &monitors, 1000);
        assert!(!dec.hide_vocab, "Secondary monitor Vocab must stay visible during primary fullscreen");
        assert!(!dec.hide_review, "Secondary monitor unified Quiz must NOT be blocked during primary fullscreen");
    }
}
