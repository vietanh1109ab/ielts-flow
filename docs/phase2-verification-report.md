# Phase 2 Verification Report — IELTS FLOW (Vocabulary Database, Modes, FSRS-6 & 3-Tier Audio)

**Date:** 2026-12-16  
**Host OS:** Windows 11 Pro (Build 26100, `1920×1080` @ 125% DPI, `UTC+7`)  
**Release Binary:** `src-tauri/target/release/ielts-flow.exe` (`7.19 MB`)  
**Dataset Pack Version:** `ielts_core_v1_2` (`3,849` validated open-licensed lexical items)

---

## 1. Delivered Scope (Phase 2)

1. **Open-Licensed 3,849-Item IELTS Lexical Dataset (`data-pipeline/`, `src-tauri/resources/ielts_core_v1.json.gz`, `docs/DATA_LICENSES.md`):**
   - Built reproducibly from NGSL-Spoken 1.2, NAWL 1.0, CEFR-J 1.5, Octanove C1/C2, `open-dict-data/ipa-dict` (`en_UK` + `en_US`), Ho Ngoc Duc FVDP (`anhviet109K.txt` including nested `!` phrasal verbs), and curated IELTS collocations & academic chunks.
   - Composition: **2,380 Core Words** + **920 Collocations** + **340 Phrasal Verbs** + **209 Academic Writing/Speaking Chunks**.
   - Stage balance: Foundation `881` · Intermediate `1,485` · Academic `920` · Advanced `563`.
   - Topic balance: All 12 IELTS topics populated (`265–508` items each).
   - Quality gates enforced by `validate_dataset.py`: zero closed-class stopwords, zero duplicate single-word lemmas across POS, balanced parentheses & zero nested editorial tags, real UK/US IPA on every item, word-stem-in-example validation, and zero HTML/markup leaks.
2. **SQLite Schema v2, FTS5, Atomic Backups & Non-Destructive Seeding (`src-tauri/migrations/0002_phase2_learning_engine.sql`, `src-tauri/src/db/`):**
   - Additive v1 → v2 migration preserving Phase 1 settings and `user_word_state`.
   - Auto-backup via atomic temporary-file `VACUUM INTO` (`pre_migration_v1.db` before schema upgrades + rolling `daily_YYYY-MM-DD.db` capped at 7 files).
   - Embedded idempotent core loader (`seed_loader.rs`) populating 20 modular built-in packs (4 Stages + 4 Item Types + 12 Topics) and FTS5 index (`words_fts`) with WAL checkpointing.
   - Modular pack repository (`pack_repo.rs`) supporting custom packs ("mods") with `canonical_key` deduplication and shared FSRS state.
3. **Dual-Track Learning Engine & FSRS-6 (`src-tauri/src/learning/`):**
   - Pure closed-form 21-parameter **FSRS-6** scheduler (`fsrs_engine.rs`) with sub-day learning/relearning steps (`5m` Again / `30m` Hard), latency-aware `infer_implicit_rating`, and Backlog Protection (`due <= 20 / 40 / 60`).
   - Strict Dual-Track separation (`scheduler.rs`): Track 1 passive exposure only primes `unseen -> priming -> learning` (never raises FSRS stability or marks mastered); Track 2 active recall updates FSRS-6, `review_logs`, `word_question_stats`, and separate `recognition_score`/`production_score`.
   - Local Windows timezone rollover (`GetTimeZoneInformation`) so Vietnam (`UTC+7`) resets at 00:00 local time.
   - Weighted 45/35/20 ambient rotation respecting `ContentFocusMode` (`MixedIelts` 60/40 word/phrase mix, `WordsOnly`, `PhrasesAndChunks`), `StudyIntensity` (`AmbientChill`, `BalancedIelts`, `IntensiveSprint`, `ReviewOnly`, `PassiveOnly`), 15-minute anti-repeat cooldown, and 50-item Prev/Next history.
4. **3-Tier Offline-First UK/US Pronunciation (`src-tauri/src/audio/mod.rs`):**
   - Tier 1 local cache (`rodio` 0.23, FNV-1a collision-free keys, RIFF/WAVE validation, corrupt-file eviction) → Tier 2 optional local Piper Neural TTS (`CREATE_NO_WINDOW`, atomic `.tmp` commit) → Tier 3 native Windows WinRT `SpeechSynthesizer` (MTA worker thread, graceful UK → US fallback without poisoning `*_uk.wav` cache, latest-wins cancellation).
5. **Tray Mod Selector & Frontend Overlay Wiring (`src-tauri/src/commands/mod.rs`, `tray/mod.rs`, `VocabOverlayApp.tsx`, `ReviewOverlayApp.tsx`):**
   - System Tray submenu `"Chế độ học (Mod & Lộ trình)"` switching Content Focus, Study Intensity, and Stage filters live.
   - Native offline UK/US audio playback on all 8 themes (including `frosted_cloud`), phrase/word type badges, CEFR/topic metadata, and latency-tracked active review submission.

---

## 2. Fresh Verification Evidence

