# 19. Sửa bằng Word, Excel, PowerPoint

Status: ready-for-agent
Blocked by: 15, 18
Spec: `docs/ban-nhap/index.html`. US-40

## Việc cần làm

Chép ra drafts, mở bằng Office, chờ bản vừa lưu, mỗi lần sửa chỉ một Bản cũ.

## Xong khi

- Mọi tiêu chí của US-40 có test.

## Comments

**2026-12-25, từ ticket 07.** Office đang giữ file thì vẫn đọc và chép được bằng `std::fs`, đúng bản vừa lưu, đã thử với cả sáu loại .docx, .doc, .xlsx, .xls, .pptx, .ppt.

- **Cần xem khi làm:** chép theo nội dung thì mất dấu "tải từ mạng" (Zone.Identifier) của Windows. File .doc, .xls, .ppt có thể chứa macro, và mở để sửa thì Office theo cài đặt của người dùng, không tắt macro như lúc tạo PDF. Đề xuất: bản làm việc trong `drafts/` giữ dấu này nếu file lúc thêm vào có.
- Bản làm việc có thể mở vào đúng tiến trình Word ẩn đang tạo PDF. `export_pdf` đã chừa trường hợp này, không đóng file của người dùng.

**2026-12-26, từ ticket 18.**
- Đổi bản đang dùng thì gọi `revisions::retire` rồi `import::insert_revision` rồi `revisions::keep_place`, cùng một giao dịch. `Reason` cần thêm `Office`, cột `trash_items.reason` đã nhận `office`.
- `revisions::replaceable` chặn cả lần sửa bằng Office. Câu báo hiện nói "Hãy bấm Xong hoặc Bỏ thay đổi trước"; sửa bằng Office thì US-40 cần câu "Hãy đóng file trong Word trước."
