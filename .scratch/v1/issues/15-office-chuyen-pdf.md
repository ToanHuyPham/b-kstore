# 15. Office tạo PDF lúc thêm: PowerPoint, .doc, Đúng bố cục

Status: ready-for-agent
Blocked by: 07, 11
Spec: `docs/ban-nhap/index.html`. US-46, US-43, US-16 (Đúng bố cục), US-42 (Đúng bố cục)

## Việc cần làm

Hàng đợi chuyển file ở nền, mỗi lúc một file. Dùng trait trong `platform/` từ ticket thử Office.

## Xong khi

- Mọi tiêu chí của US-46 và US-43 có test.
- Máy không có Office thì báo đúng câu của US-10.

## Comments

**2026-12-25, từ ticket 07.** Dùng `Platform.office.export_pdf(source, format, pdf, timeout)`. Hàm này tự chép bản tạm cạnh `pdf`, tự xếp hàng mỗi lúc một file và chặn luồng gọi, nên gọi trong `spawn_blocking`. Đặt `pdf` trong `tmp/` rồi mới chuyển vào `views/{revision_id}/`: app tắt ngang thì bản chép tạm còn nằm cạnh `pdf`, và chỉ `tmp/` được dọn lúc mở app.

- Đổi lỗi: `NotInstalled` thành `OFFICE_REQUIRED`; `TimedOut` và `Failed` thành `OFFICE_FAILED`.
- File có password trả `Failed` ngay, không treo. Câu báo của US-10 vẫn phải tự nhận ra password trước khi gọi Office.
- **Cần người dùng chốt:** Excel không có máy in thì trả `Failed` với câu "No printers are installed…". Đề xuất: file vẫn được thêm, chỗ Đúng bố cục ghi "Excel cần một máy in trong Windows để tạo bản này. Hãy bật Print Spooler hoặc thêm Microsoft Print to PDF."
- Đóng BookStore khi đang chuyển thì Office ẩn không tự thoát (gần 6 phút sau vẫn còn chạy). Lúc đóng app phải chờ `export_pdf` trả về; giao diện đã có câu hỏi "Đang thêm file. Vẫn đóng?" ở US-13.
- Trong lúc Word đang chuyển file, file người dùng bấm đúp chỉ hiện ra khi Word chuyển xong.
