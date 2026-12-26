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

**2026-12-26, từ ticket 18.**
- Dò lại Bookmark thêm vào cạnh `keep_place` trong `services/revisions.rs`, dùng cho cả Thay file và dùng lại Bản cũ. `relocate` ở đó dò đoạn chữ. Giao diện đã hiện `lost_bookmarks` khi khác 0.
- Thanh trên ở cửa sổ hẹp đã hết chỗ khi xem Word ở Đúng bố cục. Thêm nút Bookmark thì phải gom bớt nút, `thu-doc-pdf.mjs` kiểm ở 900 và 480 px.

**2026-12-26, từ ticket 19.** Lấy bản vừa lưu trong Office cũng đổi bản đang dùng, qua `replace_revision` trong `services/import.rs`. Dò lại Bookmark ở đó. Mỗi lần lưu là một lần dò, nên phải dò từ chữ của bản ngay trước.
