# IELTS Flow — Ambient Vocabulary Learning

> **Học mà không có cảm giác mình đang phải học.**

**IELTS Flow** là ứng dụng desktop Windows 11 thuần gốc (**Tauri v2 + Rust + React 19 + TypeScript + SQLite WAL/FTS5**) giúp bạn hấp thụ và củng cố từ vựng + cụm từ IELTS một cách tự nhiên, nhẹ nhàng trong suốt thời gian làm việc trên máy tính mà không gây mất tập trung.

---

## Tính năng chính

### 1. Thiết lập ban đầu thông minh & Hỗ trợ 2 màn hình (1/2 Màn phụ Laptop!)
- **Initial Setup Wizard 3 bước** tự mở ở lần chạy đầu tiên (có thể mở lại bất cứ lúc nào từ System Tray hoặc Control Center):
  - **Sơ đồ 2 màn hình thực tế trên Windows:** Tự nhận diện màn hình phụ đặt bên trái (ví dụ màn laptop bị màn hình chính che 1/2 bên phải) và gợi ý chế độ **Chỉ hiển thị 1/2 Bên Trái (`LeftHalf`)** + **Bảng học Companion** — hoàn toàn **0px vướng màn hình làm việc chính** và **0px lấn sang nửa bị che**!
  - **Quyền thao tác chuột trực tiếp 24/7 (`alwaysInteractive`):** Di chuột sang màn phụ và bấm ngay nút phát âm UK/US, đổi từ, chọn đáp án A/B/C, hoặc đổi khung trực tiếp mà **không cần `Alt+1`**, vẫn giữ chặt `WS_EX_NOACTIVATE` nên **tuyệt đối không bao giờ cướp con trỏ gõ code trên màn chính**.
  - **Safe Unplug Fallback:** Nếu rút màn hình phụ, app tự động thu gọn về Widget nhỏ trên màn chính (giữ nguyên cấu hình 2 màn hình trong SQLite để cắm lại là tự phục hồi Companion Panel).
- **20 mẫu khung Studio & Chibi cao cấp** (đổi 1 chạm ngay trong ngăn kéo `🎨 Khung` hoặc Overlay Studio):
  - **4 Chibi Studio minh họa sắc nét:** *Cáo Tuyết 9 Đuôi Studio*, *Shiba Cafe Học Giả*, *Mèo Sao Đêm Cozy*, *Cú Học Giả Midnight*
  - **8 Nghệ thuật & Lo-Fi:** *Kyoto Hoa Anh Đào*, *Lo-Fi Đêm Mưa Tokyo*, *Cực Quang Bắc Cực*, *Neo-Tokyo Cyber Deck*, *Zen Matcha Trúc Xanh*, *Thư Viện Oxford Cổ Điển*, *Mây Hoàng Hôn Ghibli*, *Đại Dương Phát Quang*
  - **8 Tối giản & Vector cổ điển:** *Obsidian Glass*, *Đám Mây & Trăng Khuyết*, *Chamfered HUD*, *Dynamic Capsule*, *Ribbon Bookmark*, *Cáo/Cú/Mèo Vector*
- **Click vào từng từ đơn trong cụm từ để xem nghĩa tức thời (100% Offline):** Khi hiển thị cụm từ nhiều chữ (như `raise public awareness`, `play a crucial role`, `cut down on`, hoặc trong thẻ `Collocation`), bấm trực tiếp vào bất kỳ từ đơn nào để xem ngay nghĩa tiếng Việt, loại từ, IPA chuẩn Oxford, bấm `🔊` nghe phát âm từ đơn đó hoặc `＋ Học từ này` để đưa riêng từ đơn vào lịch FSRS — hoàn toàn không cướp focus gõ phím.
- **Chế độ Widget nhỏ gọn** vẫn hỗ trợ đầy đủ `Micro / Compact / Full`, viền trong suốt 100%, `Alt+1` kéo thả/đổi cỡ và `Alt+2` ẩn/hiện nhanh.
- Tự luân phiên thông minh theo tỉ lệ **45% từ đến hạn · 35% từ đang học · 20% từ mới** (chống bão hòa backlog, tôn trọng cooldown 15 phút, tự dừng khi máy idle hoặc Smart Hide).

