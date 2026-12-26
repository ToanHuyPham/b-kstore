# 05. Thử: mammoth.js với file Word thật

Status: DONE (2026-12-27)
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: Word thật của bạn"; US-16

## Việc cần làm

Đổi 5 đến 10 file `.docx` người dùng đang dùng sang HTML bằng mammoth.js, xem có dễ đọc không.

## Xong khi

- Người dùng đưa đường dẫn tới 5 đến 10 file `.docx`.
- Có ảnh chụp bản đổi ra cạnh bản Word, ghi rõ mất gì.
- Chốt: chế độ Dễ đọc dùng mammoth.js được, hay phải mặc định Đúng bố cục.

## Comments

**2026-12-27, đã thử trên app thật, đóng ticket.** 6 file `.docx` của người dùng, từ 1 tới 22 trang, chạy trên bản chép trong Thư viện tạm. Tên file, nội dung và ảnh chụp không đưa vào repo vì repo đang public.

- Cả 6 file thêm được, có cả Dễ đọc và Đúng bố cục. Mỗi file mất 2 tới 8 giây, phần lớn là chờ Word tạo PDF.
- Dễ đọc giữ đủ tiêu đề, danh sách, 39 bảng, 20 ảnh, link. Không thiếu ảnh nào.
- Mất so với bản Word: font chữ code trong bài, màu nền hàng đầu bảng, độ rộng cột, chỗ ngắt trang. Cần đúng mấy thứ này thì xem Đúng bố cục.
- Đã sửa trong `reader.css`: bảng lồng trong bảng đẩy bảng ngoài tràn ngang; ô bảng dư khoảng trống dưới chữ. `scripts/thu-man-hinh-doc.mjs` có bài thử.

**Chốt theo đề xuất:** Word mở mặc định ở Dễ đọc bằng mammoth.js, Đúng bố cục vẫn là chế độ thứ hai.
