//! Safe local-only Windows clipboard text & cursor position reader for Quick Dictionary.
//!
//! Privacy guarantee: Clipboard text is ONLY read locally on explicit user hotkey (`Alt+Shift+D`),
//! sanitized to a single lookup word/short phrase (<= 64 chars), and NEVER auto-sent to any AI API.

/// Sanitizes raw clipboard text into a clean lookup query (returns None if empty, URL, code, or too long).
pub fn sanitize_clipboard_lookup(raw: &str) -> Option<String> {
    let first_line = raw.lines().find(|l| !l.trim().is_empty())?.trim();
    if first_line.is_empty() || first_line.len() > 80 {
        return None;
    }
    let low = first_line.to_ascii_lowercase();
    if low.starts_with("http://") || low.starts_with("https://") || low.contains("://") {
        return None;
    }
    // Strip surrounding quotes and punctuation while preserving letters, spaces, hyphens, apostrophes
    let cleaned: String = first_line
        .trim_matches(|c: char| !c.is_ascii_alphanumeric())
        .chars()
        .filter(|c| c.is_ascii_alphabetic() || *c == ' ' || *c == '-' || *c == '\'')
        .collect();
    let collapsed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if collapsed.is_empty() || collapsed.len() > 64 || collapsed.split_whitespace().count() > 5 {
        return None;
    }
    Some(collapsed)
}

#[cfg(target_os = "windows")]
pub fn read_clipboard_text_local() -> Option<String> {
    use windows::Win32::Foundation::{HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    const CF_UNICODETEXT: u32 = 13;

    unsafe {
        // Brief retry loop in case another app just finished Ctrl+C and holds clipboard for a few ms
        let mut opened = false;
        for _ in 0..3 {
            if OpenClipboard(None).is_ok() {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(12));
        }
        if !opened {
            return None;
        }
        let result = (|| -> Option<String> {
            let handle: HANDLE = GetClipboardData(CF_UNICODETEXT).ok()?;
            if handle.0.is_null() {
                return None;
            }
            let hglobal = HGLOBAL(handle.0);
            let max_units = (GlobalSize(hglobal) / 2).min(512);
            if max_units == 0 {
                return None;
            }
            let ptr = GlobalLock(hglobal) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while len < max_units && *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(hglobal);
            Some(text)
        })();
        let _ = CloseClipboard();
        result
    }
}

#[cfg(not(target_os = "windows"))]
pub fn read_clipboard_text_local() -> Option<String> {
    None
}

#[cfg(target_os = "windows")]
pub fn get_cursor_screen_pos() -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut pt = POINT::default();
    unsafe {
        if GetCursorPos(&mut pt).is_ok() {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_cursor_screen_pos() -> Option<(i32, i32)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_clipboard_lookup_filters_urls_code_and_punctuation() {
        assert_eq!(
            sanitize_clipboard_lookup("  \"Significant.\"  "),
            Some("Significant".to_string())
        );
        assert_eq!(
            sanitize_clipboard_lookup("carry out\nextra lines ignored"),
            Some("carry out".to_string())
        );
        assert_eq!(sanitize_clipboard_lookup("https://example.com/secret"), None);
        assert_eq!(
            sanitize_clipboard_lookup("This is a very long private paragraph that should never be looked up automatically"),
            None
        );
    }
}
