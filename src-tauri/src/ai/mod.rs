//! Phase 5 — Optional OpenAI-Compatible AI Deep Explanation Client.
//!
//! Security & Privacy Guarantees:
//!   - API Key is stored ONLY in Windows Credential Manager via `keyring` (NEVER in SQLite or JSON!).
//!   - NEVER called automatically on clipboard copy, hover, or word rotation; ONLY invoked when
//!     the user explicitly clicks "Giải thích sâu bằng AI" in Quick Dictionary or Control Center.

use serde::{Deserialize, Serialize};

const KEYRING_SERVICE: &str = "ielts-flow";
const KEYRING_USER: &str = "openai_api_key";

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
        .map_err(|e| format!("Không lưu được API key vào Windows Credential Manager: {e}"))
}

pub fn read_api_key_secure() -> Option<String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?;
    entry
        .get_password()
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn has_api_key_secure() -> bool {
    read_api_key_secure().is_some()
}

pub fn delete_api_key_secure() -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|e| format!("Keyring init failed: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Không xóa được API key: {e}")),
    }
}

pub fn build_chat_completions_url(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Base URL của AI API không được để trống.".to_string());
    }
    if !(trimmed.starts_with("https://")
        || trimmed.starts_with("http://localhost")
        || trimmed.starts_with("http://127.0.0.1"))
    {
        return Err(
            "Chỉ chấp nhận HTTPS hoặc localhost/127.0.0.1 (ví dụ Ollama / LM Studio) để bảo vệ API key."
                .to_string(),
        );
    }
    if trimmed.ends_with("/chat/completions") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("{trimmed}/chat/completions"))
    }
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

    let endpoint = build_chat_completions_url(&cfg.base_url)?;
    let is_local = endpoint.starts_with("http://localhost") || endpoint.starts_with("http://127.0.0.1");
    let api_key = read_api_key_secure();
    if api_key.is_none() && !is_local {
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

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let mut req = client.post(&endpoint).json(&body);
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
    fn test_ai_url_validation_allows_https_and_localhost_only() {
        assert_eq!(
            build_chat_completions_url("https://api.openai.com/v1").unwrap(),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            build_chat_completions_url("http://localhost:11434/v1/").unwrap(),
            "http://localhost:11434/v1/chat/completions"
        );
        assert_eq!(
            build_chat_completions_url("https://openrouter.ai/api/v1/chat/completions").unwrap(),
            "https://openrouter.ai/api/v1/chat/completions"
        );
        // Plain HTTP remote endpoint must be rejected to protect API key in transit
        assert!(build_chat_completions_url("http://evil.example.com/v1").is_err());
        assert!(build_chat_completions_url("   ").is_err());
    }

    #[tokio::test]
    async fn test_explain_word_rejects_when_disabled() {
        let cfg = AiConfig::default(); // enabled = false
        let err = explain_word_with_ai(&cfg, "significant", None)
            .await
            .unwrap_err();
        assert!(err.contains("AI API đang tắt"));
    }
}
