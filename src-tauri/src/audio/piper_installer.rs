//! 1-Click Offline Piper Neural TTS Voice Pack Downloader (UK & US).
//!
//! Downloads official open-source Piper binaries (`rhasspy/piper` MIT) and ONNX voices
//! (`rhasspy/piper-voices` — `en_GB-alba-medium` / `en_US-lessac-medium`) directly into
//! `%LOCALAPPDATA%\IeltsFlow\piper\` with atomic `.tmp` writes and Zip-Slip protection.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;

use futures_util::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::audio::Accent;

pub const PIPER_PROGRESS_EVENT: &str = "ieltsflow://piper-progress";
static PIPER_INSTALL_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
static TMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(1);

fn install_lock() -> &'static tokio::sync::Mutex<()> {
    PIPER_INSTALL_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

const PIPER_WINDOWS_ZIP_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";

const PIPER_UK_ONNX_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx";
const PIPER_UK_JSON_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json";

const PIPER_US_ONNX_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx";
const PIPER_US_JSON_URL: &str =
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PiperInstallProgress {
    pub accent: String,
    pub stage: String,
    pub percent: u32,
    pub message: String,
}

fn emit_progress(app: &AppHandle, accent: Accent, stage: &str, percent: u32, message: &str) {
    let _ = app.emit(
        PIPER_PROGRESS_EVENT,
        PiperInstallProgress {
            accent: accent.as_tag().to_string(),
            stage: stage.to_string(),
            percent,
            message: message.to_string(),
        },
    );
}

async fn download_file_atomic(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    on_pct: impl Fn(u32),
) -> Result<(), String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Lỗi tải xuống {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} khi tải {url}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let seq = TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = dest.with_extension(format!("part.{}.{seq}", std::process::id()));
    let _ = std::fs::remove_file(&tmp);

    let mut file = std::fs::File::create(&tmp).map_err(|e| format!("Tạo tệp tạm lỗi: {e}"))?;
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut last_pct = 0u32;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("Lỗi đọc dữ liệu tải: {e}")
        })?;
        file.write_all(&bytes).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("Lỗi ghi đĩa: {e}")
        })?;
        downloaded += bytes.len() as u64;
        if total > 0 {
            let pct = ((downloaded * 100) / total).min(100) as u32;
            if pct >= last_pct + 4 || pct == 100 {
                last_pct = pct;
                on_pct(pct);
            }
        }
    }
    file.flush().map_err(|e| format!("Flush lỗi: {e}"))?;
    drop(file);

    if dest.exists() {
        let _ = std::fs::remove_file(dest);
    }
    std::fs::rename(&tmp, dest).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Không thể hoàn tất tệp: {e}")
    })
}

fn extract_piper_zip_safely(zip_path: &Path, piper_dir: &Path) -> Result<(), String> {
    let file = std::fs::File::open(zip_path).map_err(|e| format!("Mở zip lỗi: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Đọc zip lỗi: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("Zip entry lỗi: {e}"))?;
        let Some(enclosed) = entry.enclosed_name() else {
            // Skip any path-traversal Zip-Slip entry safely
            continue;
        };
        // Strip leading `piper/` directory inside the official Windows archive so `piper.exe` sits at piper_dir/piper.exe
        let rel: PathBuf = enclosed
            .strip_prefix("piper")
            .unwrap_or(&enclosed)
            .to_path_buf();
        if rel.as_os_str().is_empty() {
            continue;
        }
        let target = piper_dir.join(&rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&target).map_err(|e| format!("Tạo thư mục lỗi: {e}"))?;
        } else {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("Tạo thư mục cha lỗi: {e}"))?;
            }
            let mut out = std::fs::File::create(&target).map_err(|e| format!("Giải nén lỗi: {e}"))?;
            std::io::copy(&mut entry, &mut out).map_err(|e| format!("Ghi tệp giải nén lỗi: {e}"))?;
        }
    }
    Ok(())
}

pub async fn install_piper_voice_pack(
    app: &AppHandle,
    data_dir: &Path,
    accent: Accent,
) -> Result<String, String> {
    // Single-flight guard prevents concurrent installs from clobbering engine extraction / temp files!
    let _guard = install_lock()
        .try_lock()
        .map_err(|_| "Đang có tiến trình tải Piper TTS khác chạy — vui lòng chờ hoàn tất.".to_string())?;

    let piper_dir = data_dir.join("piper");
    std::fs::create_dir_all(&piper_dir).map_err(|e| format!("Tạo thư mục piper lỗi: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("IeltsFlow/1.0.0")
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| format!("HTTP client lỗi: {e}"))?;

    let piper_exe = piper_dir.join("piper.exe");
    let engine_sentinel = piper_dir.join(".engine_ready");
    if !piper_exe.exists() || !engine_sentinel.exists() {
        emit_progress(app, accent, "engine", 5, "Đang tải bộ máy Piper TTS Windows (~20 MB)...");
        let zip_path = piper_dir.join("piper_windows_amd64.zip");
        download_file_atomic(&client, PIPER_WINDOWS_ZIP_URL, &zip_path, |p| {
            emit_progress(
                app,
                accent,
                "engine",
                5 + (p * 35) / 100,
                &format!("Đang tải Piper TTS ({p}%)..."),
            );
        })
        .await?;

        emit_progress(app, accent, "extract", 42, "Đang giải nén Piper TTS...");
        let z_clone = zip_path.clone();
        let d_clone = piper_dir.clone();
        tokio::task::spawn_blocking(move || extract_piper_zip_safely(&z_clone, &d_clone))
            .await
            .map_err(|e| format!("Lỗi tác vụ giải nén: {e}"))??;
        let _ = std::fs::remove_file(&zip_path);
        if !piper_exe.exists() {
            return Err("Giải nén thành công nhưng không thấy piper.exe".to_string());
        }
        let _ = std::fs::write(&engine_sentinel, b"ok");
    }

    let (onnx_url, json_url, model_stem, label) = match accent {
        Accent::Uk => (
            PIPER_UK_ONNX_URL,
            PIPER_UK_JSON_URL,
            "en_GB-alba-medium",
            "Anh-Anh (UK · Alba Neural)",
        ),
        Accent::Us => (
            PIPER_US_ONNX_URL,
            PIPER_US_JSON_URL,
            "en_US-lessac-medium",
            "Anh-Mỹ (US · Lessac Neural)",
        ),
    };

    emit_progress(app, accent, "model", 48, &format!("Đang tải cấu hình giọng {label}..."));
    download_file_atomic(
        &client,
        json_url,
        &piper_dir.join(format!("{model_stem}.onnx.json")),
        |_| {},
    )
    .await?;

    emit_progress(app, accent, "model", 52, &format!("Đang tải mô hình giọng {label} (~60 MB)..."));
    download_file_atomic(
        &client,
        onnx_url,
        &piper_dir.join(format!("{model_stem}.onnx")),
        |p| {
            emit_progress(
                app,
                accent,
                "model",
                52 + (p * 46) / 100,
                &format!("Đang tải giọng {label} ({p}%)..."),
            );
        },
    )
    .await?;

    emit_progress(app, accent, "done", 100, &format!("Đã cài xong giọng {label} (100% offline)!"));
    Ok(format!("Đã cài đặt thành công giọng {label}"))
}
