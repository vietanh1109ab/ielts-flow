//! Phase 5 — Optional OpenAI-Compatible AI Deep Explanation Client.
//!
//! Security & Privacy Guarantees:
//!   - API Key is stored ONLY in Windows Credential Manager via `keyring` (NEVER in SQLite or JSON!).
//!   - Strict URL parsing rejects plain-HTTP remote endpoints (including host-prefix tricks like
//!     `http://localhost.evil.com` or userinfo tricks `http://localhost@evil.com`) and disables
//!     HTTP redirects so HTTPS->HTTP downgrade cannot leak the Bearer token.
//!   - NEVER called automatically on clipboard copy, hover, or word rotation; ONLY invoked when
//!     the user explicitly clicks "Giải thích sâu bằng AI".

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

const KEYRING_SERVICE: &str = "ielts-flow";
const KEYRING_USER: &str = "openai_api_key";

static AI_KEY_CACHED: OnceLock<AtomicBool> = OnceLock::new();

fn key_cache() -> &'static AtomicBool {
    AI_KEY_CACHED.get_or_init(|| AtomicBool::new(read_api_key_secure().is_some()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfig {
    pub enabled: bool,
    pub base_url: String,
    pub model: String,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            base_url: "https://api.openai.com/v1".to_string(),
            model: "gpt-4o-mini".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExplanationResponse {
    pub word: String,
    pub explanation_md: String,
    pub model_used: String,
    pub verification_status: String,
}

pub fn save_api_key_secure(api_key: &str) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return delete_api_key_secure();
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| format!("Keyring init failed: {e}"))?;
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Không lưu được API key vào Windows Credential Manager: {e}"))?;
    key_cache().store(true, Ordering::SeqCst);
    Ok(())
}

pub fn read_api_key_secure() -> Option<String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?;
    entry
        .get_password()
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Fast lock-free cached check used by UI state sync (avoids `CredReadW` on every broadcast).
pub fn has_api_key_secure() -> bool {
    key_cache().load(Ordering::SeqCst)
}

pub fn delete_api_key_secure() -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| format!("Keyring init failed: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            key_cache().store(false, Ordering::SeqCst);
            Ok(())
        }
        Err(e) => Err(format!("Không xóa được API key: {e}")),
    }
}

pub struct ValidatedAiEndpoint {
    pub url: String,
    pub is_loopback: bool,
}

/// Strictly parses `base_url` with `reqwest::Url::parse`:
/// - Permits `https://` to any valid host without credentials in URL
/// - Permits `http://` ONLY to exact loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) with no userinfo
pub fn validate_and_build_chat_url(base_url: &str) -> Result<ValidatedAiEndpoint, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL của AI API không được để trống.".to_string());
    }

    let mut parsed = reqwest::Url::parse(trimmed)
        .map_err(|e| format!("Base URL không hợp lệ: {e}"))?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Base URL không được chứa thông tin đăng nhập (user@host).".to_string());
    }

    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .ok_or_else(|| "Base URL thiếu tên miền (host).".to_string())?;

    let is_loopback = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]");
    match parsed.scheme() {
        "https" => {}
        "http" if is_loopback => {}
        _ => {
            return Err(
                "Chỉ chấp nhận HTTPS hoặc loopback cục bộ (localhost / 127.0.0.1 / [::1]) để bảo vệ API key."
                    .to_string(),
            );
        }
    }

    let path = parsed.path().trim_end_matches('/');
    if !path.ends_with("/chat/completions") {
        let new_path = if path.is_empty() {
            "/chat/completions".to_string()
        } else {
            format!("{path}/chat/completions")
        };
        parsed.set_path(&new_path);
    }

    Ok(ValidatedAiEndpoint {
        url: parsed.to_string(),
        is_loopback,
    })
}

