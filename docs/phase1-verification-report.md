# IELTS FLOW — Phase 1 Verification Report

**Date:** 2026-12-16
**Target Environment:** Windows 11 Pro Build `26100` (15.7 GB RAM, `1920×1080` @ `125%` DPI, WebView2 `159.0.4402.55`, Rust `1.99.1` MSVC, Node `24.13.0`, pnpm `11.28.10`)

---

## 1. Completed Deliverables

- **Toolchain & Scaffold:** Installed Visual Studio 2022 C++ Build Tools (`VCTools` + Windows 11 SDK `10.0.26100.0`) via `winget`, initialized Git repository, scaffolded Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 with separate ultra-thin multi-page Vite entrypoints (`vocab-overlay.html`, `review-overlay.html`).
- **SQLite WAL & Persistent Config (`src-tauri/src/db/`):** WAL mode (`busy_timeout = 5000`), idempotent `schema_migrations` (`0001_phase1_core.sql`), `app_settings` JSON persistence with `#[serde(default)]`, forward-compatible `words` + `user_word_state` seeded with 5 real IELTS words (`Significant`, `Maintain`, `Mitigate`, `Ubiquitous`, `Sustainable`), known-word counter without double-counting.
- **Pure Overlay Geometry & State Machine (`src-tauri/src/overlay/`):** Per-monitor anchor-relative placement (`TopRight` / `BottomLeft` / etc.), DPI clamping (`100%`, `125%`, `150%`), disconnected monitor fallback to primary, non-finite float sanitization, bottom-right anchor-preserving resize, Interactive Mode with inactivity deadline refresh, Position Lock invariant, and generation-tokenized Temporary Hide.
- **Win32 Native Overlay Engine (`src-tauri/src/windows_native/`):** Pure Win32 `WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` + `WS_EX_TRANSPARENT | WS_EX_LAYERED` click-through (bypassing `tao::set_ignore_cursor_events` style clobbering), top-level & WebView2 child HWND `WM_MOUSEACTIVATE -> MA_NOACTIVATE` subclassing, `SetIsVisible` + `SW_SHOWNOACTIVATE` zero-focus show/hide, `WM_DISPLAYCHANGE` / `WM_DPICHANGED` / `WM_SETTINGCHANGE` runtime re-anchoring, and main-thread window synchronization via `run_on_main_thread`.
- **Dual Corner Overlays & 4 Switchable Themes (`src/features/overlays/`, `src/design-system/`):**
  - **Vocabulary Overlay (Top-Right):** 3 density modes (`Micro`, `Compact`, `Full`), local bundled fonts (`Inter` + `Noto Sans` IPA + `JetBrains Mono`), real Next/Prev/Star/Known/Unsure/Lock/Hide/Drag/Resize controls in Interactive Mode.
  - **Review Overlay (Bottom-Left):** Independent lazy-created/destroyed HWND with interactive preview quiz, micro-feedback, auto-hide, and snooze.
  - **4 Switchable Frame Styles:** `A · Obsidian Glass`, `B · Chibi Owl Buddy` *(default)*, `C · Dynamic Capsule`, `D · Cozy Chibi Cat` (with DPI-crisp vector SVG mascots).
- **System Tray, Global Hotkeys & Autostart (`src-tauri/src/tray/`, `src-tauri/src/hotkeys.rs`):** Conflict-safe `Alt+Shift+I` (Interactive Mode) and `Alt+Shift+H` (Quick Temporary Hide) with Tray tooltip/menu conflict notices, timed hide (`15m` / `30m` / `1h`), theme & mode switchers, position lock/reset, and Windows autostart toggle.

---

## 2. Automated & Live Verification Evidence

