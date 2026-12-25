# 07. Thử: gọi Word, Excel, PowerPoint qua COM

Status: needs-info
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: Office chạy nền"; ADR 0002; US-46, US-40

## Việc cần làm

Từ Rust, trong `platform/`, gọi Office qua COM để tạo PDF từ một bản chép, tắt macro, không cập nhật link ngoài, tối đa 60 giây, chỉ tắt đúng tiến trình mình mở.

## Xong khi

- Tạo được PDF từ `.docx`, `.doc`, `.xlsx`, `.pptx`, `.ppt`, kể cả khi người dùng đang mở sẵn file khác trong cùng app Office.
- Hết 60 giây thì dừng đúng tiến trình đã mở, file người dùng đang mở không bị đóng.
- Đọc được bản vừa lưu khi Office còn giữ file.
- Có trait trong `platform/` để sau này thay bằng cách khác trên macOS, Linux.

## Comments

**2026-12-25, đã thử với Office 16 (64-bit) trên máy này. Word và PowerPoint đạt hết. Excel chưa tạo được PDF vì máy đang tắt Print Spooler, chờ người dùng.**

| Tiêu chí | Word | PowerPoint | Excel |
| --- | --- | --- | --- |
| Tạo PDF | .docx, .doc đạt | .pptx, .ppt đạt | .xlsx, .xls: **chưa kiểm được**, cần máy in |
| Người dùng đang mở file khác | đạt | đạt | **chưa kiểm được** phần tạo PDF |
| Hết giờ thì chỉ tắt tiến trình do app mở, file người dùng còn mở | đạt | đạt | đạt |
| Đọc bản vừa lưu khi Office còn giữ file | đạt | đạt | đạt |
| Macro không chạy | đạt | chưa thử bằng macro thật, chỉ đặt cùng chốt tắt macro | thử tay qua COM thì đạt, test chờ máy in |
| Link ngoài không cập nhật | đạt | đạt, kể cả khi file nguồn đang mở | thử tay qua COM thì đạt |

**Cần người dùng làm:** dịch vụ Print Spooler đang ở chế độ Disabled. Excel hỏi máy in để dàn trang, không có máy in nào thì báo "No printers are installed", kể cả `SaveAs` và xuất từng sheet. Bật lại rồi chạy `cargo test excel -- --ignored` trong `src-tauri`. Bốn test đang đỏ chỉ vì lý do này. Nếu muốn để tắt thì Excel không có chế độ Đúng bố cục trên máy này, như US-46 đã cho phép.

**Đã có:** trait `OfficePdf` trong `src-tauri/src/platform/mod.rs`, bản cài cho Windows ở `platform/windows/office.rs`, `com.rs`, `process.rs`. Test với Office thật ở `platform/windows/office/tests.rs`, file mẫu ở `src-tauri/tests/mau-office/`. Chưa có chỗ nào trong app gọi tới, ticket 15 sẽ dùng.

**Điều học được, đều đã xử lý trong code:**
- Mở qua COM thì Office mặc định cho macro chạy (`AutomationSecurity` = Low) và Word mặc định cập nhật link. Word lưu cài đặt link lúc thoát, nên phải trả về giá trị cũ trước khi thoát.
- PowerPoint chỉ có một tiến trình, dùng chung với người dùng. Gọi `Quit` là đóng luôn file của họ, nên app không gọi; PowerPoint tự thoát khi không còn ai nối vào.
- Người dùng bấm đúp file đúng lúc Word ẩn đang chạy thì Word mở file đó vào chính tiến trình của app. Lúc Word bận, cửa sổ của file đó đã có tên nhưng chưa hiện, nên phải xem cả tiêu đề cửa sổ ẩn trước khi tắt.
- Hết giờ mà không được tắt Office thì luồng nền chờ Office rảnh, tối đa 10 phút, để đóng bản chép và trả lại cài đặt.
- Bản chép còn trên đĩa khi Word bị tắt ngang thì lần mở Word sau sẽ tự hiện bản chép đó ra. App xóa bản chép ngay sau khi tắt Word.
- File có password làm Office treo ở hộp thoại ẩn. App đưa sẵn một password sai nên Office báo lỗi ngay.

**Còn hở, chấp nhận được:** Word treo thật, và người dùng bấm đúp một file Word trong đúng lúc đó, thì Word ẩn không bị tắt để giữ file cho họ. Hai chương trình cùng gọi Word qua COM trong cùng một khoảnh khắc thì app không biết cái nào của mình, sẽ để sót tiến trình thay vì tắt nhầm.
