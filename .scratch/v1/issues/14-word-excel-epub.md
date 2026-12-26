# 14. Đọc Word Dễ đọc, Excel, CSV, EPUB

Status: DONE (2026-12-26)
Blocked by: 05, 11
Spec: `docs/ban-nhap/index.html`. US-16 (.docx), US-42, US-44

## Việc cần làm

mammoth.js trong Web Worker, calamine cho bảng tính, comrak và ammonia cho EPUB.

## Xong khi

- Mọi tiêu chí của US-16 cho .docx, US-42, US-44 có test.

## Comments

**2026-12-26, đã làm.**

- Word: mammoth.js chạy trong Web Worker lúc thêm file, bỏ worker ngay khi xong. HTML gửi về Rust, lọc rồi lưu vào `views/`. Ảnh không chép ra: HTML chỉ ghi mã CRC-32 và cỡ, Rust dò ra ảnh trong .docx.
- Bảng tính: calamine đọc .xlsx, .xls; `services/numfmt.rs` đổi ô ra chữ theo định dạng của nó. Lưu dạng nén, mỗi khúc 200 dòng, nên mở sheet 50.000 dòng chỉ nạp phần đang xem.
- Màn hình bảng tính chỉ vẽ ô đang thấy. Bấm ô thì hiện đủ chữ của ô. Nhớ sheet và dòng đang xem.
- EPUB: cả cuốn là một bài, danh sách chương ở cột phải, link giữa chương nhảy được. Không lưu thêm gì ra đĩa. EPUB có khóa bản quyền bị từ chối lúc thêm.
- .xlsx, .xls, .docx có password, .docm đổi đuôi, zip đổi đuôi đều bị từ chối lúc thêm.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- Định dạng ô: 45 kiểu trong `src-tauri/mau/mau.xlsx` và `.xls`, so từng chữ với chữ Excel thật hiện ra.
- `scripts/thu-bang-tinh-epub.mjs` trên Edge ẩn: sheet 50.000 dòng, 62 cột; worker Word của bản build dưới CSP thật; EPUB.
- `scripts/thu-app-that.mjs` trên app thật: thêm và đọc mẫu Word, Excel, EPUB.

Giới hạn đã biết:

- Ticket 05 chưa có file Word thật của người dùng, nên Word mới thử với file mẫu do Word tạo. Cần thử lại khi có file thật.
- Chế độ Đúng bố cục của Word và Excel thuộc ticket 15.
- Bảng tính không có màu, ô gộp, phân số; biểu đồ xem ở Đúng bố cục.
- Word ở Dễ đọc mất công thức toán. Ảnh EMF, WMF chỉ hiện tên.
- Tên tháng, tên thứ trong ngày hiện bằng tiếng Anh.

Cần người dùng chốt:

- Sheet ẩn trong Excel không hiện và không tìm được. Đề xuất: giữ.
- Dấu ngăn số và kiểu ngày ngắn theo cài đặt Region của Windows lúc thêm file; đổi Region sau đó thì file cũ không đổi theo. Đề xuất: giữ.
- Bảng tính nhiều sheet: xem tới cuối sheet cuối cùng mới tính là Đã đọc. Đề xuất: giữ.
