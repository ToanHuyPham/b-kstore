# 07. Thử: gọi Word, Excel, PowerPoint qua COM

Status: ready-for-agent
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
