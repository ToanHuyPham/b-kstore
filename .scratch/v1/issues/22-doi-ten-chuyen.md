# 22. Đổi tên, xếp thứ tự, chuyển Tài liệu

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-25, US-26

## Việc cần làm

Kéo thả và nút Lên, Xuống; chuyển sang Mục hoặc Sách khác.

## Xong khi

- Mọi tiêu chí của US-25, US-26 có test.

## Comments

**2026-12-26, từ ticket 19.** Đổi tên Tài liệu khi đang sửa bằng Office không đụng tới bản làm việc, vì tên bản làm việc lấy từ `revisions.file_name`.

**2026-12-26, đã làm.**

- Làm hết trong màn hình Sắp xếp Mục lục: mỗi Mục liệt kê Tài liệu, sửa tên tại chỗ, nút Lên và Xuống, kéo trong Mục hoặc sang Mục khác. Kéo tới mép thì tự cuộn, Esc là bỏ.
- Đánh dấu chọn nhiều Tài liệu thì có nút Chuyển tới, chọn Sách và Mục. Kéo một dòng đã chọn thì cả nhóm đi cùng.
- Bookmark, Chỗ đang đọc và Trạng thái đọc gắn với Tài liệu nên tự đi theo.
- Đổi tên khi còn bản nháp đang mở: bản nháp còn tên cũ thì đổi theo, để bấm Xong không quay về tên cũ.
- Tài liệu trong Thùng rác vẫn giữ chỗ trong Mục, để ticket 23 khôi phục về giữa hai Tài liệu cũ.
- Sửa kèm: kéo thả Mục của ticket 09 dùng kéo thả HTML5, thứ mà tài liệu của Tauri nói là không chạy trên Windows khi app nhận file kéo vào. Nay cả Mục và Tài liệu dùng pointer event (`src/ui/useDrag.ts`).
- Sửa kèm: gõ tên xong bấm ngay nút khác thì cả hai việc đều được làm. Trước đây việc thứ hai bị bỏ qua.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-sap-xep.mjs` (mới) và các script khác trên Edge ẩn.
- `scripts/thu-app-that.mjs` trên app thật: kéo một Tài liệu lên đầu Mục bằng event chuột gửi qua cổng debug, Rust giữ đúng thứ tự mới.

Giới hạn đã biết:

- Kéo sang Sách khác thì không được, phải dùng Chuyển tới.
- Chưa kéo bằng chuột cầm tay, và chưa thử kéo Mục trên app thật (đã thử trên Edge ẩn, cùng một đoạn code).

**Cần người dùng chốt:**

- Chuyển tới và đổi tên chỉ có trong Sắp xếp Mục lục, chưa có ở màn hình Đọc hay màn hình Sách. Đề xuất: giữ, dùng thấy thiếu thì thêm.
- Chuyển nhiều Tài liệu mà một cái không chuyển được (ví dụ vừa vào Thùng rác) thì không chuyển cái nào. Đề xuất: giữ.
