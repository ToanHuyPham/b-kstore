# 15. Office tạo PDF lúc thêm: PowerPoint, .doc, Đúng bố cục

Status: DONE (2026-12-26)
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

**2026-12-26, đã làm.**

- Thêm file Office thì app nhờ Office tạo bản PDF ở nền, mỗi lúc một file, tối đa 60 giây. PDF nằm trong `tmp/` cho tới khi ghi Tài liệu, rồi vào `views/{revision_id}/layout.pdf`.
- .pptx, .ppt, .doc chỉ đọc bằng bản PDF này: số Trang và chữ để tìm cũng lấy từ đó. Office không chuyển được thì không thêm file, và báo theo câu của US-10.
- .docx, .xlsx, .xls luôn thêm được. Không có Đúng bố cục thì dòng của file trong khung Thêm file nói vì sao.
- Thanh trên có nút Dễ đọc, Đúng bố cục khi Tài liệu có cả hai. App nhớ chế độ cho từng Tài liệu; Word nhớ riêng chỗ đang đọc của hai chế độ.
- Đóng app lúc đang chuyển thì Office ẩn được tắt theo.
- .doc, .ppt có password bị nhận ra trước khi gọi Office.

Đã kiểm:

- `cargo test --lib` (Office giả), clippy, `tsc`, `npm test`.
- `cargo test office -- --ignored` với Office thật: Word và PowerPoint đạt hết. 5 test Excel tạo PDF trượt vì máy này không có máy in (Print Spooler đang tắt).
- `scripts/thu-doc-pdf.mjs` trên Edge ẩn: đổi chế độ, slide, cửa sổ 900 và 480 px.
- `scripts/thu-app-that.mjs` trên app thật: .docx, .pptx, .doc qua Office thật.

Giới hạn đã biết:

- Excel ở Đúng bố cục chưa từng chạy trọn vẹn với Excel thật trên máy này, mới thử bằng Office giả. Cần thử lại khi máy có máy in.
- .doc, .ppt có password mới thử bằng file mẫu đặt sẵn dấu hiệu password, chưa có file thật do Office tạo.
- File đã thêm lúc chưa có Office hay máy in thì không có Đúng bố cục về sau. Muốn có thì thêm lại file.

Cần người dùng chốt:

- Excel không có máy in: file vẫn được thêm, kèm lời nhắc bật Print Spooler hoặc thêm Microsoft Print to PDF. Đề xuất: giữ.
- Đổi chế độ của bảng tính thì về đầu, vì thứ tự sheet không khớp số Trang. Đề xuất: giữ.
- Cửa sổ hẹp hơn 1500 px thì nút chế độ xem chỉ có hình, tên hiện khi rê chuột. Đề xuất: giữ.
