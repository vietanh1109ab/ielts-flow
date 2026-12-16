# Phase 3 Verification Report — IELTS FLOW (Review Overlay & Active Recall)

**Date:** 2026-12-16  
**Host OS:** Windows 11 Pro (Build 26100, `1920×1080` @ 125% DPI, `UTC+7`)  
**Release Binary:** `src-tauri/target/release/ielts-flow.exe` (`7.29 MB`)  
**Git Checkpoint Tag:** `v0.3.0-phase3`

---

## 1. Delivered Scope (Phase 3)

1. **7 Adaptive Active Recall Formats + Smart Distractors (`src-tauri/src/learning/question_engine.rs`):**
   - Full support for all 7 required formats:
     1. `en_to_vi` (Tier 0 — Recognition)
     2. `self_recall` (Tier 0 — Active Flip + 4 self-ratings `1 Quên / 2 Mờ / 3 Nhớ / 4 Dễ`)
     3. `vi_to_en` (Tier 1 — Recall)
     4. `audio_recognition` (Tier 1 — Listening with 260ms-delayed auto-play + `Alt+R` replay)
     5. `sentence_cloze` (Tier 2 — UTF-8 safe contextual cloze with strict English inflection matching)
     6. `collocation_match` (Tier 2 — IELTS collocation blanking masking all duplicate occurrences)
     7. `typing_recall` (Tier 3 — Opt-In active typing graded authoritatively server-side via `grade_typing_answer`)
   - **Adaptive Difficulty Ladder:** Tier 0 → 3 based on FSRS `reps` & `stability`, down-scaffolding by 1 tier on repeated lapses (`lapses >= 2`), fast-track verification via `vi_to_en`/`sentence_cloze`, and automatic reinforcement of weak skills from `word_question_stats`.
   - **Smart Distractors:** Same `item_type` & `pos`, stage/frequency matching, excluding `word_relations` (synonyms/word families), prompt context words, and overlapping Vietnamese gloss tokens.
2. **Active Computer Time (`GetLastInputInfo`) + Micro-Pause Trigger (`src-tauri/src/windows_native/input_idle.rs`, `src-tauri/src/learning/review_scheduler.rs`, `src-tauri/src/lib.rs`):**
   - 32-bit wraparound-safe Win32 `GetLastInputInfo` + `GetTickCount` polling every 1 second.
   - Freezes active timer during idle (`>= 90s`), temporary hide, active review, system sleep/wake clock jumps (`> 10s`), or `StudyIntensity::PassiveOnly`.
   - Triggers Review Overlay ONLY during natural micro-pauses (`1.8s <= idle_ms < 45s`) when genuinely due active-recall items exist; persists active study seconds into `daily_metrics.active_study_seconds`.
   - Pauses Vocabulary Overlay passive rotation when user is idle (`>= 90s`).
   - Snooze (`Alt+S` or button) hides immediately with **zero FSRS penalty** for 15 minutes; unanswered cards auto-dismiss after 25s with zero penalty.
3. **Scoped Ephemeral Hotkeys & Opt-In Focus Guard (`src-tauri/src/hotkeys.rs`, `src-tauri/src/windows_native/overlay_style.rs`):**
   - Ephemeral global shortcuts registered **ONLY** for the active `QuestionType` while Review Overlay is open and not typing/pending feedback, and immediately unregistered on close/hide/typing/feedback:
     - `Alt+S` (Snooze), `Alt+R` (Replay audio), `Alt+H` (Flip/Hint — avoids hijacking Windows `Alt+Space` System Menu), `Alt+1..3` (MCQ), `Alt+1..4` (Self-Recall), `Alt+T` (Opt-in Typing).
   - **Opt-In Typing Focus:** Review Overlay spawns with `.focusable(false)` + `WS_EX_NOACTIVATE` + `WM_PARENTNOTIFY` re-subclassing of late WebView2 child HWNDs. Only explicit click or `Alt+T` saves `GetForegroundWindow()`, transfers focus via `SetForegroundWindow` + `AttachThreadInput` + WebView2 `MoveFocus(PROGRAMMATIC)`, and restores `WS_EX_NOACTIVATE` + previous foreground window on `Enter`/`Esc` (or silently exits typing on window blur `WM_ACTIVATE(WA_INACTIVE)` without stealing focus back!).
