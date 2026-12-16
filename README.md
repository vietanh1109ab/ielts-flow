# IELTS Flow — Ambient Vocabulary Learning

> **Học mà không có cảm giác mình đang phải học.**

**IELTS Flow** là ứng dụng desktop Windows 11 thuần gốc (**Tauri v2 + Rust + React 19 + TypeScript + SQLite WAL/FTS5**) giúp bạn hấp thụ và củng cố từ vựng + cụm từ IELTS một cách tự nhiên, nhẹ nhàng trong suốt thời gian làm việc trên máy tính mà không gây mất tập trung.

---

## Tính năng chính

### 1. Vocabulary Overlay (Học thụ động)
- Khung hiển thị nhỏ gọn ở góc trên bên phải (mặc định), luôn nổi trên cửa sổ thường (`WS_EX_TOPMOST`), **xuyên chuột (`WS_EX_TRANSPARENT`)** và **không bao giờ tự chiếm bàn phím (`WS_EX_NOACTIVATE`)**.
- **8 phong cách khung độc đáo** (chọn ngay trong Overlay Studio hoặc System Tray):
  - **Phi chữ nhật hiện đại:** *Chibi Fox Speech Bubble (mặc định)*, *Chamfered Sci-Fi HUD*, *Frosted Cloud & Moon*, *Swallowtail Ribbon Bookmark*
  - **Tối giản & Chibi cổ điển:** *Obsidian Glass*, *Chibi Owl Buddy*, *Dynamic Capsule*, *Cozy Chibi Cat*
- **3 chế độ mật độ:** `Micro` (Từ + Nghĩa), `Compact` (Từ + IPA + Ví dụ), `Full` (Đầy đủ + Collocation + nút thao tác).
- Tự luân phiên thông minh theo tỉ lệ **45% từ đến hạn · 35% từ đang học · 20% từ mới** (chống bão hòa backlog, tôn trọng cooldown 15 phút, tự dừng khi máy idle hoặc Smart Hide).

### 2. Review Overlay (Active Recall chủ động)
- Xuất hiện nhẹ ở góc dưới bên trái sau mỗi **10–15 phút dùng máy tính thực tế** (đo bằng Win32 `GetLastInputInfo` và chờ nhịp nghỉ tay `>= 1.8s`).
- **7 dạng câu hỏi tăng dần độ khó theo FSRS-6:**
  1. Tiếng Anh → Nghĩa tiếng Việt
  2. Tiếng Việt → Từ tiếng Anh
  3. Điền từ vào câu (Sentence Cloze)
  4. Chọn Collocation IELTS phù hợp
  5. Nghe phát âm nhận diện từ (Audio Recognition)
  6. Gõ lại từ từ nghĩa (Typing Recall — **opt-in** bằng `Alt+T`, trả lại focus cửa sổ cũ ngay khi xong hoặc nhấn `Esc`)
  7. Tự nhớ & Lật đáp án (4 mức đánh giá FSRS)
- Bỏ qua / Hoãn (`Alt+S`) không bị tính sai; tự ẩn sau 25 giây; tự giải phóng 100% RAM WebView2 khi đóng.

### 3. Smart Learning Engine & Kho từ 3,849+ mục IELTS
- **FSRS-6 (Free Spaced Repetition Scheduler)** kết hợp kiểm tra phản xạ, bảo vệ backlog (tự giảm từ mới khi nợ ôn tăng) và phân tách điểm nhận diện (*recognition*) vs chủ động (*production*).
- **3,849 mục học đã kiểm chuẩn** từ nguồn mở hợp pháp (NGSL, NAWL, CEFR-J, Octanove C1/C2, FVDP, `ipa-dict`):
  - **2,380 từ đơn** + **920 collocations** + **340 phrasal verbs** + **209 academic chunks**
  - Chia 4 giai đoạn (*Foundation, Intermediate, Academic, Advanced*) và 12 chủ đề IELTS.
- **Phát âm Anh-Anh (UK) & Anh-Mỹ (US) 100% Offline:** Cache WAV cục bộ → **Piper Neural TTS** (tải 1 chạm ngay trong Settings) → Windows WinRT Speech.

