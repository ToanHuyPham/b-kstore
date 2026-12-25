# 12. Đọc PDF

Status: ready-for-agent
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
