# BookStore

Thư viện cá nhân gom nhiều loại file thành từng quyển **Sách** để đọc liền mạch ngay trong app.

## Ngôn ngữ

**Sách**:
Một tập hợp **Tài liệu** về cùng một chủ đề, chia thành nhiều **Mục** và có thứ tự đọc.
_Tránh dùng_: folder, bộ sưu tập, book

**Mục**:
Một nhóm **Tài liệu** có tên trong một quyển **Sách**. Chứa được nhiều loại file khác nhau, không chứa mục con.
_Tránh dùng_: phần, chương, section

**Tài liệu**:
Một file đã được đưa vào **Sách** để đọc. File PDF 200 trang vẫn là một **Tài liệu**.
_Tránh dùng_: trang, bài, file (khi nói về thứ người dùng đọc)

**Trang**:
Một trang bên trong **Tài liệu** PDF. Các loại khác không có **Trang**.
_Tránh dùng_: dùng "trang" để chỉ **Tài liệu**

**File gốc**:
File đúng như lúc người dùng tải lên. App luôn giữ nguyên và cho tải lại.
_Tránh dùng_: bản gốc, nguồn

**Mục lục**:
Danh sách mọi **Mục** và **Tài liệu** của một quyển **Sách**, theo thứ tự đọc.
_Tránh dùng_: menu, danh sách file

**Chỗ đang đọc**:
Vị trí đọc gần nhất trong một **Tài liệu**, app tự ghi nhớ.
_Tránh dùng_: bookmark, tiến độ

**Thư viện**:
Toàn bộ **Sách** của người dùng, nằm trong một thư mục do người dùng chọn.
_Tránh dùng_: kho, database, tủ sách

**Thay file**:
Đưa bản mới vào chỗ **File gốc** của một **Tài liệu**. Bản cũ vào **Thùng rác**.
_Tránh dùng_: cập nhật, upload lại, sửa file

**Thùng rác**:
Nơi giữ những thứ đã xóa hoặc đã bị thay trong 30 ngày, khôi phục được trong thời gian đó.
_Tránh dùng_: lưu trữ, archive

**Khôi phục**:
Đưa một thứ từ **Thùng rác** về chỗ cũ. Dựng lại cả **Thư viện** từ bản backup thì gọi đủ là **Khôi phục từ backup**.
_Tránh dùng_: hoàn tác, undo, restore

**Xóa hẳn**:
Xóa khỏi **Thùng rác**, không lấy lại được trong app.
_Tránh dùng_: dọn, purge

**Bản đọc**:
Bản app tạo ra từ **File gốc** để hiển thị Word, .md, HTML và .txt. PDF và ảnh hiển thị thẳng từ **File gốc**.
_Tránh dùng_: bản xem trước, bản chuyển đổi

**Nhãn**:
Từ ngắn gắn vào **Sách** để lọc, ví dụ "Công việc", "Học".
_Tránh dùng_: tag, danh mục, thể loại

**Bookmark**:
Một vị trí trong **Tài liệu** do người dùng đánh dấu, kèm một dòng ghi chú nếu muốn.
_Tránh dùng_: đánh dấu trang, ghi chú, highlight

**Trạng thái đọc**:
**Chưa đọc**, **Đang đọc** hoặc **Đã đọc** của một **Tài liệu**.
_Tránh dùng_: tiến độ, hoàn thành

**Đọc tiếp**:
Mở **Tài liệu** đọc gần nhất, đúng **Chỗ đang đọc**.

**Xuất sách**:
Chép mọi **File gốc** của một quyển **Sách** ra một folder, chia theo **Mục** và đánh số theo thứ tự đọc.
_Tránh dùng_: tải sách, export

**Backup**:
Bản sao **Thư viện** ở một thư mục khác, dùng khi máy hỏng.
_Tránh dùng_: sao lưu, đồng bộ

## Vai trò

**Chủ thư viện**:
Người duy nhất dùng app, làm được mọi việc. Không có đăng nhập.
_Tránh dùng_: user, admin, tài khoản
