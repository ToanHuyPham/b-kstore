# 18. Bản cũ và Thay file

Status: DONE (2026-12-26)
Blocked by: 17
Spec: `docs/ban-nhap/index.html`. US-27, US-41

## Việc cần làm

Một giao dịch: bản cũ vào Thùng rác, bản mới lên thay, dò lại Bookmark.

## Xong khi

- Mọi tiêu chí của US-27, US-41 có test.
- Lỗi ở bước nào thì bản cũ vẫn đang dùng.

## Comments

**2026-12-26, đã làm.**

- Cột phải màn hình Đọc có Bản cũ và Thay file. Cửa sổ hẹp thì Bản cũ lên thanh trên, Thay file nằm trong hộp Bản cũ.
- Thay file đi đúng đường của Thêm file, kể cả bản Đúng bố cục của Office, và hiện ở khung tiến độ góc dưới. Đang đọc Tài liệu đó thì bản mới mở ra ngay.
- Bản cũ vào Thùng rác, bản mới lên thay và Chỗ đang đọc được dò lại trong một giao dịch. Test làm hỏng lần lượt từng bước ghi database: bản cũ vẫn đang dùng, không để lại file thừa.
- Đọc thử Bản cũ không đổi Trạng thái đọc hay Chỗ đang đọc. Dùng lại thì bản đang dùng thành Bản cũ.
- Vị trí đọc của bản vừa bị thay mà gửi tới muộn thì Rust bỏ qua.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-ban-cu.mjs` (mới) và các script trên Edge ẩn: rộng 1280 và 480 px, nền tối.
- `scripts/thu-app-that.mjs` trên app thật: thay .txt bằng .md, đọc thử, dùng lại.

Giới hạn đã biết:

- Chưa bấm thử hộp chọn file thật của Windows, script gọi thẳng command.
- `lost_bookmarks` luôn là 0 tới khi có Bookmark (ticket 20).
- Bản cũ hết 30 ngày chưa tự bị xóa, phần đó ở ticket 23. Trước lúc đó danh sách ghi "Sắp bị xóa hẳn".

**Cần người dùng chốt:**

- Chỗ đang đọc của file chữ: theo đoạn đang đọc; đoạn đó không còn thì về đoạn gần nhất phía trước còn giữ nguyên chữ; không còn đoạn nào mới về đầu. Đề xuất: giữ.
- Đổi loại file thì về đầu Tài liệu, giống rule của Bookmark. Đề xuất: giữ.
- File mới trùng với một Tài liệu khác, hay trùng một Bản cũ, thì vẫn thay luôn, không hỏi. Đề xuất: giữ.
- Thay File gốc đã hỏng bằng đúng file đó thì vẫn báo giống hệt, phải lấy lại từ backup. Đề xuất: để ticket 25 xem lại.
