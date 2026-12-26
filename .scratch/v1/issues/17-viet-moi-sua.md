# 17. Viết mới, sửa Bài viết, .md, .txt và tự lưu

Status: DONE (2026-12-26)
Blocked by: 04, 11
Spec: `docs/ban-nhap/index.html`. US-37, US-38, US-39; mô-đun `edit`

## Việc cần làm

Khung soạn Tiptap theo bản nháp màn hình Viết, bản nháp trong drafts, Xong thì tạo bản mới. Phần thêm của spec v0.4 làm ở ticket riêng.

## Xong khi

- Mọi tiêu chí của US-37, US-38, US-39 có test.
- Mở rồi lưu một file .md không sửa gì thì không tạo bản mới.

## Comments

- 25/12/2026: ticket 04 đã thử Markdown đi và về. Dùng ba phần giữ nguyên ở đó, đưa bộ 10 file mẫu vào test, và xác định "có sửa hay không" theo thao tác của người dùng, không so chữ.

**2026-12-26, đã làm.**

- Viết mới ở mỗi Mục và ở màn hình Đọc, Sửa cho Bài viết, .md, .txt. Khung soạn dùng Tiptap 3.35.3, chỉ nạp khi bắt đầu viết.
- Chữ của bản nháp nằm trong `edit_sessions`, ảnh vừa chèn nằm trong `drafts/{mã lần sửa}/`. Bài viết có ảnh lưu thành .zip gồm .md và `images/`, không còn ảnh nào thì lại là .md.
- Phần Markdown khung soạn không hiểu (thẻ HTML, chú thích cuối trang, công thức…) hiện nguyên chữ trong khung riêng. Bài mà khung soạn không giữ được đủ thì mở dạng chữ Markdown.
- "Có sửa hay không" xét theo nội dung khung soạn lúc mở và lúc Xong: gõ rồi Ctrl + Z về như cũ cũng là không sửa.
- Sửa mở đúng đoạn đang đọc, Xong thì đọc tiếp ở đoạn đang xem.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`. 10 file mẫu của ticket 04 nằm trong `src/edit/mau/`.
- `scripts/thu-viet.mjs` trên Edge ẩn, CSP thật: gõ, thanh công cụ, bảng, dán từ Word, dán và thả ảnh, Ctrl + Z, chỗ đang đọc.
- `scripts/thu-app-that.mjs` trên app thật: chèn ảnh, tắt ngang khi đang viết rồi viết tiếp, đóng app khi đang sửa.

Giới hạn đã biết:

- Sửa một chỗ thì cả file .md được viết lại theo một kiểu: `*` thành `-`, bảng được căn cột, link tham chiếu thành link thường. Nghĩa không đổi, bản cũ còn 30 ngày.
- File .txt dùng bảng mã cũ thì sau khi sửa lưu bằng UTF-8.
- Dán từ Word mới thử bằng HTML mẫu tự viết theo kiểu của Word, kéo thả ảnh mới thử bằng event giả. Chưa thử bằng Word và File Explorer thật.

**Cần người dùng chốt:**

- Bấm sang chỗ khác khi đang viết thì coi như bấm Xong, giống lúc đóng app. Đề xuất: giữ.
- Bỏ thay đổi ở Bài viết mới thì bài mất hẳn, không vào Thùng rác. App có hỏi lại. Đề xuất: giữ.
- Xong lỗi khi đang đóng app mà bản nháp đã ghi được thì app vẫn đóng, lần mở sau nhắc viết tiếp. Đề xuất: giữ.
- Ảnh có trong file .zip mà bài không dùng nữa thì bỏ khỏi bản mới. File khác trong .zip giữ nguyên. Đề xuất: giữ.
