//! 3-Tier Offline-First UK/US Audio Pronunciation Service:
//!   Tier 1: Local Audio Cache (`%LOCALAPPDATA%\IeltsFlow\audio_cache\`) -> instant `rodio` playback (~0ms)
//!   Tier 2: Optional Local Piper Neural TTS (`%LOCALAPPDATA%\IeltsFlow\piper\`) -> natural UK/US offline WAV -> cached
//!   Tier 3: Native Windows WinRT `Windows.Media.SpeechSynthesis` (OneCore offline voices) -> cached & played
//!
//! Safety guarantees:
//!   - Runs on a dedicated MTA-initialized background worker thread (prevents cpal STA / WinRT deadlock).
//!   - Latest-wins playback cancellation prevents rapid clicks from chaining endlessly.
//!   - NEVER caches fallback `en-US` audio under a `*_uk.wav` filename (prevents Tier 1 UK cache poisoning).
//!   - Atomic `.tmp` write + RIFF header verification + corrupt-cache eviction.
//!   - Piper spawns with `CREATE_NO_WINDOW` (zero console flash, zero focus theft).

pub mod piper_installer;

use std::fs::File;
use std::io::BufReader;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Accent {
    Uk,
    Us,
}

impl Accent {
    pub fn as_tag(self) -> &'static str {
        match self {
            Accent::Uk => "uk",
            Accent::Us => "us",
        }
    }

    pub fn bcp47(self) -> &'static str {
        match self {
            Accent::Uk => "en-gb",
            Accent::Us => "en-us",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCapabilityStatus {
    pub winrt_uk_installed: bool,
    pub winrt_us_installed: bool,
    pub piper_uk_installed: bool,
    pub piper_us_installed: bool,
    pub cache_dir: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPlayResponse {
    pub ok: bool,
    pub tier_used: String,
    pub used_fallback_accent: bool,
    pub message: Option<String>,
}

struct AudioJob {
    gen_id: u64,
    text: String,
    accent: Accent,
}

pub struct AudioService {
    cache_dir: PathBuf,
    piper_dir: PathBuf,
    winrt_uk_installed: bool,
    winrt_us_installed: bool,
    latest_gen: Arc<AtomicU64>,
    tx: SyncSender<AudioJob>,
}

impl AudioService {
    pub fn new(app_data_dir: &Path) -> Self {
        let cache_dir = app_data_dir.join("audio_cache");
        let piper_dir = app_data_dir.join("piper");
        let _ = std::fs::create_dir_all(&cache_dir);
        let (winrt_uk_installed, winrt_us_installed) = detect_winrt_english_voices();

        let worker_cache = cache_dir.clone();
        let worker_piper = piper_dir.clone();
        let latest_gen = Arc::new(AtomicU64::new(0));
        let worker_gen = Arc::clone(&latest_gen);
        // Bounded channel prevents unbounded memory growth under spam clicks
        let (tx, rx) = mpsc::sync_channel::<AudioJob>(8);

        std::thread::Builder::new()
            .name("ieltsflow-audio".to_string())
            .spawn(move || {
                // Initialize COM as MTA before cpal/rodio or WinRT run on this thread!
                // cpal tolerates RPC_E_CHANGED_MODE, while WinRT async .get() requires MTA (not unpumped STA).
                #[cfg(target_os = "windows")]
                let com_ok = unsafe {
                    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
                    CoInitializeEx(None, COINIT_MULTITHREADED).is_ok()
                };

                while let Ok(job) = rx.recv() {
                    // Latest-wins: skip superseded queued clicks immediately
                    if job.gen_id != worker_gen.load(Ordering::Relaxed) {
                        continue;
                    }
                    let res = catch_unwind(AssertUnwindSafe(|| {
                        synthesize_and_play(
                            &worker_cache,
                            &worker_piper,
                            &job.text,
                            job.accent,
                            &worker_gen,
                            job.gen_id,
                        )
                    }));
                    match res {
                        Ok(Ok(())) => {}
                        Ok(Err(err)) => {
                            eprintln!("[ielts-flow][audio] playback error: {err}");
                        }
                        Err(_) => {
                            eprintln!("[ielts-flow][audio] recovered from audio worker panic");
                        }
                    }
                }

                #[cfg(target_os = "windows")]
                if com_ok {
                    unsafe {
                        windows::Win32::System::Com::CoUninitialize();
                    }
                }
            })
            .expect("spawn audio worker thread");

        Self {
            cache_dir,
            piper_dir,
            winrt_uk_installed,
            winrt_us_installed,
            latest_gen,
            tx,
        }
    }

    pub fn play_async(&self, text: String, accent: Accent) -> AudioPlayResponse {
        let clean = text.trim().to_string();
        if clean.is_empty() {
            return AudioPlayResponse {
                ok: false,
                tier_used: "none".to_string(),
                used_fallback_accent: false,
                message: Some("Empty text".to_string()),
            };
        }

        let status = self.capability_status();
        let exact_cached = resolve_cached_audio_path(&self.cache_dir, &clean, accent).is_some();
        let has_piper_for_accent = (accent == Accent::Uk && status.piper_uk_installed)
            || (accent == Accent::Us && status.piper_us_installed);
        let has_winrt_for_accent = (accent == Accent::Uk && status.winrt_uk_installed)
            || (accent == Accent::Us && status.winrt_us_installed);

        let (tier_used, used_fallback_accent, message) = if exact_cached {
            ("tier1_cache".to_string(), false, None)
        } else if has_piper_for_accent {
            ("tier2_piper_neural".to_string(), false, None)
        } else if has_winrt_for_accent {
            ("tier3_winrt_offline".to_string(), false, None)
        } else if accent == Accent::Uk && (status.piper_us_installed || status.winrt_us_installed) {
            let us_cached = resolve_cached_audio_path(&self.cache_dir, &clean, Accent::Us).is_some();
            let tier = if us_cached {
                "tier1_cache_us_fallback"
            } else if status.piper_us_installed {
                "tier2_piper_us_fallback"
            } else {
                "tier3_winrt_offline"
            };
            (
                tier.to_string(),
                true,
                Some("Windows chưa cài gói giọng en-GB; tạm dùng giọng en-US (có thể tải Piper UK offline trong Settings).".to_string()),
            )
        } else {
            return AudioPlayResponse {
                ok: false,
                tier_used: "none".to_string(),
                used_fallback_accent: false,
                message: Some("Không tìm thấy giọng đọc tiếng Anh offline trên Windows.".to_string()),
            };
        };

        let gen_id = self.latest_gen.fetch_add(1, Ordering::Relaxed) + 1;
        let sent = self
            .tx
            .try_send(AudioJob {
                gen_id,
                text: clean,
                accent,
            })
            .is_ok();

        AudioPlayResponse {
            ok: sent,
            tier_used,
            used_fallback_accent,
            message: if sent {
                message
            } else {
                Some("Bộ phát âm thanh đang bận, thử lại sau giây lát.".to_string())
            },
        }
    }

    pub fn capability_status(&self) -> AudioCapabilityStatus {
        let piper_exe = self.piper_dir.join("piper.exe");
        let has_piper_exe = piper_exe.exists();
        let piper_uk = has_piper_exe && find_piper_model(&self.piper_dir, Accent::Uk).is_some();
        let piper_us = has_piper_exe && find_piper_model(&self.piper_dir, Accent::Us).is_some();

        AudioCapabilityStatus {
            winrt_uk_installed: self.winrt_uk_installed,
            winrt_us_installed: self.winrt_us_installed,
            piper_uk_installed: piper_uk,
            piper_us_installed: piper_us,
            cache_dir: self.cache_dir.to_string_lossy().to_string(),
        }
    }
}

fn fnv1a_32(input: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for b in input.as_bytes() {
        hash ^= *b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

/// Generates a filesystem-safe, collision-resistant cache stem using a readable prefix + FNV-1a hash.
pub fn sanitize_cache_key(text: &str) -> String {
    let norm = text.trim().to_lowercase();
    let hash = fnv1a_32(&norm);
    let mut prefix = String::with_capacity(32);
    for ch in norm.chars() {
        if ch.is_ascii_alphanumeric() {
            prefix.push(ch);
        } else if ch == ' ' || ch == '-' || ch == '_' {
            prefix.push('_');
        }
        if prefix.len() >= 36 {
            break;
        }
    }
    let trimmed = prefix.trim_matches('_');
    if trimmed.is_empty() {
        format!("word_{hash:08x}")
    } else {
        format!("{trimmed}_{hash:08x}")
    }
}

pub fn is_valid_audio_file(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    if meta.len() <= 128 {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    if ext == "wav" {
        let Ok(mut f) = File::open(path) else {
            return false;
        };
        use std::io::Read;
        let mut hdr = [0u8; 12];
        if f.read_exact(&mut hdr).is_err() {
            return false;
        }
        return &hdr[0..4] == b"RIFF" && &hdr[8..12] == b"WAVE";
    }
    true
}

pub fn resolve_cached_audio_path(cache_dir: &Path, text: &str, accent: Accent) -> Option<PathBuf> {
    let key = sanitize_cache_key(text);
    for ext in ["wav", "ogg", "mp3"] {
        let p = cache_dir.join(format!("{key}_{}.{ext}", accent.as_tag()));
        if p.exists() && is_valid_audio_file(&p) {
            return Some(p);
        }
    }
    None
}

fn find_piper_model(piper_dir: &Path, accent: Accent) -> Option<PathBuf> {
    let prefix = match accent {
        Accent::Uk => "en_gb",
        Accent::Us => "en_us",
    };
    let entries = std::fs::read_dir(piper_dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            let low = name.to_lowercase();
            if low.starts_with(prefix) && low.ends_with(".onnx") {
                return Some(path);
            }
        }
    }
    None
}

fn atomic_commit_tmp_wav(tmp_wav: &Path, final_wav: &Path) -> Result<(), String> {
    if !is_valid_audio_file(tmp_wav) {
        let _ = std::fs::remove_file(tmp_wav);
        return Err("synthesized wav failed header/size validation".to_string());
    }
    if final_wav.exists() {
        let _ = std::fs::remove_file(final_wav);
    }
    std::fs::rename(tmp_wav, final_wav).map_err(|e| {
        let _ = std::fs::remove_file(tmp_wav);
        format!("atomic wav rename failed: {e}")
    })
}

fn synthesize_with_piper(
    piper_dir: &Path,
    text: &str,
    accent: Accent,
    out_wav: &Path,
) -> Result<(), String> {
    let exe = piper_dir.join("piper.exe");
    let model = find_piper_model(piper_dir, accent).ok_or_else(|| "no piper model".to_string())?;
    if !exe.exists() {
        return Err("piper.exe not installed".to_string());
    }

    let tmp_wav = out_wav.with_extension(format!("tmp.{}.wav", std::process::id()));
    let _ = std::fs::remove_file(&tmp_wav);

    use std::io::Write;
    use std::process::Stdio;
    let mut cmd = Command::new(exe);
    cmd.arg("--model")
        .arg(model)
        .arg("--output_file")
        .arg(&tmp_wav)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    // Prevent CMD window flash and foreground focus theft on Windows release builds
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("spawn piper failed: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }
    let status = child.wait().map_err(|e| format!("piper wait failed: {e}"))?;
    if !status.success() {
        let _ = std::fs::remove_file(&tmp_wav);
        return Err("piper exited non-zero".to_string());
    }
    atomic_commit_tmp_wav(&tmp_wav, out_wav)
}

#[cfg(target_os = "windows")]
fn detect_winrt_english_voices() -> (bool, bool) {
    use windows::Media::SpeechSynthesis::SpeechSynthesizer;
    let Ok(voices) = SpeechSynthesizer::AllVoices() else {
        return (false, false);
    };
    let mut has_uk = false;
    let mut has_us = false;
    let count = voices.Size().unwrap_or(0);
    for i in 0..count {
        if let Ok(voice) = voices.GetAt(i) {
            if let Ok(lang) = voice.Language() {
                let low = lang.to_string().to_lowercase();
                if low.starts_with("en-gb") {
                    has_uk = true;
                } else if low.starts_with("en-us") {
                    has_us = true;
                }
            }
        }
    }
    (has_uk, has_us)
}

#[cfg(not(target_os = "windows"))]
fn detect_winrt_english_voices() -> (bool, bool) {
    (false, false)
}

/// Synthesizes `text` using an exact matching WinRT English voice (`en-GB` or `en-US`) if present.
/// Returns `Ok(actual_accent)` so callers NEVER cache `en-US` fallback audio under `*_uk.wav`.
#[cfg(target_os = "windows")]
fn synthesize_with_winrt_exact_or_us_fallback(
    cache_dir: &Path,
    text: &str,
    requested_accent: Accent,
) -> Result<(PathBuf, Accent), String> {
    use windows::core::HSTRING;
    use windows::Media::SpeechSynthesis::SpeechSynthesizer;
    use windows::Storage::Streams::DataReader;

    let voices = SpeechSynthesizer::AllVoices().map_err(|e| format!("winrt voices: {e}"))?;
    let target = requested_accent.bcp47();
    let count = voices.Size().unwrap_or(0);
    let mut chosen_exact = None;
    let mut fallback_us = None;
    for i in 0..count {
        if let Ok(v) = voices.GetAt(i) {
            let lang = v
                .Language()
                .map(|s| s.to_string().to_lowercase())
                .unwrap_or_default();
            if lang.starts_with(target) {
                chosen_exact = Some(v);
                break;
            } else if fallback_us.is_none() && lang.starts_with("en-us") {
                fallback_us = Some(v);
            }
        }
    }

    let (voice, actual_accent) = if let Some(v) = chosen_exact {
        (v, requested_accent)
    } else if requested_accent == Accent::Uk {
        if let Some(v) = fallback_us {
            (v, Accent::Us)
        } else {
            return Err("No en-GB or en-US WinRT voice installed".to_string());
        }
    } else {
        return Err("No en-US WinRT voice installed".to_string());
    };

    // If falling back to US and US audio is already cached, reuse it immediately!
    if actual_accent != requested_accent {
        if let Some(existing_us) = resolve_cached_audio_path(cache_dir, text, Accent::Us) {
            return Ok((existing_us, Accent::Us));
        }
    }

    let key = sanitize_cache_key(text);
    let final_wav = cache_dir.join(format!("{key}_{}.wav", actual_accent.as_tag()));
    let tmp_wav = final_wav.with_extension(format!("tmp.{}.wav", std::process::id()));
    let _ = std::fs::remove_file(&tmp_wav);

    let synth = SpeechSynthesizer::new().map_err(|e| format!("winrt synth new: {e}"))?;
    synth
        .SetVoice(&voice)
        .map_err(|e| format!("winrt set voice: {e}"))?;

    let htext = HSTRING::from(text);
    let stream = synth
        .SynthesizeTextToStreamAsync(&htext)
        .map_err(|e| format!("winrt synth async: {e}"))?
        .get()
        .map_err(|e| format!("winrt synth get: {e}"))?;

    let size = stream.Size().map_err(|e| format!("stream size: {e}"))? as u32;
    if size == 0 {
        return Err("empty winrt audio stream".to_string());
    }
    let input_stream = stream
        .GetInputStreamAt(0)
        .map_err(|e| format!("input stream: {e}"))?;
    let reader =
        DataReader::CreateDataReader(&input_stream).map_err(|e| format!("data reader: {e}"))?;
    let loaded = reader
        .LoadAsync(size)
        .map_err(|e| format!("reader load async: {e}"))?
        .get()
        .map_err(|e| format!("reader load get: {e}"))?;

    let mut bytes = vec![0u8; loaded as usize];
    reader
        .ReadBytes(&mut bytes)
        .map_err(|e| format!("read bytes: {e}"))?;
    std::fs::write(&tmp_wav, &bytes).map_err(|e| format!("write tmp wav: {e}"))?;
    atomic_commit_tmp_wav(&tmp_wav, &final_wav)?;
    Ok((final_wav, actual_accent))
}

#[cfg(not(target_os = "windows"))]
fn synthesize_with_winrt_exact_or_us_fallback(
    _cache_dir: &Path,
    _text: &str,
    _requested_accent: Accent,
) -> Result<(PathBuf, Accent), String> {
    Err("WinRT TTS unavailable on non-Windows".to_string())
}

fn play_audio_file(path: &Path, latest_gen: &AtomicU64, gen_id: u64) -> Result<(), String> {
    let sink_handle =
        rodio::DeviceSinkBuilder::open_default_sink().map_err(|e| format!("audio out: {e}"))?;
    let player = rodio::Player::connect_new(sink_handle.mixer());
    let file = File::open(path).map_err(|e| format!("open audio: {e}"))?;
    let source = match rodio::Decoder::new(BufReader::new(file)) {
        Ok(src) => src,
        Err(e) => {
            // Evict corrupted cached audio file so next attempt re-synthesizes cleanly
            let _ = std::fs::remove_file(path);
            return Err(format!("decode audio failed (evicted corrupt cache): {e}"));
        }
    };
    player.append(source);
    while !player.empty() {
        if latest_gen.load(Ordering::Relaxed) != gen_id {
            player.stop();
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    Ok(())
}

fn synthesize_and_play(
    cache_dir: &Path,
    piper_dir: &Path,
    text: &str,
    accent: Accent,
    latest_gen: &AtomicU64,
    gen_id: u64,
) -> Result<(), String> {
    // Tier 1: Exact accent cache hit
    if let Some(existing) = resolve_cached_audio_path(cache_dir, text, accent) {
        return play_audio_file(&existing, latest_gen, gen_id);
    }

    let key = sanitize_cache_key(text);
    let exact_wav = cache_dir.join(format!("{key}_{}.wav", accent.as_tag()));

    // Tier 2: Piper Neural TTS for requested accent (never poisons UK cache with US)
    if synthesize_with_piper(piper_dir, text, accent, &exact_wav).is_ok() {
        return play_audio_file(&exact_wav, latest_gen, gen_id);
    }

    // Tier 3: Native WinRT Offline SpeechSynthesizer (writes *_us.wav if falling back UK -> US!)
    let (resolved_path, _actual_accent) =
        synthesize_with_winrt_exact_or_us_fallback(cache_dir, text, accent)?;
    play_audio_file(&resolved_path, latest_gen, gen_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_dummy_wav_bytes() -> Vec<u8> {
        let mut bytes = vec![0u8; 256];
        bytes[0..4].copy_from_slice(b"RIFF");
        bytes[8..12].copy_from_slice(b"WAVE");
        bytes
    }

    #[test]
    fn test_sanitize_cache_key_prevents_collisions_and_resolves_valid_wav() {
        assert_ne!(sanitize_cache_key("its"), sanitize_cache_key("it's"));
        assert_ne!(
            sanitize_cache_key("a very long phrase with identical prefix one"),
            sanitize_cache_key("a very long phrase with identical prefix two")
        );

        let temp = std::env::temp_dir().join(format!("ielts_audio_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).unwrap();

        assert!(resolve_cached_audio_path(&temp, "Significant", Accent::Uk).is_none());

        // Corrupt non-RIFF WAV file MUST be rejected!
        let stem = sanitize_cache_key("Significant");
        let wav_path = temp.join(format!("{stem}_uk.wav"));
        std::fs::write(&wav_path, vec![0u8; 256]).unwrap();
        assert!(resolve_cached_audio_path(&temp, "Significant", Accent::Uk).is_none());

        // Valid RIFF/WAVE file resolves cleanly
        std::fs::write(&wav_path, valid_dummy_wav_bytes()).unwrap();
        assert_eq!(
            resolve_cached_audio_path(&temp, "Significant", Accent::Uk),
            Some(wav_path)
        );
        assert!(resolve_cached_audio_path(&temp, "Significant", Accent::Us).is_none());

        let _ = std::fs::remove_dir_all(&temp);
    }

    #[test]
    fn test_winrt_uk_fallback_never_poisons_uk_cache_filename() {
        let (has_uk, has_us) = detect_winrt_english_voices();
        assert!(has_us, "Windows host should report at least en-US WinRT voice");

        let temp = std::env::temp_dir().join(format!("ielts_winrt_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).unwrap();

        let (out_wav, actual_accent) =
            synthesize_with_winrt_exact_or_us_fallback(&temp, "Significant", Accent::Uk)
                .expect("winrt offline synth with safe fallback");
        assert!(is_valid_audio_file(&out_wav));
        let meta = std::fs::metadata(&out_wav).expect("wav exists");
        assert!(meta.len() > 1000, "synthesized WAV should contain real audio samples");

        if !has_uk {
            // CRITICAL REGRESSION: Fallback US audio MUST be cached as *_us.wav, NEVER *_uk.wav!
            assert_eq!(actual_accent, Accent::Us);
            assert!(out_wav.to_string_lossy().ends_with("_us.wav"));
            assert!(resolve_cached_audio_path(&temp, "Significant", Accent::Uk).is_none());
            assert!(resolve_cached_audio_path(&temp, "Significant", Accent::Us).is_some());
        } else {
            assert_eq!(actual_accent, Accent::Uk);
            assert!(out_wav.to_string_lossy().ends_with("_uk.wav"));
        }

        let _ = std::fs::remove_dir_all(&temp);
    }
}
