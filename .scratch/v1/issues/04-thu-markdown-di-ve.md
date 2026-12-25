# 04. Thử: Markdown đi và về qua Tiptap 3

Status: ready-for-agent
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: Markdown đi và về"; US-38

## Việc cần làm

Mở file `.md` bằng Tiptap 3 và `@tiptap/markdown` (đang beta), không sửa gì, lưu lại rồi so với bản đầu. Không được mất nội dung nào.

- Bộ file mẫu phủ: tiêu đề, danh sách lồng, danh sách số, ô đánh dấu việc, bảng, khối code có tên ngôn ngữ, code trong dòng, link, ảnh, trích dẫn, đường kẻ, thẻ HTML, front matter, chữ tiếng Việt.
- Ghi lại chỗ nào khác byte nhưng giữ nghĩa, ví dụ `*` thành `-`, và chỗ nào mất nội dung.
- Thử thêm file `.md` thật của người dùng nếu có.

## Xong khi

- Có bảng kết quả cho từng loại cú pháp: giữ nguyên, đổi cách viết, hay mất.
- Có đề xuất: dùng `@tiptap/markdown`, hay viết bộ chuyển riêng, hay chặn chỗ nào lại.
- Code thử nằm ngoài repo hoặc bị xóa sau khi xong, chỉ giữ kết quả trong ticket.

## Comments
