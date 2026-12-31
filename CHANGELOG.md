# Changelog — Verta

Tất cả các thay đổi đáng chú ý của dự án **Verta** được ghi nhận theo chuẩn [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-31 — Production GA (Multi-Platform, Watch Folder, Presets & History, Admin Dashboard)

### Tính năng mới
- **Batch Presets & Đồng bộ Lịch sử (Web ↔ Desktop):**
  - Thêm Alembic migration `0002_presets_and_history_meta` tạo bảng `user_presets` và mở rộng metadata cho `conversion_logs` (`input_filename`, `output_format`, `duration_ms`, `error_message`).
  - Khách (Guest Mode) lưu preset cục bộ qua `localStorage`; tài khoản đã đăng nhập tự đồng bộ Cloud qua `/api/presets` và xem/lọc/xóa lịch sử qua `/api/history`.
- **Desktop Watch Folder (Tauri v2 + Rust `notify`):**
  - Theo dõi thư mục tự động trên máy (Direct Disk, không tốn RAM IPC) cho Ảnh, Audio và Video với debounce ổn định kích thước file, chống vòng lặp đệ quy, và luồng sự kiện real-time `watch-job-event` lên giao diện.
- **Admin Dashboard (chỉ hiển thị với tài khoản `admin`):**
  - Tổng quan KPI thực tế từ database, biểu đồ ngang Top công cụ, tìm kiếm & lọc người dùng, cấp/hạ gói `Free` / `Pro` / `Admin` kèm số ngày hết hạn (tự ghi bảng `subscriptions`).
  - Tự động hạ gói `Pro` quá hạn về `Free` khi kiểm tra quota.
  - Cấu hình hạn mức & trạng thái mở bán gói Pro (mặc định vẫn giữ **"Sắp ra mắt"** cho người dùng thường).
- **Multi-Platform Desktop Release & Auto-Update:**
  - Nâng cấp GitHub Actions phát hành song song cho **Windows x64** (`.zip`/`.exe`/`.msi`), **macOS Apple Silicon** (`.dmg`/`.app.tar.gz`), và **Linux x86_64** (`.AppImage`/`.deb`) kèm tệp `latest.json` hợp nhất đa nền tảng ký số Ed25519.
  - Tự nhận diện hệ điều hành cho nút tải Verta Desktop trên Web.

## [0.6.0] - 2026-12-30 — E-book, Archives, Data & Fonts Studio

### Tính năng mới
- **Utility Hub (`Tiện ích & Dữ liệu`) — 4 công cụ hợp nhất trong 1 mục Sidebar gọn gàng:**
  - **Dữ liệu (`JSON`, `YAML`, `XML`, `TOML`, `CSV`, `XLSX`):** chuyển đổi 2 chiều qua tải tệp hoặc **Dán văn bản trực tiếp (Paste & Convert)**; hỗ trợ UTF-8 tiếng Việt, làm phẳng khóa lồng nhau (flatten nested), Pretty format, chọn dấu phân cách CSV (`,`, `;`, `\t`), tự bọc mảng/xử lý `null` cho TOML, làm sạch tên thẻ XML.
  - **Nén & Giải nén (`ZIP`, `7Z`, `RAR`, `TAR`, `TAR.GZ`, `TAR.BZ2`, `TAR.XZ`):** xem cây thư mục bên trong gói nén, giải nén & đóng gói lại (repack), gom nhiều tệp tạo gói nén mới (hỗ trợ mật khẩu `.7z`).
  - **E-book & Truyện tranh (`EPUB`, `MOBI`, `AZW3`, `FB2`, `CBZ`, `CBR` → `EPUB 3`, `PDF`, `DOCX`, `HTML`, `TXT`, `CBZ`):** tự đọc metadata (tên sách, tác giả, số chương/trang), cho phép chỉnh sửa Title/Author khi xuất EPUB, sắp xếp tự nhiên (natural sort) trang truyện tranh, render PDF bằng PyMuPDF Story/ảnh nguyên trang.
  - **Font Studio (`TTF`, `OTF`, `WOFF`, `WOFF2`):** kiểm tra metadata font, đánh giá **hỗ trợ ký tự tiếng Việt**, chuyển đổi định dạng web font và sinh sẵn đoạn CSS `@font-face` để sao chép.
- **Nhận diện thông minh (`SmartConvertPanel`):** tự nhận diện tệp dữ liệu, tệp nén, e-book/truyện tranh và font chữ để mở thẳng đúng tab trong Utility Hub.

### Bảo mật
- **Chống Zip Slip & Zip Bomb:** xác thực mọi đường dẫn thành viên trước khi giải nén (chặn `..`, đường dẫn tuyệt đối, drive letter, symlink/hardlink thoát ra ngoài) và áp giới hạn an toàn `<= 2,000` tệp / `<= 500 MB`.
- **Docker & CI:** bổ sung `p7zip-full` và `libarchive-tools` để xử lý nén/giải nén ổn định trên Linux.

## [0.5.0] - 2026-12-29 — Video & GIF Studio (Desktop-First FFmpeg)

### Tính năng mới
- **Video & GIF Studio (tái sử dụng FFmpeg bundled — không tăng dung lượng bộ cài Desktop):**
  - Hỗ trợ **10 định dạng video**: `MP4`, `MKV`, `MOV`, `AVI`, `WEBM`, `WMV`, `FLV`, `M4V`, `3GP`, `TS` kèm tự động kiểm tra tương thích container ↔ codec.
  - **Chuyển đổi & Nén Video:** chọn codec (`Auto`, `H.264`, `H.265`, `VP9`, `AV1`), độ phân giải (`2160p/1080p/720p/480p/360p`), FPS, tắt âm thanh, và 2 chế độ nén: **CRF** hoặc **Dung lượng mục tiêu (Target MB)** với preset nhanh cho `Discord (8 MB)`, `Zalo/Email (25 MB)`, `Telegram (50 MB)`.
  - **Video → GIF & Animated WebP:** GIF 2 bước `palettegen` + `paletteuse` chống vỡ màu và Animated WebP 24-bit sắc nét.
  - **Cắt Video (Trim):** trình phát `<video>` xem trước trực tiếp + nút bắt mốc Bắt đầu / Kết thúc, hỗ trợ **Siêu tốc (`-c copy`)** hoặc **Chính xác (Re-encode)**.
  - **Trích xuất Phụ đề:** tự quét track phụ đề nhúng và xuất `.srt`, `.vtt`, hoặc `.ass` (chặn an toàn phụ đề bitmap).
- **Desktop Direct Disk Processing (0 MB RAM IPC overhead):**
  - Bổ sung `apps/desktop/src-tauri/src/video.rs` hỗ trợ chọn tệp gốc & nơi lưu trực tiếp qua native dialog cho video nặng hàng trăm MB / GB.

## [0.4.1] - 2026-12-29 — Live Auto-Update Indicator (Antigravity Style)

### Cải tiến
- **Tự động phát hiện bản mới nền liên tục trên Verta Desktop:** kiểm tra sau **2 giây** khi mở app, lặp lại mỗi **10 phút**, và khi người dùng quay lại cửa sổ (`focus` / `visibilitychange`, debounce 60s).
- **Hiển thị nút cập nhật nổi bật ngay lập tức (không che màn hình):**
  - Top Bar hiện pill **Cập nhật vX.Y.Z** màu tím nổi bật kèm chấm sáng nhấp nháy.
  - Chân Sidebar tự chuyển thành nút **Cập nhật lên vX.Y.Z** mở thẳng modal cập nhật (không cần bấm kiểm tra lại).
  - Khi đang ở bản mới nhất, chân Sidebar gọn gàng với số phiên bản và icon kiểm tra thủ công.

## [0.4.0] - 2026-12-29 — Audio Studio (Hybrid FFmpeg)

### Tính năng mới
- **Audio Studio (Hybrid Local FFmpeg + Cloud FFmpeg):**
  - Hỗ trợ **10 định dạng âm thanh đích**: `MP3`, `WAV`, `FLAC`, `AAC`, `M4A`, `OGG`, `OPUS`, `WMA`, `AIFF`, `AMR`.
  - Hỗ trợ **tách âm thanh từ 10 định dạng video phổ biến** (`MP4`, `MKV`, `MOV`, `AVI`, `WEBM`, `WMV`, `FLV`, `M4V`, `3GP`, `TS`) kèm phát hiện sớm video không có track âm thanh.
  - **Tùy chỉnh chuyên sâu:** Bitrate (`64–320 kbps`), Sample Rate, Channels (Mono/Stereo), chuẩn hóa âm lượng **EBU R128**, xóa Metadata, tự chuẩn hóa tham số nghiêm ngặt cho `AMR-NB` (`8000 Hz` mono) và `OPUS`.
  - **Cắt âm thanh (Trim):** tự động đọc thời lượng, tích hợp trình phát `<audio>` kèm nút đánh dấu nhanh mốc Bắt đầu / Kết thúc theo thời gian đang phát.
  - **Gộp âm thanh (Merge):** gộp mượt nhiều tệp khác định dạng / sample rate bằng filter graph `aresample` + `concat`, hỗ trợ sắp xếp thứ tự ↑/↓.
  - **Nghe thử trực tiếp & Tải `.ZIP`:** hỗ trợ stream preview âm thanh trên Web và đóng gói `.ZIP` cục bộ bằng `fflate` trên Desktop.
- **Desktop Native FFmpeg Engine (Tauri v2 Rust):**
  - Bổ sung `apps/desktop/src-tauri/src/audio.rs` với Smart FFmpeg Resolver (`bundled` → `PATH`), cờ `CREATE_NO_WINDOW` không nháy cửa sổ đen trên Windows, RAII dọn file tạm tự động, và 5 Tauri commands.
  - Nhúng sẵn `ffmpeg.exe` + `ffprobe.exe` (bản essentials static) vào cả bộ cài NSIS/MSI và bản Portable `.zip` để dùng offline 100%, không tốn Cloud quota.

### Hạ tầng & CI/CD
- Bổ sung `ffmpeg` và `libavcodec-extra` vào `Dockerfile` và job `Test` của CI.
- Cập nhật `.github/workflows/release-desktop.yml` tự động tải, kiểm chứng và đóng gói FFmpeg essentials cho Windows x64.

## [0.3.1] - 2026-12-29 — Auto-Updater & Version Sync

### Tính năng mới
- **Tự động phát hiện & cập nhật trên Verta Desktop (Tauri v2):**
  - Tích hợp `tauri-plugin-updater` chính chủ với xác thực chữ ký số Ed25519 và endpoint GitHub Releases `latest.json`.
  - Bổ sung module Rust `apps/desktop/src-tauri/src/updater.rs` gồm 4 lệnh: `get_desktop_meta`, `check_app_update`, `install_app_update`, `get_update_progress` (chống gọi trùng khi đang tải, nhận diện chế độ Portable).
  - Giao diện Obsidian Studio mới (`UpdateModal.tsx`): hiển thị phiên bản mới, changelog, thanh tiến trình tải `%`, lưu tùy chọn *"Bỏ qua phiên bản này"*, và callout hướng dẫn riêng cho bản Portable (`.zip`) kèm tùy chọn chuyển sang cài đặt NSIS.
  - Nút **"Kiểm tra cập nhật"** ở chân Sidebar Desktop và pill **"Cập nhật vX.Y.Z"** trên Top Engine Bar.
- **Đồng bộ phiên bản Web:**
  - `GET /api/health` trả thêm trường `"version"` đồng bộ với ứng dụng.
  - Tự động phát hiện bản Web mới sau khi deploy và hiển thị nút tải lại trang nhẹ nhàng trên Top Engine Bar.

### Hạ tầng & CI/CD
- Nâng cấp `.github/workflows/release-desktop.yml`: tự động ký số bộ cài NSIS bằng `TAURI_SIGNING_PRIVATE_KEY`, xuất `*.exe.sig` và sinh manifest `latest.json` lên GitHub Releases.

## [0.3.0] - 2026-12-29 — Document & PDF Mastery

### Tính năng mới
- **Document Hub (Office, Bảng tính & Markdown/HTML):**
  - Chuyển đổi đa định dạng qua `converters/office_engine.py` & `converters/document_converters.py`:
    - `DOCX / DOC / RTF / ODT` → `PDF`, `PNG`
    - `XLSX / XLS / ODS` → `PDF`, `PNG`, `CSV` (UTF-8 BOM cho Excel Việt Nam), `JSON`
    - `CSV` → `XLSX`, `JSON`, `PDF`
    - `PPTX / PPT / ODP` → `PDF`, `PNG`
    - `MD` → `PDF`, `HTML`, `DOCX`
    - `HTML / HTM` → `PDF`, `TXT`
    - `TXT` → `PDF`, `DOCX`
  - Hỗ trợ hiển thị tiếng Việt Unicode chuẩn trên PDF xuất từ Markdown/HTML/CSV/TXT.
  - Thêm endpoint `GET /api/documents/formats` và `POST /api/documents/convert` (có kiểm soát quota và tải `.ZIP` cho đầu ra nhiều trang).
- **PDF Studio Pro:**
  - **Sắp xếp & Xoay trang trực quan:** tạo thumbnail từng trang (`/api/pdf/thumbnails`), di chuyển trái/phải, xoay 90°, xóa trang (`/api/pdf/organize`).
  - **Watermark & Đánh số trang tiếng Việt:** font TrueType Unicode không vỡ dấu, tùy chỉnh vị trí (`center`, góc, `tile`), góc xoay, độ mờ, màu và đánh số `Trang 1/N` (`/api/pdf/watermark`).
  - **Khóa mật khẩu AES-256:** đặt mật khẩu mở file, mật khẩu chủ tùy chọn và phân quyền In / Sao chép (`/api/pdf/protect`).
  - **OCR PDF (Tiếng Việt + Anh):** nhận dạng ảnh scan qua Tesseract (`vie+eng`, `vie`, `eng`) xuất **Searchable PDF**, **DOCX**, hoặc **TXT** (`/api/pdf/ocr`).
  - **So sánh 2 PDF:** tính tỷ lệ tương đồng (`%`), đếm trang giữ nguyên/sửa/thêm/xóa, xem unified diff trực tiếp từng trang và tải báo cáo `.html` standalone (`/api/pdf/compare`).
- **Giao diện Obsidian Studio:**
  - Bổ sung mục **Tài liệu & Office** (`DocumentHubPanel.tsx`) trên Sidebar và nâng cấp **PDF Studio** (`PdfToolkitPanel.tsx`) lên 8 tab gọn gàng, bảo toàn 6 công cụ độc bản hiện có.

### Hạ tầng & Docker
- Bổ sung `libreoffice-calc`, `libreoffice-impress`, `tesseract-ocr`, `tesseract-ocr-vie`, `tesseract-ocr-eng` vào `Dockerfile`.
- Thêm `openpyxl>=3.1.2` và `markdown>=3.6` vào `requirements.txt`.

## [0.2.0] - 2026-12-28 — Image Pro (Local-First)

### Tính năng mới
- **Rust Core (`verta-image-core`):**
  - Bật hỗ trợ định dạng `TIFF` và `BMP` (tối ưu đầu ra chuẩn RGB).
  - Bổ sung giải mã vector `SVG` bằng `resvg` (100% pure Rust), render sắc nét đúng theo `max_width`.
  - Hỗ trợ xoay (`0° / 90° / 180° / 270°`) và lật ngang/dọc trực tiếp trong Rust Native.
- **Image Studio (Web & Desktop):**
  - Hỗ trợ giải mã ảnh iPhone **`HEIC/HEIF`** 100% cục bộ (0 upload) qua `heic-to` tách chunk lazy-load riêng (~101 KB gzip cho bundle chính).
  - Mở rộng định dạng đích: `WebP`, `PNG`, `JPEG`, `AVIF`, `BMP`, `TIFF` (Desktop Rust Native), `ICO (≤256)`.
  - Thanh **Preset 1 chạm**: `Tùy chỉnh`, `Web tối ưu`, `Shopee / TMĐT`, `MXH HD`, `Favicon (256px)`.
  - Công cụ **Xoay / Lật** và **Watermark chữ** (tùy chỉnh nội dung, 5 vị trí, độ mờ).
  - Nút **Tải tất cả (.ZIP)** nén cục bộ ngay trên máy bằng `fflate`.
- **Backend Cloud:**
  - Bổ sung `pillow-heif` và `HeicToPngConverter` cho tab *Tự động nhận diện* khi người dùng thả ảnh `.heic/.heif`.

### Quy trình & Hạ tầng
- Thiết lập chuẩn làm việc nhóm GitHub: `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/`, bộ Labels chuẩn, Milestone `v0.2.0`, tự động xóa nhánh sau merge và **Branch Protection** cho `main`.

## [0.1.0] - 2026-12-28 — Nền tảng Hybrid & Bộ công cụ độc bản

### Tính năng chính
- Giao diện **Obsidian Studio v2** (Sidebar Rail Workspace) cho cả Web và Windows Desktop (Tauri v2 + Rust).
- Giữ trọn 6 tính năng độc bản + bộ công cụ PDF Giai đoạn 1 (Tách PDF 1GB, Mở khóa, Gộp, Nén, `PDF ↔ Ảnh`).
- **Image Studio** ban đầu (`WebP`, `PNG`, `JPEG`, `ICO`) tích hợp Rust Native command & thanh trượt so sánh **Trước / Sau**.
- Hệ thống tài khoản (`fastapi-users` + Argon2id), Guest Mode không cần đăng nhập, Quota theo gói, gói nội bộ `ADMIN`, và Banner gợi ý tải Desktop khi file vượt 50 MB trên Web.
- Đóng gói **Verta Desktop Windows x64** (`Portable .zip`, `NSIS .exe`, `MSI .msi`) và CI/CD zero-downtime deploy lên VPS.
