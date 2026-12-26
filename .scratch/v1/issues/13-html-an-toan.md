# 13. HTML an toàn, .zip có ảnh

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-12, US-17, US-23

## Việc cần làm

ammonia bỏ script ở phía Rust, iframe sandbox, CSP. Nhận .zip có một .md hoặc .html kèm ảnh.

## Xong khi

- Test của US-17: script, onclick, `javascript:`, khung nhúng đều không chạy, không gọi được command.
- Mọi tiêu chí của US-12 có test.

## Comments

**2026-12-26, đã làm.**

- `services/html.rs`: ammonia giữ chữ, bảng, màu, CSS, SVG và công thức; bỏ script, `on…=`, form, khung nhúng, video. Lưu `had_script` để hiện dòng báo của US-17.
- `services/bundle.rs`: đọc .zip mà không giải nén ra đĩa. Kiểm số file, tổng cỡ (đếm cỡ thật, không tin số ghi trong .zip), mã CRC, password.
- Địa chỉ ảnh do Rust quyết định: ảnh trong .zip, ảnh thiếu, ảnh trên mạng. Áp dụng cho cả .md và .html.
- CSS của file vào khung bằng `adoptedStyleSheets`, nên CSP không phải thêm `unsafe-inline`. CSP của khung chỉ cho ảnh của đúng Tài liệu đang mở.
- Khung đọc tắt dò DNS trước (`x-dns-prefetch-control`), để link trong bài không làm máy hỏi địa chỉ khi chưa bấm. Áp dụng cho cả .md của ticket 11.

Đã kiểm:

- `cargo test` (163 test), clippy, `npm test` (103 test), `tsc`.
- `scripts/thu-html.mjs` trên Edge ẩn: Bản đọc cố ý để lọt script, địa chỉ mạng trong CSS, ảnh của Tài liệu khác; đều bị chặn.
- `scripts/thu-app-that.mjs` trên app thật: HTML lạ không chạy được script, không gọi được command; .zip có ảnh hiện đúng.

Giới hạn đã biết:

- Trang chỉ hiện chữ sau khi script chạy thì sẽ trống hoặc thiếu, vì script bị tắt. Dòng báo trên cùng nói điều này.
- Thanh dính (`position: sticky`, `fixed`) không đứng yên khi cuộn, vì khung cao bằng cả bài.
- `@import` và font riêng trong .zip không được nạp; chữ dùng font có trên máy.

Cần người dùng chốt:

- .zip có thêm file loại khác (.js, .pdf, …) thì vẫn nhận, bỏ qua các file đó và không báo. Đề xuất: giữ. Lấy ra thì vẫn là .zip nguyên gốc nên không mất gì.
- .md có script bên trong cũng hiện dòng báo như HTML. Đề xuất: giữ.

**2026-12-26, sửa sau khi đóng ticket.** Lần đầu HTML không theo cỡ chữ, trái với US-22. Đã sửa: cả trang phóng theo tỉ lệ cỡ chữ chia 18, có phép kiểm trong `scripts/thu-html.mjs`.