pub async fn explain_word_with_ai(
    cfg: &AiConfig,
    word: &str,
    offline_meaning: Option<&str>,
) -> Result<AiExplanationResponse, String> {
    if !cfg.enabled {
        return Err(
            "AI API đang tắt. Mở Control Center -> Settings -> AI API để bật và cấu hình."
                .to_string(),
        );
    }
    let clean_word = word.trim();
    if clean_word.is_empty() || clean_word.len() > 80 {
        return Err("Từ cần giải thích không hợp lệ.".to_string());
    }

    let endpoint = validate_and_build_chat_url(&cfg.base_url)?;
    let api_key = read_api_key_secure();
    if api_key.is_none() && !endpoint.is_loopback {
        return Err(
            "Chưa lưu API Key trong Windows Credential Manager (Settings -> AI API).".to_string(),
        );
    }

    let model = if cfg.model.trim().is_empty() {
        "gpt-4o-mini"
    } else {
        cfg.model.trim()
    };

    let ctx_hint = offline_meaning
        .filter(|m| !m.trim().is_empty())
        .map(|m| format!(" (nghĩa từ điển offline: {m})"))
        .unwrap_or_default();

    let system_prompt = "Bạn là giảng viên IELTS giàu kinh nghiệm giải thích từ vựng bằng tiếng Việt ngắn gọn, rõ ràng, chính xác. Không bịa đặt. Trả lời bằng Markdown gọn gồm 4 mục: 1) Sắc thái nghĩa & ngữ cảnh dùng, 2) 3 Collocations IELTS tự nhiên, 3) Từ đồng nghĩa / paraphrase kèm khác biệt tinh tế, 4) Lỗi thường gặp của người Việt & 1 câu ví dụ Band 7.5+.";
    let user_prompt = format!("Giải thích sâu từ/cụm từ tiếng Anh: \"{clean_word}\"{ctx_hint}");

    let body = serde_json::json!({
        "model": model,
        "temperature": 0.3,
        "max_tokens": 420,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    });

    // Disable redirects strictly so a malicious/misconfigured endpoint cannot downgrade HTTPS -> HTTP
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let mut req = client.post(&endpoint.url).json(&body);
    if let Some(key) = api_key {
        req = req.bearer_auth(key);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Không kết nối được AI API: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        let err_txt = resp.text().await.unwrap_or_default();
        let brief = err_txt.chars().take(180).collect::<String>();
        return Err(format!("AI API trả lỗi HTTP {status}: {brief}"));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Phản hồi JSON từ AI không hợp lệ: {e}"))?;
    let content = json["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "AI API không trả nội dung giải thích.".to_string())?;

    Ok(AiExplanationResponse {
        word: clean_word.to_string(),
        explanation_md: content,
        model_used: model.to_string(),
        verification_status: "ai_draft".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ai_url_validation_blocks_prefix_and_userinfo_bypasses() {
        let ok1 = validate_and_build_chat_url("https://api.openai.com/v1").unwrap();
        assert_eq!(ok1.url, "https://api.openai.com/v1/chat/completions");
        assert!(!ok1.is_loopback);

        let ok2 = validate_and_build_chat_url("http://localhost:11434/v1/").unwrap();
        assert_eq!(ok2.url, "http://localhost:11434/v1/chat/completions");
        assert!(ok2.is_loopback);

        let ok3 = validate_and_build_chat_url("http://127.0.0.1:1234/v1").unwrap();
        assert!(ok3.is_loopback);

        let ok4 = validate_and_build_chat_url("https://openrouter.ai/api/v1/chat/completions").unwrap();
        assert_eq!(ok4.url, "https://openrouter.ai/api/v1/chat/completions");

        // Must reject plain HTTP remote hosts, prefix tricks, and userinfo tricks!
        assert!(validate_and_build_chat_url("http://evil.example.com/v1").is_err());
        assert!(validate_and_build_chat_url("http://localhost.evil.com/v1").is_err());
        assert!(validate_and_build_chat_url("http://127.0.0.1.nip.io/v1").is_err());
        assert!(validate_and_build_chat_url("http://localhost@evil.com/v1").is_err());
        assert!(validate_and_build_chat_url("https://user:pass@api.openai.com/v1").is_err());
        assert!(validate_and_build_chat_url("   ").is_err());
    }

    #[tokio::test]
    async fn test_explain_word_rejects_when_disabled() {
        let cfg = AiConfig::default();
        let err = explain_word_with_ai(&cfg, "significant", None)
            .await
            .unwrap_err();
        assert!(err.contains("AI API đang tắt"));
    }
}
