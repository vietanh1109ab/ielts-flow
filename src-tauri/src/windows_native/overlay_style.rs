use tauri::{AppHandle, WebviewWindow};

use crate::overlay::geometry::PhysicalRect;

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetAncestor, GetForegroundWindow, GetWindowLongPtrW,
        GetWindowThreadProcessId, IsWindow, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos,
        ShowWindow, GA_ROOT, GWL_EXSTYLE, HWND_TOPMOST, MA_ACTIVATE, MA_NOACTIVATE,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_HIDE,
        SW_SHOWNOACTIVATE, WA_INACTIVE, WM_ACTIVATE, WM_CREATE, WM_DISPLAYCHANGE, WM_DPICHANGED,
        WM_MOUSEACTIVATE, WM_PARENTNOTIFY, WM_SETTINGCHANGE, WS_EX_APPWINDOW, WS_EX_LAYERED,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };

    const SUBCLASS_ID_TOP_LEVEL: usize = 0x4946_0001;
    const SUBCLASS_ID_CHILD_NO_ACTIVATE: usize = 0x4946_0002;

    static DISPLAY_SYNC_APP: OnceLock<AppHandle> = OnceLock::new();
    /// Only the exact Review HWND stored here is permitted to receive keyboard/mouse focus,
    /// and ONLY while the user explicitly opted into Typing Recall (`Alt+T` or clicking input).
    static TYPING_FOCUS_HWND: AtomicIsize = AtomicIsize::new(0);

    pub fn register_display_change_app_handle(app: AppHandle) {
        let _ = DISPLAY_SYNC_APP.set(app);
    }

    pub fn clear_typing_focus_flag() {
        TYPING_FOCUS_HWND.store(0, Ordering::SeqCst);
    }

    fn extract_hwnd(window: &WebviewWindow) -> Result<HWND, String> {
        let raw = window.hwnd().map_err(|e| format!("hwnd error: {e}"))?;
        Ok(HWND(raw.0 as *mut c_void))
    }

    fn is_typing_focus_allowed_for(hwnd: HWND) -> bool {
        let allowed = TYPING_FOCUS_HWND.load(Ordering::SeqCst);
        if allowed == 0 {
            return false;
        }
        let root = unsafe { GetAncestor(hwnd, GA_ROOT) };
        (hwnd.0 as isize) == allowed || (root.0 as isize) == allowed
    }

    unsafe extern "system" fn top_level_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        match msg {
            WM_MOUSEACTIVATE => {
                if is_typing_focus_allowed_for(hwnd) {
                    return LRESULT(MA_ACTIVATE as isize);
                }
                return LRESULT(MA_NOACTIVATE as isize);
            }
            WM_PARENTNOTIFY => {
                // Re-subclass late-spawned WebView2 child HWNDs (Chrome_WidgetWin_1 / RenderWidgetHost)
                if (wparam.0 & 0xFFFF) == (WM_CREATE as usize) {
                    subclass_child_windows(hwnd);
                }
            }
            WM_ACTIVATE => {
                // If user clicks outside ReviewOverlay while in opt-in typing mode, cleanly exit typing
                // WITHOUT stealing focus back from the window the user just clicked!
                let active_state = (wparam.0 & 0xFFFF) as u32;
                if active_state == WA_INACTIVE
                    && TYPING_FOCUS_HWND.load(Ordering::SeqCst) == (hwnd.0 as isize)
                {
                    TYPING_FOCUS_HWND.store(0, Ordering::SeqCst);
                    if let Some(app) = DISPLAY_SYNC_APP.get() {
                        let app_clone = app.clone();
                        tauri::async_runtime::spawn(async move {
                            crate::commands::handle_review_typing_blur(&app_clone);
                        });
                    }
                }
            }
            WM_DISPLAYCHANGE | WM_DPICHANGED | WM_SETTINGCHANGE => {
                if let Some(app) = DISPLAY_SYNC_APP.get() {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = crate::commands::sync_windows_and_broadcast(&app_clone);
                    });
                }
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    unsafe extern "system" fn child_no_activate_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        if msg == WM_MOUSEACTIVATE {
            if is_typing_focus_allowed_for(hwnd) {
                return LRESULT(MA_ACTIVATE as isize);
            }
            return LRESULT(MA_NOACTIVATE as isize);
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    unsafe extern "system" fn enum_child_proc(child: HWND, _lparam: LPARAM) -> BOOL {
        let _ = SetWindowSubclass(
            child,
            Some(child_no_activate_subclass_proc),
            SUBCLASS_ID_CHILD_NO_ACTIVATE,
            0,
        );
        BOOL(1)
    }

    pub fn subclass_child_windows(hwnd: HWND) {
        unsafe {
            let _ = EnumChildWindows(hwnd, Some(enum_child_proc), LPARAM(0));
        }
    }

    /// Pure Win32 management of overlay extended styles — intentionally avoids
    /// `tao::set_ignore_cursor_events`, which asynchronously clobbers `GWL_EXSTYLE`
    /// and hides windows whose internal `WindowFlags::VISIBLE` is false.
    pub fn enforce_overlay_ex_style(
        window: &WebviewWindow,
        click_through: bool,
    ) -> Result<(), String> {
        let hwnd = extract_hwnd(window)?;
        let allow_focus = is_typing_focus_allowed_for(hwnd);
        unsafe {
            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            ex_style &= !(WS_EX_APPWINDOW.0 as isize);
            ex_style |= (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0) as isize;
            if allow_focus {
                ex_style &= !(WS_EX_NOACTIVATE.0 as isize);
            } else {
                ex_style |= WS_EX_NOACTIVATE.0 as isize;
            }
            if click_through {
                ex_style |= (WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0) as isize;
            } else {
                ex_style &= !((WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0) as isize);
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
        subclass_child_windows(hwnd);
        Ok(())
    }

    /// Explicitly opts the Review window into keyboard focus for Type 6 (Typing Recall),
    /// using WebView2's native `MoveFocus(PROGRAMMATIC)` + `AttachThreadInput` fallback to beat
    /// Windows Foreground Lock cleanly, and returns the previously active HWND for restoration.
    pub fn enter_opt_in_typing_focus(window: &WebviewWindow) -> Option<isize> {
        let Ok(hwnd) = extract_hwnd(window) else {
            return None;
        };
        let prev = unsafe { GetForegroundWindow() };
        let prev_raw = if !prev.0.is_null() && prev != hwnd {
            Some(prev.0 as isize)
        } else {
            None
        };

        TYPING_FOCUS_HWND.store(hwnd.0 as isize, Ordering::SeqCst);
        let _ = enforce_overlay_ex_style(window, false);

        unsafe {
            if !SetForegroundWindow(hwnd).as_bool() && !prev.0.is_null() {
                let fg_tid = GetWindowThreadProcessId(prev, None);
                let cur_tid = GetCurrentThreadId();
                if fg_tid != 0 && fg_tid != cur_tid {
                    let attached = AttachThreadInput(cur_tid, fg_tid, true).as_bool();
                    let _ = SetForegroundWindow(hwnd);
                    if attached {
                        let _ = AttachThreadInput(cur_tid, fg_tid, false);
                    }
                }
            }
        }

        // Move focus directly into WebView2 host (bypasses tao's WindowFlags::VISIBLE no-op!)
        let _ = window.with_webview(|wv| unsafe {
            let _ = wv.controller().MoveFocus(Default::default());
        });

        prev_raw
    }

    /// Immediately revokes typing focus from the Review window, re-applies `WS_EX_NOACTIVATE`,
    /// and optionally restores foreground focus back to `prev_hwnd`.
    pub fn exit_opt_in_typing_focus(window: Option<&WebviewWindow>, prev_hwnd: Option<isize>) {
        TYPING_FOCUS_HWND.store(0, Ordering::SeqCst);
        if let Some(win) = window {
            let _ = enforce_overlay_ex_style(win, false);
        }
        if let Some(raw) = prev_hwnd {
            if raw != 0 {
                let target = HWND(raw as *mut c_void);
                unsafe {
                    if IsWindow(target).as_bool() {
                        let _ = SetForegroundWindow(target);
                    }
                }
            }
        }
    }

    pub fn apply_overlay_window_styles(window: &WebviewWindow) -> Result<(), String> {
        let hwnd = extract_hwnd(window)?;
        unsafe {
            let _ = SetWindowSubclass(
                hwnd,
                Some(top_level_subclass_proc),
                SUBCLASS_ID_TOP_LEVEL,
                0,
            );
        }
        enforce_overlay_ex_style(window, false)
    }

    pub fn set_click_through(window: &WebviewWindow, enabled: bool) -> Result<(), String> {
        enforce_overlay_ex_style(window, enabled)
    }

    pub fn show_without_focus(window: &WebviewWindow, click_through: bool) -> Result<(), String> {
        enforce_overlay_ex_style(window, click_through)?;
        let hwnd = extract_hwnd(window)?;
        let _ = window.with_webview(|wv| unsafe {
            let controller = wv.controller();
            if let Ok(core) = controller.CoreWebView2() {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                };
                use windows_core::Interface;
                if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                    let _ = wv3.Resume();
                }
                if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                    let _ = wv19.SetMemoryUsageTargetLevel(
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
                    );
                }
            }
            let _ = controller.SetIsVisible(true);
        });
        unsafe {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
        enforce_overlay_ex_style(window, click_through)
    }

    pub fn hide_overlay(window: &WebviewWindow) -> Result<(), String> {
        let hwnd = extract_hwnd(window)?;
        let _ = window.with_webview(|wv| unsafe {
            let controller = wv.controller();
            let _ = controller.SetIsVisible(false);
            if let Ok(core) = controller.CoreWebView2() {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2_19, ICoreWebView2_3, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
                };
                use webview2_com::TrySuspendCompletedHandler;
                use windows_core::Interface;
                if let Ok(wv19) = core.cast::<ICoreWebView2_19>() {
                    let _ = wv19.SetMemoryUsageTargetLevel(
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
                    );
                }
                if let Ok(wv3) = core.cast::<ICoreWebView2_3>() {
                    let handler = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
                    let _ = wv3.TrySuspend(&handler);
                }
            }
        });
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
        Ok(())
    }

    pub fn apply_physical_rect(window: &WebviewWindow, rect: PhysicalRect) -> Result<(), String> {
        let hwnd = extract_hwnd(window)?;
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                rect.x,
                rect.y,
                rect.width as i32,
                rect.height as i32,
                SWP_NOACTIVATE,
            );
        }
        Ok(())
    }
}

#[cfg(target_os = "windows")]
pub use win::{
    apply_overlay_window_styles, apply_physical_rect, clear_typing_focus_flag,
    enter_opt_in_typing_focus, exit_opt_in_typing_focus, hide_overlay,
    register_display_change_app_handle, set_click_through, show_without_focus,
};

#[cfg(not(target_os = "windows"))]
pub fn register_display_change_app_handle(_app: AppHandle) {}

#[cfg(not(target_os = "windows"))]
pub fn clear_typing_focus_flag() {}

#[cfg(not(target_os = "windows"))]
pub fn apply_overlay_window_styles(_window: &WebviewWindow) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn set_click_through(window: &WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn show_without_focus(window: &WebviewWindow, _click_through: bool) -> Result<(), String> {
    window.show().map_err(|e| e.to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn hide_overlay(window: &WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[cfg(not(target_os = "windows"))]
pub fn apply_physical_rect(_window: &WebviewWindow, _rect: PhysicalRect) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn enter_opt_in_typing_focus(_window: &WebviewWindow) -> Option<isize> {
    None
}

#[cfg(not(target_os = "windows"))]
pub fn exit_opt_in_typing_focus(_window: Option<&WebviewWindow>, _prev_hwnd: Option<isize>) {}