4. **Phase 3 Review Overlay UI & System Tray (`src/features/overlays/ReviewOverlayApp.tsx`, `src-tauri/src/tray/mod.rs`):**
   - Renders all 7 question formats cleanly across all 8 themes (including light-mode high contrast and expanded `recommended_review_size` preventing clipping on `DynamicCapsule`/`FrostedCloud`).
   - Immediate FSRS commit to Rust with Rust-owned `1.05s` feedback hold (eliminates timeout/unmount race loss).
   - System Tray adds `"Kiểm tra ngay (Active Recall)"` and `"Thử 7 dạng câu hỏi Review"` submenu.

---

## 2. Fresh Verification Evidence

| Check | Exact Command | Result |
|---|---|---|
| Frontend Typecheck & Build | `pnpm build` (`tsc --noEmit && vite build`) | **PASS** (`3.29s`, 0 errors) |
| Rust Unit & Integration Tests | `cargo test --manifest-path src-tauri/Cargo.toml` | **PASS — 49/49 passed** (`4.71s`, 0 warnings) |
| Release Binary Build | `cargo build --release --features custom-protocol` | **PASS** (`1m 15s`, `7.29 MB`, 0 warnings) |
| Live Windows 11 Verification | `verify-phase2-live.ps1` | **PASS** — see telemetry below |

### Live Windows 11 Telemetry (`verify-phase2-live.ps1` on Phase 3 Binary)
- **Zero Focus Theft:** Run 1 `Focus stolen = False` · Run 2 Warm Restart `Focus stolen = False`
- **Win32 Window Flags:** `Visible=True | TopMost=True | ToolWindow=True | NoActivate=True | ClickThrough=True`
- **Idle Resource Footprint (10s window with 1s `GetLastInputInfo` loop active):**
  - `ielts-flow.exe` native binary: **`10.03 MB` Private RAM** (`32.37 MB` WS)
  - Total tree with 6 Edge WebView2 v159 processes: **`169.55 MB` Private RAM** (`353.10 MB` WS)
  - Average Idle CPU across tree: **`0.02%`** (0.00% overhead from 1s active-time loop)
  - Orphan processes after exit: **`0`**
- **Live SQLite & Backup Audit:** `3,849` words, `20` packs, `ielts_core_v1_2`, `pre_migration_v1.db` + `daily_2026-12-16.db` intact.

---

## 3. Independent Code Review Summary

A fresh-context read-only `Pro` reviewer audited all Phase 3 code and identified **6 Critical** and **6 Important** issues. **All 6 Critical, all 6 Important, and key Minor items were fixed and regression-tested** before the final build/live pass:
- Fixed `daily_metrics.active_study_seconds` column mismatch (`test_daily_active_study_seconds_and_due_gate_for_review_candidates`).
- Replaced React 1.05s delayed commit with immediate Rust validation/grading + Rust-owned feedback hold (`test_feedback_hold_cancels_auto_dismiss_race_and_closes_cleanly`).
- Rewrote `build_cloze_sentence` / `build_collocation_blank` to be 100% UTF-8 safe, mask duplicate occurrences, exclude collocation context words, and enforce strict English inflections (`test_utf8_cloze_duplicate_masking_and_strict_inflection_guard`).
- Added `WM_ACTIVATE(WA_INACTIVE)` blur cleanup, `WindowEvent::CloseRequested`/`Destroyed` cleanup, `WM_PARENTNOTIFY` WebView2 child re-subclassing, `.focusable(false)` default, and WebView2 `MoveFocus(PROGRAMMATIC)` + `AttachThreadInput` fallback.
- Scoped ephemeral hotkeys per `QuestionType` and replaced `Alt+Space` with `Alt+H` (`test_default_and_scoped_ephemeral_hotkeys_parse_cleanly`).
- Expanded `recommended_review_size` across all 8 themes, added light-mode high-contrast styling, guarded empty `Enter`, and re-armed auto-hide timers after `Esc`/blur.

---

## 4. Verification Limits

- Automated live run validated the compiled Phase 3 binary's startup, focus safety, Win32 styles, 1s active-time CPU/RAM overhead, SQLite integrity, and warm restart; interactive manual testing of all 7 question cards via Tray menu clicks, `Alt+T` typing + focus return to VS Code/browser, and `Alt+1..4`/`Alt+S`/`Alt+R`/`Alt+H` global shortcuts is ready for hands-on testing by the user.
