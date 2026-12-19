# IELTS Flow — Ambient Vocabulary Learning

> **Absorb vocabulary while you work—without losing window focus.**

**IELTS Flow** is a native Windows 11 desktop application built with **Tauri v2, Rust, React 19, TypeScript, and SQLite (WAL + FTS5)**. It surfaces IELTS vocabulary, collocations, and phrasal verbs in a non-intrusive ambient overlay backed by **FSRS-6** spaced repetition, offline neural TTS, and a 5-layer fullscreen smart-hide engine.

## Studio Frame Previews

| Aurora Nordic | Lo-Fi Study | Cyber Deck | Matcha Zen |
| :---: | :---: | :---: | :---: |
| ![Aurora Nordic](src/assets/frames/aurora_nordic.webp) | ![Lo-Fi Study](src/assets/frames/lofi_study.webp) | ![Cyber Deck](src/assets/frames/cyber_deck.webp) | ![Matcha Zen](src/assets/frames/matcha_zen.webp) |

## Key Engineering Highlights

- **Zero Focus Stealing (`WS_EX_NOACTIVATE`):** Click directly on audio playback, phrase-word definitions, or quiz options—including on a dedicated left-half secondary monitor companion panel—without stealing keyboard focus from your IDE or active window.
- **Active Recall Quiz Engine (FSRS-6):** Tracks genuine active computer time via Win32 `GetLastInputInfo` and expands gently during natural typing pauses (`>= 1.8s` idle) across 7 recall modes (multiple choice, sentence cloze, collocation match, audio recognition, opt-in typing recall) with a strict 3-correct mastery rule.
- **100% Offline Dictionary & Neural Audio:** Ships with 4,197 curated IELTS entries (single words, collocations, phrasal verbs, academic chunks with Oxford IPA + translated example sentences) and a 45,000+ offline English–Vietnamese lookup index. Supports cached UK/US pronunciation via **Piper Neural TTS** with Windows WinRT fallback.
- **5-Layer Per-Monitor Smart Hide:** Automatically hides during Direct3D/borderless gaming, fullscreen video, presentations, Windows DND, or user-excluded `.exe` apps—with zero DLL injection and zero global keyboard/mouse hooks.
- **Low-Memory Control Center:** Destroy-on-close WebView2 architecture releases dashboard RAM when closed, while keeping full FTS5 search, CSV/JSON import-export, Overlay Studio (20 frames), and SQLite Online Backup/Restore (`PRAGMA integrity_check`).
- **Privacy-First Optional AI:** Disabled by default; optional OpenAI-compatible explanations store API keys exclusively in **Windows Credential Manager (`keyring`)**.

## Global Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt+1` | Toggle drag & resize mode |
| `Alt+2` | Quick hide / show overlay |
| `Alt+3` | Replay pronunciation without stealing focus |
| `Alt+A / B / C / D` | Answer active quiz directly |
| `Alt+S` / `Alt+T` | Defer quiz / Opt-in typing recall (`Esc` restores focus) |

## Architecture

```text
src/                          React 19 + TypeScript + Tailwind CSS v4
├── entries/                  4 independent WebView entries: vocab-overlay, review-overlay, control-center, quick-dict
├── features/overlays/        20 studio & minimal frame themes, companion panel, ambient review engine
├── features/control-center/  Analytics overview, FTS5 library, practice mode, Overlay Studio, settings
└── lib/                      Typed Tauri IPC wrappers & DTOs

src-tauri/                    Rust backend (Tauri v2)
├── migrations/               SQLite WAL + FTS5 schema migrations
├── resources/                Compressed IELTS dataset & 45k offline reference dictionary
└── src/                      Win32 overlay/smart-hide manager, FSRS-6 scheduler, Piper TTS, keyring AI client
```

## Build from Source (Windows 10/11 x64)

**Prerequisites:** WebView2 Runtime, Node.js 20+, `pnpm`, Rust toolchain (`cargo`/`rustc`).

```powershell
pnpm install
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --bundles nsis
```

Open-source linguistic dataset attributions are documented in [docs/DATA_LICENSES.md](docs/DATA_LICENSES.md).

## License

MIT License — see [LICENSE](LICENSE).
