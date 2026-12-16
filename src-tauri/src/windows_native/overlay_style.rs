use tauri::{AppHandle, WebviewWindow};

use crate::overlay::geometry::PhysicalRect;

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_EXSTYLE, HWND_TOPMOST, MA_NOACTIVATE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, WM_DISPLAYCHANGE, WM_DPICHANGED,
        WM_MOUSEACTIVATE, WM_SETTINGCHANGE, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };

    const SUBCLASS_ID_TOP_LEVEL: usize = 0x4946_0001;
    const SUBCLASS_ID_CHILD_NO_ACTIVATE: usize = 0x4946_0002;

    static DISPLAY_SYNC_APP: OnceLock<AppHandle> = OnceLock::new();

    pub fn register_display_change_app_handle(app: AppHandle) {
        let _ = DISPLAY_SYNC_APP.set(app);
    }

    fn extract_hwnd(window: &WebviewWindow) -> Result<HWND, String> {
        let raw = window.hwnd().map_err(|e| format!("hwnd error: {e}"))?;
        Ok(HWND(raw.0 as *mut c_void))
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
            WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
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
            return LRESULT(MA_NOACTIVATE as isize);
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    unsafe extern "system" fn enum_child_proc(child: HWND, _lparam: LPARAM) -> BOOL {
        // Idempotent by (hwnd, pfnSubclass, uIdSubclass) in comctl32 SetWindowSubclass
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
        unsafe {
            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            ex_style &= !(WS_EX_APPWINDOW.0 as isize);
            ex_style |= (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) as isize;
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
            let _ = wv.controller().SetIsVisible(true);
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
            let _ = wv.controller().SetIsVisible(false);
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
    apply_overlay_window_styles, apply_physical_rect, hide_overlay,
    register_display_change_app_handle, set_click_through, show_without_focus,
};

#[cfg(not(target_os = "windows"))]
pub fn register_display_change_app_handle(_app: AppHandle) {}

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
