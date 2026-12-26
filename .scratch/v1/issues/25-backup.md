# 25. Backup, cảnh báo và Khôi phục từ backup

Status: ready-for-agent
Blocked by: 10
Spec: `docs/ban-nhap/index.html`. US-33, US-34, US-35; mô-đun `backup`

## Việc cần làm

Backup API của SQLite, manifest.json ghi sau cùng, giữ 7 bản, khôi phục vào thư mục trống.

## Xong khi

- Mọi tiêu chí của US-33, US-34, US-35 có test.
- Tự thử: backup Thư viện mẫu, khôi phục sang thư mục khác, mở lên đủ Sách.

## Comments

**2026-12-25, từ ticket 08.**
- Bật nút Khôi phục từ backup ở `src/ui/RestoreButton.tsx` (màn hình Bắt đầu và màn hình lỗi Thư viện).
- Lời nhắc "Bạn chưa chọn thư mục backup." ở `src/ui/Home.tsx` đang luôn hiện. Đổi thành chỉ hiện khi `backup_folder` trống.
- `library_check_path` chưa trả chỗ trống trên ổ, US-35 cần.
- US-34 tính 7 ngày "từ lúc tạo Thư viện" nhưng spec chưa có chỗ ghi ngày tạo. Cần chốt.

**2026-12-26, từ ticket 15.**
- Backup phải gồm cả `views/`: `layout.pdf` do Office tạo và Bản đọc của Word không tạo lại được khi máy không còn Office.

**2026-12-26, từ ticket 17.**
- Backup phải gồm cả `drafts/`: ảnh của bài đang viết dở nằm ở đó, chữ của bản nháp thì nằm trong database.

**2026-12-26, từ ticket 19.** `drafts/` có thể có thư mục mang file `.giu-lai`: đó là file người dùng lưu thành tên khác trong Office. Quyết xem backup có chép không.
