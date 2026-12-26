# 12. Đọc PDF

Status: DONE (2026-12-26)
Blocked by: 06, 11
Spec: `docs/ban-nhap/index.html`. US-15

## Việc cần làm

Trang nối dọc, ô số Trang, phóng to thu nhỏ, chép chữ, lấy chữ để tìm kiếm.

## Xong khi

- Mọi tiêu chí của US-15 có test.
- PDF scan có dòng "Không tìm được bên trong".

## Comments

**2026-12-25, từ ticket 06.** Màn hình Đọc PDF phải giữ bộ nhớ tăng không quá 450 MB khi cuộn hết file 300 MB, và không tăng theo cỡ file. Cách đạt được, đã đo ở ticket 06:
- Mở PDF bằng `openPdf` trong `src/convert/pdf.ts` (đọc từng đoạn qua `bookdoc://`, đoạn 64 KB, `disableAutoFetch`).
- Bể canvas dùng lại, không đổi cỡ mỗi Trang; chỉ Trang gần chỗ đang xem có hình. Đổi cỡ canvas mỗi Trang làm gpu-process lên hơn 1 GB.
- Mở lại file khi đã đọc thêm khoảng 64 MB sau lúc mở, vì pdf.js giữ mọi đoạn đã đọc trong bộ đệm cỡ cả file. Nên mở bản mới song song rồi mới đổi, để người đọc không thấy khựng (bản đo khựng tới 0,65 giây).
- Thêm cờ WebView2 `--disable-accelerated-2d-canvas` vào `additionalBrowserArgs` của cửa sổ (giữ các cờ mặc định của Tauri). gpu-process giảm từ 300+ MB xuống khoảng 176 MB.
- Trang đo `src/ui/thu/ThuPdf.tsx` và `scripts/do-pdf-thu.ps1` dùng để đo lại; xong ticket 12 thì xóa trang đo và feature `thu-pdf`.

**2026-12-26, đã làm.**

- `src/ui/read/pdfPages.ts` vẽ các Trang nối dọc theo đúng cách đã đo ở ticket 06: chỉ Trang đang thấy và một Trang mỗi bên có hình, canvas dùng lại, đọc thêm 64 MB thì mở bản mới song song. `pageLayout.ts` tính Trang nào ở đâu; `PdfView.tsx` là ô số Trang và nút phóng.
- Chỗ đang đọc là số Trang và độ cao trong Trang, nên phóng to, đổi bề rộng cửa sổ hay mở lại vẫn đúng chỗ.
- Có lớp chữ để bôi đen, chép; link trong PDF (link mạng đi qua `link_open`, link trong bài cuộn tới chỗ); mục lục có sẵn của PDF hiện ở cột phải, hai cấp.
- `pdf_zoom` là cài đặt chung cho mọi PDF, đổi ở thanh trên cùng hay hộp Cài đặt.
- Đóng gói thêm khoảng 2 MB dữ liệu đi kèm pdf.js, để PDF scan dạng JBIG2, JPEG 2000 và PDF chữ CJK hiện đúng.
- Lấy chữ để tìm kiếm đã làm ở ticket 10 lúc thêm file. Mục lục có dòng "Không tìm được bên trong" cho PDF không có chữ.
- Đã xóa trang đo `ThuPdf.tsx`, feature `thu-pdf`, `do-pdf-thu.ps1`.

Đã kiểm:

- `cargo test` (148 test), clippy, `npm test` (100 test), `tsc`.
- `scripts/thu-doc-pdf.mjs` trên Edge ẩn: đủ mọi tiêu chí US-15, cùng link, mục lục, PDF hỏng.
- `scripts/thu-app-that.mjs` trên app thật với PDF 299 MB, 386 Trang: Trang đầu sau 0,35 giây; cuộn hết file bộ nhớ tăng cao nhất 310 MB (mức cho phép 450), không tăng dần. Script này kiểm luôn phần ticket 11 còn nợ: đóng cửa sổ thì ghi Chỗ đang đọc rồi mới tắt, Đọc tiếp về đúng đoạn, .txt Windows-1258, sáng tối, chặn link `file:`.

**2026-12-26, giảm RAM.** Mở lại file sau mỗi 32 MB, thêm cờ WebView2 mới: cuộn hết PDF 300 MB thì cả app cao nhất 256 MB, trước là 590 MB. Xem `docs/adr/0004-webview2-tiet-kiem-ram.md`.

Chưa kiểm trên app thật: kéo thả từ File Explorer, hộp chọn file, `link_open` mở trình duyệt.

Cần người dùng chốt:

- Vừa khung là vừa bề ngang của khung, không quá 150%, không phải thấy trọn cả Trang. Đề xuất: giữ, vì thấy trọn Trang thì chữ quá nhỏ.
- Trang rộng hơn khung: kéo ở chỗ trống thì di chuyển, kéo trên chữ thì bôi đen. Đề xuất: giữ.
- Mức phóng dùng chung cho mọi PDF, không nhớ riêng từng Tài liệu. Đề xuất: giữ.
