# 40. Dán ảnh vào chỗ trống

Status: DONE (2026-12-28)
Blocked by: 33, 38, 39

Story: US-54. Người dùng yêu cầu 28/12/2026, kèm ảnh chụp có 5 khung xanh ở các khoảng trống trên trang: thêm ảnh minh họa, hoặc vẽ, vào đúng những chỗ đó.

## Việc

- Migration 0016: bảng `pictures`, cột `strokes.picture`. Ảnh dán là một dòng `strokes`, nên chỗ bám, bản nháp, dò lại và Bản cũ dùng chung với Nét bút.
- `services/pictures.rs`, `store/pictures.rs`: cất file ảnh, dọn lúc mở app. Command `picture_add`, `bookdoc://picture/{hash}`.
- `src/ui/read/pictureFrame.ts`: khung chọn, dời, đổi cỡ, xóa. `src/ui/Pictures.tsx`: nút Dán ảnh, Ctrl + V, kéo thả.
- `textInk.ts`, `padInk.ts`, `pdfPages.ts`: hiện ảnh dưới các nét, đổi ra chỗ bám.

## Comments

**2026-12-28, tự chốt theo đề xuất:**

- Tên là Ảnh dán, để không lẫn với ảnh chèn giữa chữ trong Bài viết.
- Bám vào đầu đoạn văn ngang với ảnh, không bám vào chữ gần nhất: ảnh ở bên phải danh sách không bị kéo theo đoạn văn dài ở dưới.
- File ảnh không xóa ngay khi bỏ ảnh, để Hoàn tác được. Dọn ở lần mở app sau, trừ ảnh còn trong bản nháp.
- Đang viết thì thả vào chữ vẫn là ảnh trong bài như trước, chỉ chỗ trống bên cạnh chữ mới là Ảnh dán. Ctrl + V khi con trỏ đang ở trong bài cũng vẫn là ảnh trong bài.
- Tẩy không xóa ảnh, để tẩy nét vẽ trên ảnh không làm mất ảnh.
- Tối đa 32 MB một ảnh, vì giao diện nạp cả ảnh một lần.

Kiểm bằng `scripts/thu-dan-anh.mjs`, các script giao diện còn lại và test Rust.