### 2. Active Recall Quiz tại chỗ (Trắc nghiệm thông minh)
- Sau mỗi **10–15 phút dùng máy tính thực tế** (đo bằng Win32 `GetLastInputInfo` và chờ nhịp nghỉ tay `>= 1.8s`), **chính khung góc trên bên trái** tự mở rộng nhẹ nhàng thành bài kiểm tra Active Recall rồi tự thu gọn lại sau khi trả lời.
- **Ưu tiên Trắc nghiệm 3 đáp án A/B/C ngay từ đầu** (`Alt+A/B/C` hoặc bấm trực tiếp) và tăng dần độ khó theo FSRS-6 qua **7 dạng câu hỏi:**
  1. Tiếng Anh → Nghĩa tiếng Việt (mặc định đầu tiên)
  2. Tiếng Việt → Từ tiếng Anh
  3. Điền từ vào câu (Sentence Cloze)
  4. Chọn Collocation IELTS phù hợp
  5. Nghe phát âm nhận diện từ (Audio Recognition)
  6. Gõ lại từ từ nghĩa (Typing Recall — **opt-in** bằng `Alt+T`, trả lại focus cửa sổ cũ ngay khi xong hoặc nhấn `Esc`)
  7. Tự nhớ & Lật đáp án (4 mức đánh giá FSRS)
- Bỏ qua / Hoãn (`Alt+S`) không bị tính sai; trả lời sai giữ phản hồi đáp án đúng `2.4 giây` để ghi nhớ ngay; tự ẩn sau 25 giây.

### 3. Smart Learning Engine & Kho từ 4,197 mục IELTS chuẩn Oxford (Mặc định lọc B2 quay đầu)
- **FSRS-6 (Free Spaced Repetition Scheduler)** kết hợp **quy tắc ghi nhớ chặt chẽ 3/3**: chỉ đánh dấu một từ là **Đã nhớ (Thành thạo)** sau khi người dùng trả lời đúng **3 lần trắc nghiệm Active Recall** trên từ đó (hiển thị tiến độ trực tiếp `Nhớ 0/3` → `1/3` → `2/3` → `✓ Đã nhớ 3/3`), bảo vệ backlog và phân tách điểm nhận diện (*recognition*) vs chủ động (*production*).
- **Chế độ từ mới linh hoạt mỗi ngày:** `8 từ` (Nhẹ nhàng) · `16 từ` (Cân bằng — mặc định) · `24 từ` (Tăng tốc) · **Tự nhập tay (`1–100` từ/ngày)**.
- **4,197 mục học đã qua kiểm duyệt an toàn học thuật/công sở** từ nguồn mở hợp pháp (NGSL, NAWL, CEFR-J, Octanove C1/C2, FVDP, `ipa-dict`, **Tatoeba CC BY 2.0**) — mặc định giới hạn **B2 quay đầu (`2,569` mục A1–B2)** và có thể bật đầy đủ đến C2 bất cứ lúc nào:
  - **2,728 từ đơn** + **920 collocations** + **340 phrasal verbs** + **209 academic chunks**
  - **100% câu ví dụ tự nhiên kèm bản dịch nghĩa tiếng Việt chuẩn ngữ cảnh (4,197/4,197 câu)**, chuẩn IPA Oxford RP kèm weak forms cho cụm từ, lọc tuyệt đối nội dung nhạy cảm/NSFW.
  - Chia 4 giai đoạn (*Foundation, Intermediate, Academic, Advanced*) và 12 chủ đề IELTS.
- **Phát âm Anh-Anh (UK) & Anh-Mỹ (US) 100% Offline + Tự động đọc mỗi khi đổi từ (`Alt+3` đọc lại ngay):** Cache WAV cục bộ → **Piper Neural TTS** (tải 1 chạm ngay trong Settings) → Windows WinRT Speech.

