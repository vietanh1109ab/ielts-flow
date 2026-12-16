//! Win32 Idle Detection via `GetLastInputInfo` + 32-bit wraparound-safe `GetTickCount`.
//! Zero hooks, zero DLL injection — pure read-only Windows API query.

#[cfg(target_os = "windows")]
pub fn get_system_idle_ms() -> u64 {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    let mut lii = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    let ok = unsafe { GetLastInputInfo(&mut lii).as_bool() };
    if !ok {
        return 0;
    }
    let now_tick = unsafe { GetTickCount() };
    // Wrapping subtraction handles 49.7-day 32-bit tick counter rollover safely
    now_tick.wrapping_sub(lii.dwTime) as u64
}

#[cfg(not(target_os = "windows"))]
pub fn get_system_idle_ms() -> u64 {
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_system_idle_ms_returns_sane_value() {
        let idle = get_system_idle_ms();
        // Should never overflow or return absurd multi-month garbage on live Windows host
        assert!(idle < 30 * 24 * 3600 * 1000);
    }
}
