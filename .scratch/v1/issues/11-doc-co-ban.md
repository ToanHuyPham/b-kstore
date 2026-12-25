# 11. Đọc: ba cột, Mục lục, Tiếp và Trước, Chỗ đang đọc

Status: DONE (2026-12-26)
Blocked by: 10
Spec: `docs/ban-nhap/index.html`. US-14, US-16 (.md, .txt), US-18, US-19, US-20, US-22, US-23; mô-đun `reader`

## Việc cần làm

Màn hình Đọc ba cột, cuộn dọc. Khung đọc là iframe sandbox. Đọc .md, .txt, ảnh. Ghi Chỗ đang đọc theo nội dung, Trạng thái đọc, Đọc tiếp, sáng tối và cỡ chữ, link ra mạng.

## Xong khi

- Mọi tiêu chí của các story trên có test.
- Đổi cỡ chữ rồi mở lại vẫn về đúng đoạn.

## Comments

**2026-12-26, đã làm.**

- Rust: `services::reader` (`document_open`, `reading_save`, `reading_set_status`, `link_open`), `services::view` tạo Bản đọc của .md (comrak, lọc bằng ammonia) và .txt. Bản đọc tạo ngay lúc xin, không lưu ra đĩa. Mỗi khối mang `data-sourcepos` là khoảng ký tự trong file, cùng cách đếm với `doc_texts.char_start`.
- Chỗ đang đọc của chữ là ký tự ở đầu màn hình, không phải pixel. Đổi cỡ chữ, đổi bề rộng cửa sổ hay mở lại đều về đúng đoạn, đúng chỗ trong đoạn.
- Khung đọc là iframe `srcdoc`, `sandbox="allow-same-origin"`, không có `allow-scripts`. App ở ngoài nghe bấm link, phím và đo từng đoạn.
- Giao diện: ba cột, Trước và Tiếp, Đọc tiếp, Trạng thái đọc, mục lục trong bài, xem ảnh, hộp Cài đặt (sáng tối, cỡ chữ). Đóng cửa sổ thì ghi Chỗ đang đọc trước, chờ tối đa 1 giây.
- .md, .txt nhận thêm UTF-16 có BOM và Windows-1258 theo US-16. Ticket 10 từng từ chối, đã đính chính ở đó.

Đã kiểm: `cargo test` (147 test), `cargo clippy --all-targets`, `npm test` (91 test), `tsc`, và `scripts/thu-man-hinh-doc.mjs` chạy Edge ẩn với `dist` thật và CSP thật, Rust giả. Script này kiểm: script, onclick, onerror, form, khung nhúng trong Tài liệu không chạy và không gọi mạng; lăn chuột, Page Down, link; đổi cỡ 18 thành 24 rồi nạp lại vẫn đúng đoạn; ảnh vừa khung, cỡ thật, kéo.

Chưa kiểm:

- Trên app thật, vì Riot Client đang chạy nên không mở cửa sổ. Còn cả ba điểm của ticket 10 (kéo thả, hộp chọn file, hỏi lại lúc đóng), cùng `link_open` mở trình duyệt thật và thanh tiêu đề đổi sáng tối.
- Ảnh chụp điện thoại hiện đúng chiều và GIF chạy: dựa vào WebView2, chưa có test riêng.

Để lại cho ticket sau:

- Ticket 12 (PDF): đang hiện "Bản này chưa đọc được PDF.", và không tự thành Đã đọc.
- Ticket 13 (HTML): khung `srcdoc` kế thừa CSP của app, nên `style` viết trong thẻ bị chặn. HTML cần giữ màu thì phải tính cách khác.
- Ticket 20: Bookmark ở cột phải.

Cần người dùng chốt:

- Đổi Trạng thái đọc bằng tay thì lần mở đó app thôi tự đổi. Đề xuất: giữ.
- Ghi Chỗ đang đọc không đổi thứ tự Đọc tiếp; chỉ mở Tài liệu mới đổi. Đề xuất: giữ.
- Ctrl + → ở Tài liệu cuối thì về Mục lục, như nút Hết Sách. Đề xuất: giữ.
- Bấm chuột phải vào link trong Tài liệu không hiện menu, để không mở link vòng qua app. Đề xuất: giữ.