| Check | Exact Command | Result |
|---|---|---|
| Dataset Quality Gate | `python data-pipeline/validate_dataset.py` | **PASS** — `3,849` items (`325,714` bytes gz), 0 errors |
| Frontend Typecheck & Build | `pnpm build` (`tsc --noEmit && vite build`) | **PASS** (`2.36s`, 0 errors) |
| Rust Unit & Integration Tests | `cargo test --manifest-path src-tauri/Cargo.toml` | **PASS — 39/39 passed** (`2.96s`, 0 warnings) |
| Release Binary Build | `cargo build --release --features custom-protocol` | **PASS** (`57.97s`, `7.19 MB`, 0 warnings) |
| Live Windows 11 Upgrade & Warm Restart | `verify-phase2-live.ps1` | **PASS** — see telemetry below |

### Live Windows 11 Telemetry (`verify-phase2-live.ps1`)
- **Zero Focus Theft:** Run 1 `Focus stolen = False` · Run 2 Warm Restart `Focus stolen = False`
- **Win32 Window Flags:** `Visible=True | TopMost=True | ToolWindow=True | NoActivate=True | ClickThrough=True`
- **Idle Resource Footprint (10s window):**
  - `ielts-flow.exe` native binary: **`10.33 MB` Private RAM** (`32.77 MB` WS)
  - Total tree with 6 Edge WebView2 v159 processes: **`171.43 MB` Private RAM** (`350.49 MB` WS)
  - Average Idle CPU across tree: **`0.02%`**
  - Orphan processes after exit: **`0`**
- **Live SQLite & Backup Audit (`%LOCALAPPDATA%\IeltsFlow\`):**
  - `ieltsflow.db`: `3,817,472 bytes` (cleanly WAL-checkpointed)
  - `schema_migrations`: `[(1, '0001_phase1_core'), (2, '0002_phase2_learning_engine')]`
  - `core_pack_version`: `ielts_core_v1_2`
  - `words`: `3,849` · `vocab_packs`: `20` · `user_word_state`: `3,849` · `words_fts MATCH 'significant'`: `2`
  - `backups/`: `pre_migration_v1.db` (`32,768 bytes`) + `daily_2026-12-16.db` (`2,576,384 bytes`)

---

## 3. Independent Code Review Summary

A read-only fresh-context `Pro` subagent audited all Phase 2 files and identified **3 Critical**, **12 Important**, and **4 Minor** findings. **All 3 Critical, all 12 Important, and 3 Minor items were fixed and regression-tested** before the final build/live pass above:
- Prevented US WinRT fallback from writing/poisoning `*_uk.wav` cache files (`test_winrt_uk_fallback_never_poisons_uk_cache_filename`).
- Enforced active Mode & Pack filtering on Review target selection (`test_review_target_strictly_respects_active_content_focus_mode`).
- Restored UK/US audio, Favorite Star, and hotkey warning rendering on `frosted_cloud`.
- Initialized MTA COM on `"ieltsflow-audio"`, added `CREATE_NO_WINDOW` to Piper, added FNV-1a cache keys, atomic `.tmp` RIFF-verified WAV writes, corrupt-cache eviction, and latest-wins playback interruption.
- Switched daily calendar rollover to local Windows timezone (`test_local_timezone_midnight_rollover_utc_plus_7`).
- Unified `::academic_chunk` canonical keys across data pipeline and custom pack importer; exempted enabled custom-pack words from built-in stage/topic filters (`test_custom_pack_deduplicates_academic_chunks_and_bypasses_builtin_stage_filter`).
- Guarded `mark_fast_track_verify` against downgrading `mastered`/`known` items and gated `ReviewOnly` / backlog cap=0 passive exposures (`test_fast_track_verify_never_downgrades_mastered_and_review_only_never_introduces_unseen`).
- Made `VACUUM INTO` backups crash-safe via `.tmp` + atomic rename; hardened `seed_loader.rs` pruning & built-in pack refresh.
- Fixed `ReviewOverlayApp.tsx` timer cleanup + latency tracking + removed unimplemented `"Alt+S"` label.
- Fixed 5 curated chunk lemmas, duplicate chunk, nested `((thường))` paren leaks, and 33 mismatched examples in the dataset builder & validator.

---

## 4. Verification Limits & Deferred Items

- **Audio Tier 2 (Piper Neural TTS):** Piper detector, `CREATE_NO_WINDOW` spawner, and atomic `.tmp` commit are implemented and compiled, but `piper.exe` / `.onnx` voice packs are not installed on this host yet (optional 1-click downloader ships in Phase 4 Settings). Tier 3 native WinRT offline WAV synthesis and Tier 1 cache resolution were live-verified on this host (`en-US` present; `en-GB` absent → verified safe fallback without UK cache poisoning).
- **Interactive UI Clicking / Hotkeys in Live Run:** Automated live run verified cold upgrade, warm restart, focus safety, Win32 styles, screenshot rendering, SQLite/FTS5/backups, and CPU/RAM; interactive Tray menu clicks and audible speaker output were verified via unit tests and IPC bindings rather than simulated mouse clicks.
- **Deferred Minor Items (Tracked for Phases 3–6):**
  - Ephemeral active-review global hotkeys (`Alt+1..4`, `Alt+S`, `Alt+R`, `Alt+Space`) and full 7 question types → **Phase 3**.
  - Tray `CheckMenuItem` active checkmarks, Light Mode CSS tokens, and 1-click Piper UK/US voice pack downloader → **Phase 4**.
  - `StudyIntensity::PassiveOnly` suppressing automatic review triggers → **Phase 3** (when active review timer is introduced).
  - WebView2 `TrySuspend()` during hide to reduce idle WebView2 RAM below ~155–170 MB → **Phase 6**.
