## Tóm tắt thay đổi
- Mô tả ngắn gọn PR này giải quyết vấn đề gì và tại sao.
- Liên kết Issue: Closes #

## Loại thay đổi
- [ ] `feat` — Tính năng mới
- [ ] `fix` — Sửa lỗi
- [ ] `refactor` / `perf` — Tối ưu code / hiệu năng
- [ ] `docs` / `ci` / `chore` — Tài liệu / CI/CD / Bảo trì

## Cách kiểm thử
- [ ] Đã chạy kiểm thử backend (`pytest -q`):
- [ ] Đã chạy kiểm thử Rust core (`cargo test -p verta-image-core`):
- [ ] Đã chạy typecheck & build frontend (`npm --prefix apps/web run typecheck` & `build`):
- [ ] (Nếu có UI) Đã kiểm tra responsive & đính kèm ảnh chụp / GIF trước-sau

## Checklist trước khi Review
- [ ] PR chỉ thay đổi đúng phạm vi Issue, không sửa lan man
- [ ] Không commit `.env`, secret, token hay file tạm
- [ ] Tên hàm/biến/thông báo lỗi rõ nghĩa, đồng nhất với codebase
