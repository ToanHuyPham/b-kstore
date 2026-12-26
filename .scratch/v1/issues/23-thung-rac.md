# 23. Thùng rác: xóa, khôi phục, xóa hẳn

Status: ready-for-agent
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-28, US-29, US-30; mô-đun `trash`

## Việc cần làm

Mỗi lượt xóa một dòng trash_items. File gốc chỉ xóa khỏi đĩa khi không còn ai dùng.

## Xong khi

- Mọi tiêu chí của US-28, US-29, US-30 có test.

## Comments

**2026-12-26, từ ticket 18.**
- `trash_restore` đã có nhưng chỉ nhận dòng Bản cũ. Thêm Sách, Mục, Tài liệu vào `Library::restore_trash`.
- Tự xóa hẳn khi hết 30 ngày phải gồm cả Bản cũ và thư mục `views/{revision_id}`. Xóa hẳn Tài liệu thì xóa luôn các dòng `trash_items` của Bản cũ của nó.

**2026-12-26, từ ticket 19.** Đang sửa bằng Office thì chưa xóa được. Xóa Mục đã chặn bằng `office_edit::editing_in_section`; xóa Tài liệu và xóa Sách phải chặn cùng cách.

**2026-12-26, từ ticket 20.** Bookmark đi theo Tài liệu (`ON DELETE CASCADE`), nên khôi phục Sách, Mục, Tài liệu không phải làm gì thêm. Tài liệu trong Thùng rác thì chưa sửa Bookmark được.