### 4. Control Center (Dashboard & Quản lý)
- Mở từ System Tray (`★ Mở Control Center`), tự giải phóng 100% RAM WebView2 khi đóng cửa sổ (*Destroy-on-Close*).
- **Overview:** Biểu đồ 14 ngày, chuỗi ngày học (streak), tỷ lệ đúng, 4 giai đoạn mastery, chọn Mod học (*Chill / Balanced / Intensive / Review Only / Passive* và *Trộn 60/40 / Chỉ Từ đơn / Chuyên Cụm từ*).
- **Vocabulary Library:** Tìm kiếm FTS5 tức thời, lọc theo Stage/Topic/Trạng thái, thêm/sửa/xóa từ tùy chỉnh, **Import & Export CSV/JSON** đầy đủ.
- **Practice Mode:** Chủ động luyện tập 7 dạng bài và cập nhật trực tiếp vào FSRS.
- **Overlay Studio:** Live Preview 2 khung trực tiếp, chỉnh theme, Dark/Light, độ trong suốt, vị trí, chu kỳ và phím tắt.
- **Settings:** Tải giọng Piper UK/US 1 chạm, Smart Hide & App Exclusion, Do Not Disturb, Auto-Start, Sao lưu/Khôi phục SQLite an toàn, AI API tùy chọn và Giấy phép dữ liệu.

### 5. Smart Features & Quyền riêng tư
- **5-Layer Smart Hide:** Tự ẩn an toàn khi chơi game Direct3D/Borderless, xem video toàn màn hình, trình chiếu, bật DND, hoặc dùng ứng dụng trong danh sách loại trừ (`.exe`) — hỗ trợ **Per-Monitor** (chỉ ẩn màn hình đang fullscreen). **Tuyệt đối không inject DLL hay cài global keyboard/mouse hook.**
- **Quick Dictionary Offline (`Alt+Shift+D`):** Tra nhanh cục bộ trong **45,000+ mục từ điển Anh-Việt** + 3,849 mục IELTS, hỗ trợ tự nhận diện dạng chia từ (*strategies → strategy*), phát âm UK/US và **1 chạm thêm vào lịch FSRS**.
- **Adaptive Placement Test:** 16 câu thích ứng (~2 phút, có thể bỏ qua) ước lượng mức khởi đầu — minh bạch không tự nhận là kỳ thi/band điểm IELTS chính thức.
- **Optional OpenAI-Compatible AI API:** Tắt mặc định; chỉ gọi khi bạn chủ động bấm *"Giải thích AI"*; API Key lưu độc quyền trong **Windows Credential Manager** (`keyring`), không bao giờ lưu trong SQLite/JSON và tuyệt đối không tự gửi clipboard/màn hình.

---

## Bảng phím tắt nhanh

| Phím tắt | Chức năng | Phạm vi |
|---|---|---|
| `Alt+Shift+I` | Bật/tắt **Interactive Mode** (kéo thả, đổi kích thước, bấm nút trên Vocab Overlay) | Toàn hệ thống (tùy chỉnh được) |
| `Alt+Shift+H` | Ẩn / Hiện nhanh cả 2 Overlay | Toàn hệ thống (tùy chỉnh được) |
| `Alt+Shift+D` | Mở **Quick Dictionary** tra từ nhanh offline (tự nhận từ ngắn trong clipboard cục bộ) | Toàn hệ thống (tùy chỉnh được) |
| `Alt+1` / `Alt+2` / `Alt+3` / `Alt+4` | Chọn đáp án nhanh trên Review Overlay | Chỉ kích hoạt khi thẻ Review đang hiện |
| `Alt+H` | Hiện gợi ý / Lật thẻ Review | Chỉ kích hoạt khi thẻ Review đang hiện |
| `Alt+R` | Nghe lại phát âm UK của thẻ Review | Chỉ kích hoạt khi thẻ Review đang hiện |
| `Alt+S` | Hoãn (Snooze) thẻ Review không bị phạt FSRS | Chỉ kích hoạt khi thẻ Review đang hiện |
| `Alt+T` | Bật nhập liệu opt-in cho dạng **Typing Recall** (`Esc` để thoát & trả focus) | Chỉ kích hoạt trên thẻ Typing Recall |

