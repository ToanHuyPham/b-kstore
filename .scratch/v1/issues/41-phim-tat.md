# 41. Phím tắt cơ bản

Status: DONE (2026-12-28)
Blocked by: 36

Story: US-55. Người dùng yêu cầu 28/12/2026: cần các phím bấm nhanh cơ bản như Ctrl + S.

## Việc

- `src/ui/keys.ts`: một chỗ nhận phím và một bảng để hiện ra. Library nghe phím chung, Reader và `useWriting` nghe phím riêng.
- Thêm Ctrl + N, O, E, F, `,`, `/`, `=`, `-`, 0, Enter, và F1. Các phím cũ giữ nguyên.
- `src/ui/ShortcutsDialog.tsx`: bảng Phím tắt.
- Chặn F5, Ctrl + R, Ctrl + P, Ctrl + S của trình duyệt. Trước đó F5 và Ctrl + R nạp lại cả app.

## Comments

**2026-12-28, tự chốt theo đề xuất:**

- Ctrl + S chỉ có việc khi đang viết, vì chỗ khác không có gì để lưu. Không có gì mới thì vẫn báo "Đã lưu".
- Ctrl + Enter là Xong. Trong khung soạn phím này trước là xuống dòng, giờ chỉ còn Shift + Enter.
- Ctrl + N, Ctrl + O trong Sách dùng Mục đầu, giống nút Thêm file ở đầu trang.
- Ctrl + F trong bài chữ và khi viết dùng thanh tìm có sẵn của WebView2. PDF, slide và bảng tính chỉ dựng phần đang xem nên thanh đó tìm sót, vì vậy mở ô Tìm của Thư viện.
- Không có phím xóa Tài liệu, để không bấm nhầm.

Kiểm bằng `scripts/thu-phim-tat.mjs`, các script giao diện còn lại, và phím thật trên app thật: F5, Ctrl + R, Ctrl + P, Ctrl + S, Ctrl + =, Ctrl + F.
