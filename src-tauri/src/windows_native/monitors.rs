use serde::{Deserialize, Serialize};

use crate::overlay::geometry::MonitorWorkArea;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfoDto {
    pub id: String,
    pub friendly_name: String,
    pub position_label: String,
    pub is_primary: bool,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    pub scale_factor: f64,
    pub recommended_left_half: bool,
}

pub fn list_monitor_dtos() -> Vec<MonitorInfoDto> {
    let monitors = enumerate_monitors();
    let primary = monitors
        .iter()
        .find(|m| m.is_primary)
        .or_else(|| monitors.first())
        .cloned();

    monitors
        .into_iter()
        .enumerate()
        .map(|(idx, m)| {
            let width = (m.right - m.left).max(1);
            let height = (m.bottom - m.top).max(1);
            let (position_label, is_left_secondary) = if m.is_primary {
                ("Màn hình chính".to_string(), false)
            } else if let Some(ref p) = primary {
                if m.right <= p.left + 120 {
                    ("Màn phụ bên trái (Laptop)".to_string(), true)
                } else if m.left >= p.right - 120 {
                    ("Màn phụ bên phải".to_string(), false)
                } else if m.bottom <= p.top + 120 {
                    ("Màn phụ phía trên".to_string(), false)
                } else {
                    ("Màn hình phụ".to_string(), false)
                }
            } else {
                ("Màn hình phụ".to_string(), false)
            };

            let short_dev = m.id.trim_start_matches("\\\\.\\");
            let friendly_name = if m.is_primary {
                format!("Màn chính ({short_dev})")
            } else {
                format!("Màn phụ {} ({short_dev})", idx + 1)
            };

            MonitorInfoDto {
                id: m.id,
                friendly_name,
                position_label,
                is_primary: m.is_primary,
                left: m.left,
                top: m.top,
                width,
                height,
                scale_factor: m.scale_factor,
                recommended_left_half: is_left_secondary,
            }
        })
        .collect()
}

#[cfg(target_os = "windows")]
pub fn enumerate_monitors() -> Vec<MonitorWorkArea> {
    use std::ptr::null_mut;
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
    };
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::MONITORINFOF_PRIMARY;

    unsafe extern "system" fn enum_proc(
        hmonitor: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<MonitorWorkArea>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;

        if GetMonitorInfoW(hmonitor, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO).as_bool() {
            let end = info
                .szDevice
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.szDevice.len());
            let device_id = String::from_utf16_lossy(&info.szDevice[..end]);

            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let scale_factor = if GetDpiForMonitor(hmonitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
                && dpi_x >= 96
            {
                (dpi_x as f64) / 96.0
            } else {
                1.0
            };

            let work = info.monitorInfo.rcWork;
            list.push(MonitorWorkArea {
                id: device_id,
                is_primary: (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY) != 0,
                left: work.left,
                top: work.top,
                right: work.right,
                bottom: work.bottom,
                scale_factor,
            });
        }
        BOOL(1)
    }

    let mut monitors: Vec<MonitorWorkArea> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(
            HDC(null_mut()),
            None,
            Some(enum_proc),
            LPARAM(&mut monitors as *mut Vec<MonitorWorkArea> as isize),
        );
    }

    if monitors.is_empty() {
        monitors.push(MonitorWorkArea {
            id: "DEFAULT_PRIMARY".to_string(),
            is_primary: true,
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1032,
            scale_factor: 1.0,
        });
    }

    monitors
}

#[cfg(not(target_os = "windows"))]
pub fn enumerate_monitors() -> Vec<MonitorWorkArea> {
    vec![MonitorWorkArea {
        id: "DEFAULT_PRIMARY".to_string(),
        is_primary: true,
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1032,
        scale_factor: 1.0,
    }]
}

/// Resolves the physical monitor device ID (`rcMonitor`) containing screen point `(x, y)`
/// so dragging an overlay over a taskbar still attributes to the correct display!
#[cfg(target_os = "windows")]
pub fn monitor_id_for_point(x: i32, y: i32) -> Option<String> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST,
    };

    unsafe {
        let hmon = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
        if hmon.0.is_null() {
            return None;
        }
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO).as_bool() {
            let end = info
                .szDevice
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.szDevice.len());
            return Some(String::from_utf16_lossy(&info.szDevice[..end]));
        }
        None
    }
}

#[cfg(not(target_os = "windows"))]
pub fn monitor_id_for_point(_x: i32, _y: i32) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_enumerate_monitors_returns_valid_primary() {
        let monitors = enumerate_monitors();
        assert!(!monitors.is_empty());
        let primary = monitors
            .iter()
            .find(|m| m.is_primary)
            .unwrap_or(&monitors[0]);
        assert!(primary.right > primary.left);
        assert!(primary.bottom > primary.top);
        assert!(primary.scale_factor >= 1.0);
    }
}
