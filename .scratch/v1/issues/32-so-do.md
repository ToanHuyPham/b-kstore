# 32. Sơ đồ

Status: DONE (2026-12-27)
Blocked by: 17, 31

Story: US-52, là phần A của ticket 03. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Khung vẽ dùng chung cho Sơ đồ là Tài liệu riêng và Sơ đồ trong Bài viết: `src/ui/DiagramBoard.tsx`, phần tính toán ở `src/edit/diagram.ts`.
- Rust nhận ra Sơ đồ và lấy chữ để tìm: `services/diagram.rs`. Bản nháp, Xong, Bản cũ dùng lại `services/edit.rs`.
- Tách phần tự lưu, Xong, Bỏ thay đổi của màn hình Viết ra `src/ui/writing.tsx` để hai màn hình cùng dùng.

## Comments

**Tự chốt theo đề xuất, khác bản nháp ở vài chỗ:**

- Một file `.svg` có dữ liệu bên trong, không phải `.json` kèm `.svg`: chỉ một File gốc, app khác mở được ngay, đưa lại vào app vẫn sửa được. File bị app khác lưu lại mà mất dữ liệu thì thành ảnh thường.
- Database ghi `kind = 'image'` kèm cột `is_diagram`. Thêm giá trị vào CHECK của SQLite phải dựng lại cả bảng `revisions`, không đáng rủi ro với dữ liệu thật.
- Chữ trong hình dùng Segoe UI, vì `.svg` xem như ảnh không dùng được font của app.
- Sơ đồ trong Bài viết là hình riêng của bài, không tự đổi theo một Tài liệu Sơ đồ khác.
- Chưa làm: bút vẽ tự do trên Sơ đồ, xuất PNG.

Sửa luôn: hộp thoại đang mở mà chuyển sang app khác rồi quay về thì khung soạn phía sau giành lại bàn phím. Giờ phần phía sau là `inert`.

Kiểm bằng `scripts/thu-so-do.mjs` và `scripts/thu-app-that.mjs`.
