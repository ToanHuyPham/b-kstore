# 28. Tô chữ và ghi chú khi đọc

Status: DONE (2026-12-27)
Blocked by: 20

Story: US-48. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Bảng `highlights`, command `highlight_add`, `highlight_update`, `highlight_delete`, `highlight_restore`, `book_highlights`.
- Bôi đen chữ thì tô bốn màu, kèm ghi chú, trong Khung đọc và trên lớp chữ của PDF.
- Danh sách ở cột phải, và danh sách của cả Sách để ôn lại.

## Comments

**2026-12-27, tự chốt theo đề xuất:**

- Lưu chữ được tô và chỗ gần đúng, không lưu tọa độ, nên đổi cỡ chữ, phóng to hay chèn chữ phía trước không làm lệch.
- Đổi bản file thì tìm lại nguyên đoạn. Sửa một chữ ở giữa đoạn đã tô là đoạn đó mất chỗ, ghi chú vẫn giữ.
- Bỏ tô không qua Thùng rác, có Hoàn tác, giống Bookmark.
- Câu báo sau khi Thay file chỉ đếm Bookmark lệch, chưa đếm Đoạn tô.
- Ghi chú 2000 ký tự, dài hơn Bookmark (200), vì đây là chỗ ghi ý khi học.

**2026-12-27, đã làm.** Đã kiểm: Vitest, `cargo test --lib`, clippy, typecheck, và `scripts/thu-doan-to.mjs` trên Edge ẩn (bôi đen bằng chuột trong .md, .html, PDF; ghi chú, đổi màu, bỏ tô, danh sách của Sách, cửa sổ 480 px).
