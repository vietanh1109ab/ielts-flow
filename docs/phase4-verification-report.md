# IELTS Flow — Phase 4 Verification Report (Control Center)

**Date:** 2026-12-16
**Checkpoint Tag:** `v0.4.0-phase4`
**Environment:** Windows 11 Pro (Build 26100), 1920×1080 @ 125% DPI, Rust/Tauri v2, React 19 + TypeScript + Tailwind v4

## 1. Delivered Scope

- **Destroy-on-Close Control Center Window (`control-center.html`):**
  - Lazy-created from System Tray (`★ Mở Control Center (Dashboard & Studio)`) or IPC `open_control_center(initialTab)`.
  - Intercepts `WindowEvent::CloseRequested` -> `prevent_close()` + `destroy()` so 100% of Control Center WebView2 RAM is freed when closed.
- **Overview Dashboard (`OverviewPage.tsx`):**
  - Live stats cards (New words today / effective cap, Reviews today & accuracy %, Mastered / Learning / Due / Struggling counts, Study streak, Active study time).
  - 14-day SVG activity bar chart, 4-stage mastery breakdown (`Foundation`, `Intermediate`, `Academic`, `Advanced`), and Learning Mode / Intensity / Content Focus switcher.
- **Vocabulary Library (`LibraryPage.tsx` + `db/library_repo.rs`):**
  - FTS5 + `LIKE` search across 3,849+ items with Stage, Topic, Item Type, and Mastery Status filters + pagination.
  - Full Add/Edit custom word modal, Delete (custom-only guard), Ignore/Unignore, Reset FSRS progress, Favorite toggle, and UK/US offline audio playback.
  - RFC 4180 CSV & JSON export and deduplicated CSV/JSON import into custom packs.
- **Practice Mode (`PracticePage.tsx`):**
  - Dedicated active recall trainer supporting Due / Struggling / All scopes, Stage/Topic filters, and Adaptive + all 7 Active Recall question types (`en_to_vi`, `vi_to_en`, `sentence_cloze`, `collocation_match`, `audio_recognition`, `typing_recall`, `self_recall`).
  - Server-side `grade_typing_answer` grading, keyboard shortcuts (`1..3`, `Space`, `Enter`), direct FSRS state updates, and live session streak/accuracy.
- **Overlay Studio (`OverlayStudioPage.tsx`):**
  - Live desktop preview rendering the actual `FrameChrome` & `ChibiMascot` components for both Vocab Overlay and Review Overlay.
  - 8 theme gallery switcher, Dark/Light toggle, Opacity slider (`45–100%`), Micro/Compact/Full density selector, anchor/lock/visibility controls, cadence sliders, and live global hotkey re-registration with conflict warnings (`hotkeys.rs`).
- **Settings (`SettingsPage.tsx` + `audio/piper_installer.rs`):**
  - 3-Tier offline audio status (WinRT UK/US + Piper Neural UK/US) with **1-click async Piper UK/US downloader** (`rhasspy/piper` + `rhasspy/piper-voices`, Zip-Slip validation, atomic `.tmp` writes, live `ieltsflow://piper-progress` stream).
  - Windows Auto-Start toggle (`tauri-plugin-autostart`).
  - Database Backup & Atomic Restore (`VACUUM INTO` snapshot, `PRAGMA integrity_check` gate, pre-restore safety backup, path-traversal rejection).
  - Embedded Open-Source Data Licenses viewer (`docs/DATA_LICENSES.md`).

## 2. Fresh Verification Evidence

| Check | Command | Result |
|---|---|---|
| TypeScript & Vite multi-entry build | `pnpm build` | **PASS** (0 errors, 25.28s; emitted `dist/control-center.html`, `dist/vocab-overlay.html`, `dist/review-overlay.html`) |
| Rust unit & integration tests | `cargo test --manifest-path src-tauri/Cargo.toml` | **51 / 51 PASS** (0 failures, 0 warnings, 6.94s) |

### Key New Unit Tests Verified
- `db::library_repo::tests::test_library_fts_search_crud_and_csv_json_roundtrip` — **ok**
- `db::library_repo::tests::test_overview_dashboard_streak_and_stage_breakdown` — **ok**

## 3. Known Limitations Deferred to Phase 5 & 6
- Smart Hide (fullscreen/game/excluded apps), 45,000-entry Offline Quick Dictionary (`Alt+Shift+D`), Adaptive Placement Test, and optional OpenAI-compatible AI explanation are scheduled in **Phase 5**.
- Release installer packaging, live soak test, WebView2 `TrySuspend()`, and independent `Pro` security/architecture review across Phases 4–6 are scheduled in **Phase 6**.
