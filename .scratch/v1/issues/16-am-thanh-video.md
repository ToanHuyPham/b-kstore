# 16. Nghe MP3, xem MP4

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-45

## Việc cần làm

Trình phát của WebView2, nhớ giây, tốc độ phát.

## Xong khi

- Mọi tiêu chí của US-45 có test.

## Comments

**2026-12-26, đã làm.**

- Dùng trình phát của WebView2: phát, dừng, tua, âm lượng, toàn màn hình. App thêm hàng nút tốc độ 0,75; 1; 1,25; 1,5; 2. Phím cách phát hoặc dừng, kể cả khi vừa bấm nút tốc độ.
- Mở lại thì đứng ở giây đang dở, không tự phát. Đang nghe thì khoảng 5 giây ghi một lần. Sang Tài liệu khác, về Mục lục hay đóng app thì dừng.
- Lúc thêm file, WebView2 thử mở trước. Không phát được thì báo "App không phát được file này. Hãy đổi sang MP4 (H.264) hoặc MP3." và không thêm.
- File đọc từng đoạn, không nạp cả file vào bộ nhớ. Giới hạn 2 GB riêng cho .mp3, .mp4.
- Nút Đọc tiếp ghi "Đang ở 12:05". Sửa luôn một lỗi của ticket 15: bảng tính ở Đúng bố cục không còn ghi nhầm số Trang thành số sheet.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-am-thanh.mjs` trên Edge ẩn: MP3 25 phút, MP4 H.264, kiểu nén lạ, file đứt.
- `scripts/thu-app-that.mjs` trên app thật: MP3 60 MB tua tới phút 60, MP4 hiện hình.

Giới hạn đã biết:

- Mẫu là MP3 im lặng và MP4 ngắn tự tạo. Chưa thử với file ghi âm, video thật của người dùng, và chưa thử file gần 2 GB.
- MP4 có tiếng AC-3, E-AC-3 vẫn được nhận, nhưng có máy phát không ra tiếng.

Cần người dùng chốt:

- Tốc độ phát được nhớ chung cho mọi bài, qua cả lần mở app sau. Đề xuất: giữ.
- .mp4 chỉ có tiếng thì xếp là Âm thanh. Đề xuất: giữ.
- Đã đọc tính khi nghe tới hết bài và ở đó đủ 3 giây, giống các loại khác. Đề xuất: giữ.
