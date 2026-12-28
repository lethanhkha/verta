# Changelog — Verta

Tất cả các thay đổi đáng chú ý của dự án **Verta** được ghi nhận theo chuẩn [Semantic Versioning](https://semver.org/).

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
