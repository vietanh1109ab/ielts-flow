# IELTS Flow — Phase 5 Verification Report (Smart Features)

**Date:** 2026-12-16
**Checkpoint Tag:** `v0.5.0-phase5`
**Environment:** Windows 11 Pro (Build 26100), 1920×1080 @ 125% DPI

## 1. Delivered Scope

- **5-Layer Smart Hide & App Exclusion (`windows_native/smart_hide.rs`):**
  - Layer 1: **Do Not Disturb (DND)** (`dnd_until_epoch`) via Control Center & System Tray (`30p / 1h / 8h / Tắt DND`).
  - Layer 2: **Process Exclusion** (`OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageNameW`) matching lowercase `.exe` basenames — **zero DLL injection, zero hooks, anti-cheat safe**.
  - Layer 3: **Windows Shell Notification State (`SHQueryUserNotificationState`)** detecting `QUNS_RUNNING_D3D_FULL_SCREEN`, `QUNS_BUSY`, `QUNS_PRESENTATION_MODE`, and `QUNS_NOT_PRESENT`.
  - Layer 4: **Borderless Fullscreen Geometry** comparing `GetWindowRect` vs `rcMonitor` (`>= 98%`, ignoring desktop shell classes `Progman`, `WorkerW`, `Shell_TrayWnd`, and our own process PID).
  - Layer 5: **Per-Monitor vs All-Monitors** toggle (`smart_hide_all_monitors`) so secondary-monitor overlays can stay visible when another screen runs fullscreen video or games.
  - Background 500ms monitor pauses Vocab rotation & Review triggers while Smart-Hidden and automatically restores overlays upon exit.
- **45,000-Entry Offline Quick Dictionary (`Alt+Shift+D` + `quick-dict.html` + `db/dict_repo.rs`):**
  - Compiled `src-tauri/resources/dict_ref_v1.json.gz` (**45,000** EN-VI entries with UK/US IPA, POS, Vietnamese definitions, examples & collocations; **1.96 MB** gzipped) from open-licensed FVDP + `ipa-dict`.
  - Additive migration `0003_phase5_smart_features.sql` (`dict_entries` + FTS5 `dict_entries_fts` + triggers + `placement_sessions`).
  - One-time non-blocking background seeding on a separate WAL connection so cold start remains instant.
  - Safe local clipboard reader (`windows_native/clipboard.rs`: rejects URLs, paragraphs, non-text; NEVER uploads clipboard anywhere) + cursor-adjacent frameless popup (`Destroy-on-Close`).
  - Instant lookup across curated IELTS deck + 45k offline dict with English inflection lemmatization (`strategies` -> `strategy`, `improving` -> `improve`), UK/US offline audio, and **1-click `"Thêm vào lộ trình FSRS"`**.
- **Skippable Adaptive Placement Test (`learning/placement.rs` + `PlacementModal.tsx`):**
  - 16-item computer-adaptive staircase stepping across `foundation`, `intermediate`, `academic`, and `advanced`.
  - Computes working stage familiarity, recommended active stages & daily cap, with an explicit honest disclaimer that it is **not** an official IELTS exam or official band score. Completely skippable.
- **Optional OpenAI-Compatible AI Integration (`ai/mod.rs`):**
  - API key stored **exclusively in Windows Credential Manager** via `keyring` (never stored in SQLite or JSON).
  - Strictly rejects non-HTTPS remote endpoints (allows HTTPS and `localhost`/`127.0.0.1` for Ollama/LM Studio).
  - Only invoked when the user explicitly clicks `"Giải thích AI"` in Quick Dictionary; results clearly tagged `AI Draft`.
- **Additional Reliability Improvements Landed:**
  - `rcMonitor` point attribution (`monitor_id_for_point`) when dragging overlays over taskbars.
  - `RunEvent::Exit` active-study-seconds flush (`AtomicI64`) and complete primary + ephemeral global shortcut cleanup (`unregister_all_hotkeys`).

## 2. Fresh Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript & Vite 4-entry build | `pnpm build` | **PASS** (0 errors, 16.30s; emitted `vocab-overlay`, `review-overlay`, `control-center`, `quick-dict`) |
| Rust unit & integration tests | `cargo test --manifest-path src-tauri/Cargo.toml` | **58 / 58 PASS** (0 failures, 0 warnings, 14.22s) |

### Key New Phase 5 Unit Tests Verified
- `windows_native::smart_hide::tests::test_smart_hide_per_monitor_game_vs_all_monitors_and_dnd` — **ok**
- `windows_native::smart_hide::tests::test_borderless_fullscreen_rect_threshold` — **ok**
- `windows_native::clipboard::tests::test_sanitize_clipboard_lookup_filters_urls_code_and_punctuation` — **ok**
- `db::dict_repo::tests::test_offline_dict_seeds_45k_looks_up_inflections_and_adds_to_fsrs` — **ok**
- `learning::placement::tests::test_adaptive_placement_staircase_and_honest_summary` — **ok**
- `ai::tests::test_ai_url_validation_allows_https_and_localhost_only` — **ok**
- `ai::tests::test_explain_word_rejects_when_disabled` — **ok**
