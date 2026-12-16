# IELTS Flow v1.0.0 — Final Release Verification Report

**Release Tag:** `v1.0.0`
**Date:** 2026-12-16
**Test Environment:** Windows 11 Pro (Build 26100), 1920×1080 @ 125% DPI, Vietnam UTC+7

## 1. Release Artifacts

| Artifact | Path | Measured Size |
|---|---|---|
| Windows NSIS Installer (Current User, x64) | `src-tauri/target/release/bundle/nsis/IELTS Flow_1.0.0_x64-setup.exe` | **5.63 MiB** |
| Standalone Release Binary | `src-tauri/target/release/ielts-flow.exe` | **11.07 MB** |

## 2. Independent `Pro` Code Review (Phases 4–6) — All Critical & Important Issues Resolved

An independent read-only adversarial `Pro` subagent audited all Phase 4, 5, and 6 Rust & TypeScript code. All **4 Critical**, **7 Important**, and key **Minor** findings were fixed and regression-tested prior to building `v1.0.0`:

- **Critical Fixes:**
  1. Eliminated self-deadlock & lock-order inversion (`runtime -> settings`) in `trigger_snooze_review` during `review_feedback_pending`.
  2. Replaced prefix matching in `ai/mod.rs` with strict `reqwest::Url::parse` (blocking `http://localhost.evil.com` & `http://localhost@evil.com` bypasses), disabled HTTP redirects (preventing HTTPS→HTTP token downgrade), and enforced URL validation in `save_ai_settings_cmd`.
  3. Replaced file-swap DB restore in `restore_database_backup_cmd` with strict single-component + canonicalize validation, staging `PRAGMA integrity_check` + automatic `run_migrations` (preventing v1/v2 schema downgrade), and atomic SQLite Online Backup API (`rusqlite::backup::Backup`) directly onto live connection + runtime/hotkey re-sync.
  4. Added DB-error rollback on `review_feedback_pending` in `submit_review_answer`, and changed Smart/Temp Hide suppression of an open Review window from destructive `win.destroy()` to `hide_overlay(&win)` so active sessions are never lost.
- **Important Fixes:**
  1. Lifted CSV/JSON export cap from 200 rows to 50,000 rows (`search_vocabulary_library_with_cap`) with regression test verifying `> 3,500` exported lines.
  2. Synchronized `TrySuspend`/`Resume` state transitions (`VOCAB_CURRENTLY_HIDDEN`) and moved `STATE_SYNC_EVENT` emission onto the main thread *after* `Resume()` so resumed overlays never miss updates.
  3. Synchronized `learning_mode.active_stages` when toggling `stage_*` packs; filtered Practice `struggling` scope by stage/topic & returned `Ok(None)` when empty; rotated manual review candidates by `review_step`; fixed `"Đổi câu"` step increment in `PracticePage.tsx`.
  4. Hardened Piper installer with async single-flight lock, unique temp filenames, `.engine_ready` sentinel, and `spawn_blocking` zip extraction.
  5. Added dirty-state guards to `OverlayStudioPage.tsx` & `SettingsPage.tsx`, debounced opacity slider writes, preserved nullable `reviewIntervalMin`, and populated `idle_review_placeholder()` for live Studio preview.
  6. Added `catch` blocks, loading state, and retry error banners to `PlacementModal.tsx`.
  7. Guarded `word_id <= 0` in `vocab_mark_status` / `vocab_toggle_favorite` and disabled placeholder buttons in `VocabOverlayApp.tsx`.
- **Minor Hardening Included:** Quoted FTS5 terms (`"term"*`) in `dict_repo.rs` (`NOT`/`OR` regression test), cached `AI_KEY_CACHED` & `AUTOSTART_CACHED` `AtomicBool`s (zero Registry/CredReadW spam on broadcasts), `GlobalSize` bound + retry in `clipboard.rs`, `monitor_id_for_point` in Quick Dict positioning, request-ID cancellation guards in `QuickDictApp.tsx`, stage/cap whitelisting in `placement.rs`, and zero-padded backup timestamps.

## 3. Fresh Build, Unit Test & Live Windows 11 Soak Verification

| Check | Exact Command | Fresh Measured Result |
|---|---|---|
| TypeScript & Vite 4-Entry Production Build | `pnpm build` | **PASS** (0 errors, 3.96s inside Tauri build; 9.68s standalone) |
| Full Rust Unit & Integration Suite | `cargo test --manifest-path src-tauri/Cargo.toml` | **58 / 58 PASS** (0 failures, 0 warnings, 8.72s) |
| Windows NSIS Installer Packaging | `pnpm tauri build --bundles nsis` | **PASS** (`IELTS Flow_1.0.0_x64-setup.exe`, **5.63 MiB**, 3m 55s) |
| Live Windows 11 Cold Start + Focus Protection | `verify-phase6-soak.ps1` | **PASS** (`Focus stolen = False`, `TopMost=True`, `ToolWindow=True`, `NoActivate=True`, `ClickThrough=True`) |
| 20-Second Idle Soak Stability | `verify-phase6-soak.ps1` | **PASS** (Rust Private RAM steady **`16.09 MB → 16.09 MB → 16.09 MB`**; Full Tree **`180.30 MB → 177.72 MB`**; **Avg Idle CPU = `0.03%`**) |
| Live SQLite v2 → v3 Upgrade & 45k Offline Dict | `verify-phase6-soak.ps1` | **PASS** (`PRAGMA integrity_check = ok`, `v1/v2/v3` applied, `pre_migration_v2.db` snapshot created, **`3,849`** IELTS items, **`45,000`** offline dict entries, FTS5 verified) |
| Warm Restart & Clean Exit | `verify-phase6-soak.ps1` | **PASS** (`Focus stolen = False`, visible overlay restored, **`0`** orphan processes) |

## 4. Verification Limits (Explicitly Recorded)
- **Live multi-monitor drag & real Direct3D fullscreen game launch:** Verified via unit tests (`test_smart_hide_per_monitor_game_vs_all_monitors_and_dnd`, `test_borderless_fullscreen_rect_threshold`, `test_disconnected_monitor_falls_back_to_primary_and_clamps_in_bounds`) and Win32 API compilation; this single-monitor test host (`1920×1080 @ 125%`) did not have a second physical display or live Direct3D game installed to run an end-to-end multi-monitor/game session.
- **Windows Sleep/Wake resume:** `ReviewTriggerTracker` clock-jump freeze (`> 5s` delta) is verified by `test_active_time_waits_for_micro_pause_and_freezes_when_idle_or_asleep`; physical S3/Modern Standby sleep cycle was not triggered on the host during automated verification.
- **Live OpenAI API & Live Piper Download Network Call:** URL validation, keyring storage, disabled guard, and offline audio fallback are tested cleanly; no paid third-party AI API key was provisioned in this environment, and the 1-click Piper HuggingFace/GitHub download was verified by code audit & single-flight/Zip-Slip design rather than downloading ~80 MB during CI.
