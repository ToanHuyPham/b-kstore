# 03. Spec v0.4: các tính năng viết mới trong bản nháp

Status: needs-info
Spec: `docs/ban-nhap/index.html`. Bản nháp branch `prototype/giao-dien`, nhóm "Viết và vẽ" trong `prototype/man-hinh.html`

## Việc cần làm

Bản nháp có nhiều thứ spec v0.3 chưa có. Người dùng chốt tạm màn hình Viết ngày 25/12/2026, cần ghi thành story trước khi làm:

1. Nút Chèn: Đính kèm file, Link tới Tài liệu, Sơ đồ, Hình vẽ tay, Vẽ ASCII, Đường kẻ ngang.
2. Thanh công cụ thêm: gạch ngang, code trong dòng, trích dẫn.
3. Sơ đồ là một loại Tài liệu mới, tạo trong app: Sơ đồ hệ thống và Sơ đồ tư duy. Chèn vào Bài viết thì ảnh tự đổi theo khi sửa Sơ đồ.
4. Hình vẽ tay ngay trong bài.
5. Hình ra lề phải: ảnh, Sơ đồ, Hình vẽ tay chèn ở đoạn có chữ thì nằm ở lề phải, ngang với đoạn đó.
6. Bút khi đọc: vẽ, khoanh lên trang, File gốc không đổi.
7. Bìa Sách vẽ bằng ASCII.

Câu hỏi cho người dùng, kèm đề xuất:
- Sơ đồ lưu ra file gì? Đề xuất: file `.json` của app, kèm một ảnh `.svg` để app khác xem được.
- Hình vẽ tay và vị trí "lề phải" ghi vào Markdown thế nào? Đề xuất: Hình vẽ tay lưu thành `.svg` cạnh file `.md`. Hình ra lề ghi bằng thẻ `<figure class="side">`, app khác thì thấy hình nằm giữa bài.
- Bút khi đọc lưu ở đâu, dùng cho loại file nào? Đề xuất: lưu trong database theo Trang (PDF, slide) hoặc đoạn chữ, giống Bookmark.
- Màn hình Đọc có đưa hình ra lề như màn hình Viết không?
- Thêm từ nào vào `GLOSSARY.md`: Sơ đồ, Hình vẽ tay, Đính kèm?

## Xong khi

- Spec v0.4 có story và tiêu chí cho từng tính năng người dùng giữ lại.
- `GLOSSARY.md`, `docs/phan-quyen.md`, `docs/giao-dien.md` sửa theo.
- Có ticket cho từng tính năng, chèn sau ticket Viết mới.

## Comments

**2026-12-27.** Người dùng chọn làm cả ba phần: Bút khi đọc (ticket 29, US-49) và Hình vẽ tay (ticket 31, US-51) đã xong, Sơ đồ (ticket 32, US-52) cũng đã xong. Hình ra lề phải, Vẽ ASCII, Đính kèm file, Link tới Tài liệu và bìa ASCII chưa làm, chờ người dùng nói có cần không.
