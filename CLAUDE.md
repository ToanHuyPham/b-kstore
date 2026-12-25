# BookStore

Thư viện cá nhân: gom nhiều loại file (PDF, Word, Markdown, HTML, ảnh, text) thành từng quyển sách, mỗi sách có nhiều mục, để đọc liền mạch ngay trong app. Trước đây chủ sản phẩm chưa có cách lưu nào cố định, file nằm rải rác nhiều nơi.

**Quy mô:** 1 người dùng · số sách và dung lượng chưa chốt · chạy trên máy cá nhân hoặc LAN · có mobile

**Giai đoạn:** bước 1. Đã duyệt: chưa có. Còn lại: chạy `/ba-spec` để hỏi đáp chốt yêu cầu.

## Cách làm việc
- Trả lời bằng tiếng Việt, câu ngắn, giữ thuật ngữ kỹ thuật tiếng Anh.
- Tự dùng thật: tài liệu trong app là dữ liệu thật, nên backup và restore phải chạy được. Thủ tục khác thì giữ gọn cho một người.
- Rule nghiệp vụ do người dùng chốt. Thiếu thì hỏi, kèm một đề xuất.
- Đổi rule, quyền hay API thì sửa code, test và docs trong cùng một commit.

## Nguồn sự thật
File chưa có nghĩa là chưa tới bước tạo ra nó.
- `GLOSSARY.md` (bước 1): đọc trước khi đặt tên khái niệm, bảng, API hay chữ trên giao diện.
- `docs/phan-quyen.md` (bước 2): bản gốc về quyền, đọc trước khi thêm hoặc sửa API.
- `docs/ban-nhap/index.html` (bước 2): spec.

## Quy tắc cứng
Đang là đề xuất, chờ người dùng chốt ở bước 1.
- File gốc đã upload luôn được giữ nguyên từng byte và tải lại được. Bản để đọc trong app là bản tạo ra từ file gốc.
- Test chạy trên dữ liệu mẫu ở thư mục riêng, tách khỏi thư viện thật.

## Kiến trúc
Stack chốt ở bước 1.

Repo nằm trong OneDrive, OneDrive có thể khóa hoặc sync dở file đang ghi. Vì vậy database, file upload và backup đặt ở một thư mục ngoài OneDrive, đường dẫn lấy từ `.env`.

## Agent skills

### Issue tracker
Ticket là file markdown trong `.scratch/<feature>/issues/`. Đọc `docs/agents/issue-tracker.md` trước khi tạo, tìm hoặc đóng ticket.

### Triage labels
Dùng 5 nhãn mặc định, ghi ở dòng `Status:`. Xem `docs/agents/triage-labels.md`.

### Domain docs
Single-context: một `GLOSSARY.md` và `docs/adr/` ở gốc repo. Xem `docs/agents/domain.md`.