### 4. Control Center (Dashboard & Quản lý)
- Mở từ System Tray (`★ Mở Control Center`), tự giải phóng 100% RAM WebView2 khi đóng cửa sổ (*Destroy-on-Close*).
- **Overview:** Biểu đồ 14 ngày, chuỗi ngày học (streak), tỷ lệ đúng, 4 giai đoạn mastery, chọn Mod học (*Chill / Balanced / Intensive / Review Only / Passive* và *Trộn 60/40 / Chỉ Từ đơn / Chuyên Cụm từ*).
- **Vocabulary Library:** Tìm kiếm FTS5 tức thời, lọc theo Stage/Topic/Trạng thái, thêm/sửa/xóa từ tùy chỉnh, **Import & Export CSV/JSON** đầy đủ.
- **Practice Mode:** Chủ động luyện tập 7 dạng bài và cập nhật trực tiếp vào FSRS.
- **Overlay Studio:** Live Preview 2 khung trực tiếp, chỉnh theme, Dark/Light, độ trong suốt, vị trí, chu kỳ và phím tắt.
- **Settings:** Tải giọng Piper UK/US 1 chạm, Smart Hide & App Exclusion, Do Not Disturb, Auto-Start, Sao lưu/Khôi phục SQLite an toàn, AI API tùy chọn và Giấy phép dữ liệu.

### 5. Smart Features & Quyền riêng tư
- **5-Layer Smart Hide:** Tự ẩn an toàn khi chơi game Direct3D/Borderless, xem video toàn màn hình, trình chiếu, bật DND, hoặc dùng ứng dụng trong danh sách loại trừ (`.exe`) — hỗ trợ **Per-Monitor** (chỉ ẩn màn hình đang fullscreen). **Tuyệt đối không inject DLL hay cài global keyboard/mouse hook.**
- **Quick Dictionary Offline (tùy chọn mở từ System Tray):** Tra nhanh cục bộ trong **45,000+ mục từ điển Anh-Việt** + 4,197 mục IELTS, hỗ trợ tự nhận diện dạng chia từ (*strategies → strategy*), phát âm UK/US và **1 chạm thêm vào lịch FSRS** (tắt phím tắt clipboard mặc định để không bao giờ ảnh hưởng thao tác bôi đen).
- **Adaptive Placement Test:** 16 câu thích ứng (~2 phút, có thể bỏ qua) ước lượng mức khởi đầu — minh bạch không tự nhận là kỳ thi/band điểm IELTS chính thức.
- **Optional OpenAI-Compatible AI API:** Tắt mặc định; chỉ gọi khi bạn chủ động bấm *"Giải thích AI"*; API Key lưu độc quyền trong **Windows Credential Manager** (`keyring`), không bao giờ lưu trong SQLite/JSON và tuyệt đối không tự gửi clipboard/màn hình.

---

## Bảng phím tắt nhanh

| Phím tắt | Chức năng | Phạm vi |
|---|---|---|
| `Alt+1` | Bật/tắt chế độ **Kéo thả & Đổi kích thước** (kéo di chuyển, kéo góc hoặc bấm `−`/`+` để đổi cỡ) | Toàn hệ thống (tùy chỉnh được) |
| `Alt+2` | **Ẩn / Hiện** khung nhanh | Toàn hệ thống (tùy chỉnh được) |
| `Alt+3` | **Đọc lại phát âm** từ hiện tại ngay lập tức (không cướp focus) | Toàn hệ thống (tùy chỉnh được) |
| `Alt+A` / `Alt+B` / `Alt+C` / `Alt+D` | Chọn nhanh đáp án trắc nghiệm (hoặc bấm trực tiếp bằng chuột) | Chỉ kích hoạt khi câu hỏi trắc nghiệm đang hiện |
| `Alt+H` | Hiện gợi ý / Lật đáp án | Chỉ kích hoạt khi câu hỏi trắc nghiệm đang hiện |
| `Alt+R` | Nghe lại phát âm UK | Chỉ kích hoạt khi câu hỏi trắc nghiệm đang hiện |
| `Alt+S` | Hoãn câu hỏi không bị tính sai | Chỉ kích hoạt khi câu hỏi trắc nghiệm đang hiện |
| `Alt+T` | Bật nhập liệu opt-in cho dạng **Typing Recall** (`Esc` để thoát & trả focus) | Chỉ kích hoạt trên thẻ Typing Recall |

---

## Cài đặt & Sử dụng trên Windows 11

### Cách 1: Dùng bộ cài đặt Windows (Khuyên dùng)
1. Chạy tệp cài đặt `IELTS Flow_1.2.3_x64-setup.exe` (tạo tại `src-tauri/target/release/bundle/nsis/`).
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