| Check | Command / Method | Exact Result |
|---|---|---|
| **TypeScript & Vite Build** | `pnpm build` (`tsc --noEmit && vite build`) | **PASS** (exit 0, 2.39s; `vocabOverlay.js` 8.71 kB, `reviewOverlay.js` 4.16 kB, `FrameChrome.css` 24.97 kB) |
| **Rust Unit & Integration Tests** | `cargo test --manifest-path src-tauri/Cargo.toml` | **PASS — 17/17 passed, 0 failed** (0.01s) |
| **Release Binary Build** | `cargo build --release --features custom-protocol` | **PASS** (exit 0, `ielts-flow.exe` = **5.38 MB**, 0 warnings) |
| **Live Focus Protection** | Win32 `GetForegroundWindow()` before/after launch | **PASS — Focus stolen = `False`** (`HWND=1050682` unchanged) |
| **Live Win32 Window Flags** | `GetWindowLongPtrW(GWL_EXSTYLE)` on running process | **PASS** — `Visible=True`, `TopMost=True`, `ToolWindow=True`, `NoActivate=True`, `ClickThrough(Transparent)=True`, `Rect=(1510,60)-(1900,345) [390x285]` @ 125% DPI |
| **Live Visual Inspection** | Real Windows 11 desktop screenshot capture | **PASS** — Crisp Chibi Owl mascot, Vietnamese diacritics, IPA `/sɪɡˈnɪf.ɪ.kənt/`, clean titlebar clearance, 0 clipping |
| **Live SQLite Persistence** | `%LOCALAPPDATA%\IeltsFlow\ieltsflow.db` inspection | **PASS** — Created in `WAL` mode, migration v1 applied, 5 seed words loaded |
| **Live Idle CPU & RAM (10s)** | PowerShell process tree telemetry (`ielts-flow` + WebView2) | **CPU: `0.03%`** (target `< 0.5%` — PASS). **RAM: Rust app `5.25 MB`, Total Private Memory w/ WebView2 v159 = `159.34 MB`** (6 Edge WebView2 baseline processes; lazy-destroying Review Overlay eliminated second renderer). |
| **Clean Shutdown** | Post-exit process check | **PASS** — `0` orphan `ielts-flow` processes |

---

## 3. Code Review & Issues Resolved in Phase 1

An independent whole-branch code review identified **5 Critical** and **10 Important** defects; all 15 were resolved and verified with 6 new TDD regression tests (`11 -> 17` tests):
- Fixed `resize_overlay_by` mutex self-deadlock when locked or non-interactive (`test_resize_overlay_locked_or_non_interactive_does_not_deadlock`).
- Removed `tao::set_ignore_cursor_events` (which asynchronously triggered `SW_HIDE` and stripped `TOOLWINDOW`/`NOACTIVATE` after interactive timeout); switched to pure Win32 `GWL_EXSTYLE` + main-thread `run_on_main_thread`.
- Replaced mid-drag `setTimeout(140)` save with trailing debounced `onMoved` listener while dragging.
- Stopped header `Lock`/`Hide` button clicks from bubbling `mousedown` to drag bar.
- Subclassed WebView2 child HWNDs (`EnumChildWindows` `WM_MOUSEACTIVATE -> MA_NOACTIVATE`) + added `tabIndex={-1}` / `onMouseDown.preventDefault()` on overlay buttons + `"focusable": false`.
- Unified lock order (`settings -> runtime -> words -> db`), added runtime `WM_DISPLAYCHANGE`/`WM_DPICHANGED`/`WM_SETTINGCHANGE` re-anchoring, fixed bottom-right anchor-preserving resize (`test_bottom_right_resize_keeps_top_left_pinned`), reset Interactive timeout on user actions (`test_refresh_interactive_deadline_invalidates_previous_timer`), derived progress from SQLite (`test_known_count_does_not_double_count_repeated_known_marks`), added `#[serde(default)]` + `NaN`/Inf sanitization (`test_partial_settings_json_uses_serde_defaults`, `test_non_finite_geometry_values_are_sanitized`), surfaced hotkey warnings in Tray/UI, and fixed Tray hide/restore semantics.

---

## 4. Known Limits & Deferred Items (Tracked for Phases 2–6)

- **WebView2 Baseline RAM (`159.34 MB` vs `90 MB` initial theoretical goal):** Rust core uses only `5.25 MB` RAM and `0.03%` idle CPU; the remaining `~154 MB` is Edge WebView2 v159's mandatory multi-process baseline (Browser + GPU + 1 Renderer + Network + Storage). Phase 6 will evaluate `ICoreWebView2_3::TrySuspend()` during Temporary Hide / Smart Hide and `--js-flags=--max-old-space-size=64` to shrink idle footprint further.
- **Unexercised Interactive Manual Matrix:** Physical mouse drag across a dual-monitor disconnect and live `100% -> 150%` Windows Settings DPI switching were verified by unit tests + `WM_DPICHANGED` hook, not yet manually dragged on a second physical monitor (host currently has 1 connected display `DISPLAY1`).
- **Deferred Minor Polish (from Code Review):**
  1. Shuffle Phase 1 Review Preview answer position (`[1]` currently holds correct answer; Phase 3 replaces preview with real FSRS + Smart Distractor engine).
  2. Use `rcMonitor` instead of `rcWork` when attributing a window dragged slightly over the taskbar.
  3. Upgrade Tray theme/mode/lock items to `CheckMenuItem` with live checkmarks.
  4. Replace dark-only Tailwind utility tints with light/dark CSS variables when Light Mode toggle is exposed in Phase 4 Overlay Studio.
  5. Note `backdrop-filter: blur()` on transparent WebView2 does not blur external desktop windows behind the HWND on Windows 11 (optional DWM Acrylic evaluation in Phase 4/6).