---

## Cài đặt & Sử dụng trên Windows 11

### Cách 1: Dùng bộ cài đặt Windows (Khuyên dùng)
1. Chạy tệp cài đặt `IELTS Flow_1.0.0_x64-setup.exe` (tạo tại `src-tauri/target/release/bundle/nsis/`).
2. Cài đặt theo chế độ người dùng hiện tại (*Current User* — không yêu cầu quyền Administrator).
3. Mở **IELTS Flow** từ Start Menu; biểu tượng nằm trên **System Tray** (khay hệ thống góc dưới phải).

### Cách 2: Tự build từ mã nguồn
**Yêu cầu:** Windows 10/11 (x64), WebView2 Runtime (có sẵn trên Windows 11), Node.js 20+, `pnpm`, Rust toolchain (`cargo`/`rustc`).

```powershell
pnpm install
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build --bundles nsis
```

---

## Dữ liệu, Sao lưu & Bảo trì

- **Vị trí dữ liệu cục bộ:** `%LOCALAPPDATA%\IeltsFlow\`
  - `ieltsflow.db` — Cơ sở dữ liệu SQLite (WAL mode + FTS5) chứa kho từ, lịch sử FSRS và cấu hình.
  - `backups/` — Bản sao lưu tự động hằng ngày (`daily_YYYY-MM-DD.db`), bản sao lưu trước migration (`pre_migration_v*.db`) và sao lưu thủ công (`manual_*.db`).
  - `audio_cache/` — Cache âm thanh WAV offline.
  - `piper/` — Engine & model giọng Piper Neural TTS (nếu đã tải từ Settings).
- **Khôi phục an toàn:** Mở `Control Center → Settings → Sao lưu & Khôi phục`. Mọi tệp sao lưu đều được kiểm tra `PRAGMA integrity_check`, nâng cấp lược đồ tự động và khôi phục bằng SQLite Online Backup API (không gây hỏng file khi đang chạy).
- **Giấy phép dữ liệu nguồn mở:** Xem chi tiết tại [docs/DATA_LICENSES.md](docs/DATA_LICENSES.md).

---

## Kiến trúc mã nguồn

```text
├── src/                        # React 19 + TypeScript + Tailwind CSS v4
│   ├── entries/                # 4 entry độc lập: vocab-overlay, review-overlay, control-center, quick-dict
│   ├── features/overlays/      # FrameChrome (8 themes), ChibiMascot, VocabOverlayApp, ReviewOverlayApp
│   ├── features/control-center/# Overview, Library, Practice, OverlayStudio, Settings, PlacementModal
│   ├── features/quick-dict/    # Popup tra từ nhanh 45,000+ mục
│   └── lib/                    # Typed IPC wrappers & DTOs
├── src-tauri/
│   ├── migrations/             # 0001_phase1_core, 0002_phase2_learning_engine, 0003_phase5_smart_features
│   ├── resources/              # ielts_core_v1.json.gz (3,849 mục) & dict_ref_v1.json.gz (45,000 mục)
│   └── src/
│       ├── ai/                 # OpenAI-compatible opt-in client + Windows Credential Manager (keyring)
│       ├── audio/              # 3-Tier offline audio + 1-click Piper installer
│       ├── commands/           # Tauri IPC commands (overlay, control_center, phase5)
│       ├── db/                 # SQLite WAL, FTS5 library_repo, dict_repo, pack_repo, backup
│       ├── learning/           # FSRS-6 engine, adaptive question_engine, scheduler, placement
│       ├── overlay/            # Config, geometry (DPI/multi-monitor), runtime state
│       ├── tray/               # System Tray với CheckMenuItem đồng bộ thời gian thực
│       └── windows_native/     # Win32 overlay_style (WS_EX_NOACTIVATE/TrySuspend), smart_hide, clipboard, monitors
├── data-pipeline/              # Script tái tạo & kiểm định dataset nguồn mở
└── docs/                       # Tài liệu kiểm định từng Phase & giấy phép dữ liệu
```
