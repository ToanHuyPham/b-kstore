# 36. Ẩn, hiện cột trái

Status: DONE (2026-12-28)
Blocked by: 34

Story: US-14. Người dùng yêu cầu 28/12/2026: muốn phần bên hông có gì đó để ẩn hoặc hiện.

## Việc

- Nút cạnh logo, và Ctrl + \, ở mọi màn hình. Ẩn rồi thì nút nằm ở đầu thanh trên cùng.
- Cài đặt `side_hidden`, để lần mở sau vẫn như vậy.

## Comments

**2026-12-28, tự chốt theo đề xuất:**

- Phím tắt là Ctrl + \, vì Ctrl + B đã là Bookmark.
- Ẩn hẳn, không để lại dải icon. Cần Tìm lúc đang ẩn thì vẫn có Ctrl + K.
- Cửa sổ hẹp hơn 820 px vẫn luôn ẩn cột trái như trước, nút và phím tắt lúc đó không có tác dụng.

Kiểm bằng `scripts/thu-man-hinh-doc.mjs` trên Edge chạy ẩn. Chưa bấm thử trên app thật.
