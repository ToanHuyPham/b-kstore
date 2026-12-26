# 20. Bookmark

Status: ready-for-agent
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-21

## Việc cần làm

Thêm, sửa, xóa có Hoàn tác, nhảy tới đúng chỗ, "Không còn đúng vị trí".

## Xong khi

- Mọi tiêu chí của US-21 có test.

## Comments

**2026-12-26, từ ticket 17.**
- `edit_finish` đang luôn trả `lost_bookmarks: 0`. Khi có Bookmark thì phải dò lại trong `services/edit.rs`, cùng giao dịch tạo bản mới (US-38), và giao diện báo số Bookmark không còn đúng vị trí.
