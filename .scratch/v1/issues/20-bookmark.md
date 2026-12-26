# 20. Bookmark

Status: DONE (2026-12-26)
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

**2026-12-26, đã làm.**

- Cột phải có danh sách Bookmark và nút Đánh dấu chỗ này; Ctrl + B làm cùng việc. Đánh dấu là lưu ngay, rồi mở ô ghi chú: Enter lưu, Esc bỏ qua. Cửa sổ hẹp thì danh sách nằm trong hộp, mở bằng nút trên thanh trên.
- PDF, slide và Đúng bố cục nhớ Trang và độ cao trong Trang; âm thanh, video nhớ giây; loại khác nhớ ký tự kèm 120 ký tự từ đó trở đi.
- Đổi bản file bằng cách nào (sửa, sửa bằng Office, Thay file, dùng lại Bản cũ) thì Bookmark cũng được dò lại trong cùng giao dịch, và báo số Bookmark vừa mất chỗ. File chữ tìm nguyên đoạn đã giữ, rồi từng nửa, rồi từng phần tư, nên sửa vài chữ ngay chỗ đó vẫn tìm ra.
- Bookmark mất chỗ vẫn được dò ở những lần sau, nên dùng lại Bản cũ thì nó đúng trở lại.
- Xóa có Hoàn tác trong câu báo, chỉ nhớ lần xóa gần nhất.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-bookmark.mjs` (mới) và các script trên Edge ẩn: rộng 1280, 900, 480 px.
- `scripts/thu-app-that.mjs` trên app thật: đánh dấu, Thay file khác loại, dùng lại Bản cũ.

Giới hạn đã biết:

- Rust không biết MP3, MP4 dài bao lâu, và bản Đúng bố cục của .docx có mấy Trang. Bản mới ngắn hơn thì lúc Thay file chưa báo, tới khi bấm vào Bookmark mới báo và mở đầu Tài liệu.
- Đang gõ ghi chú mà bản mới từ Office về đúng lúc đó thì mất chữ đang gõ. Bookmark vẫn còn.

**Cần người dùng chốt:**

- Word có hai chế độ xem: Bookmark ở Dễ đọc đứng trước, Bookmark ở Đúng bố cục đứng sau, vì không so được đoạn chữ với số Trang. Đề xuất: giữ.
- Đánh dấu lại đúng chỗ đã có Bookmark thì mở ghi chú của Bookmark đó, không thêm cái thứ hai. Đề xuất: giữ.
- Bookmark không còn đúng vị trí nằm cuối danh sách. Đề xuất: giữ.
- Cửa sổ nhỏ dưới 600 px, Word ở Đúng bố cục bỏ nút Vừa khung, để còn chỗ cho đường về Sách. Đề xuất: giữ.

**2026-12-26, sửa sau khi xong.** Bấm Bookmark lúc PDF chưa mở xong thì app báo nhầm "không còn đúng vị trí". Đã sửa: PDF mở ra ở đúng chỗ đó.

Test Vitest "mở app sau khi tắt giữa chừng" của màn hình Viết trượt một lần ngay sau khi merge. Chạy lại hơn 25 lượt, kể cả 6 lượt song song, không gặp lại nên chưa rõ lý do. Gặp lại thì chép nguyên câu lỗi vào đây.
