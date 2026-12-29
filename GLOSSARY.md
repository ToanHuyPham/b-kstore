# BokStorage

Thư viện cá nhân gom nhiều loại file thành từng quyển **Sách** để đọc liền mạch ngay trong app.

## Ngôn ngữ

**Sách**:
Một tập hợp **Tài liệu** về cùng một chủ đề, chia thành nhiều **Mục** và có thứ tự đọc.
_Tránh dùng_: folder, bộ sưu tập, book

**Mục**:
Một nhóm **Tài liệu** có tên trong một quyển **Sách**. Chứa được nhiều loại file khác nhau, không chứa mục con.
_Tránh dùng_: phần, chương, section

**Tài liệu**:
Một thứ đọc được trong **Sách**: file được đưa vào, hoặc **Bài viết** viết ngay trong app. File PDF 200 trang vẫn là một **Tài liệu**.
_Tránh dùng_: trang, bài, file (khi nói về thứ người dùng đọc)

**Bài viết**:
Một **Tài liệu** do người dùng viết ngay trong app, tạo bằng nút Viết mới.
_Tránh dùng_: trang mới, ghi chú, note

**Trang**:
Một trang bên trong **Tài liệu** PDF, hoặc một slide PowerPoint. Các loại khác không có **Trang**.
_Tránh dùng_: dùng "trang" để chỉ **Tài liệu**

**File gốc**:
File của bản đang dùng, giữ nguyên từng byte và lưu ra ngoài được. Sửa thì tạo **File gốc** mới, file trước đó thành **Bản cũ**.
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

**Sửa bằng Office**:
Mở một **Tài liệu** Word, Excel hoặc PowerPoint bằng đúng app Office của nó. Lưu trong Office thì bản mới tự về **Sách**.
_Tránh dùng_: mở ngoài, đồng bộ

**Bản cũ**:
Bản của một **Tài liệu** trước lần sửa hoặc **Thay file** gần nhất, nằm trong **Thùng rác** 30 ngày.
_Tránh dùng_: phiên bản, version, lịch sử

**Thùng rác**:
Nơi giữ những thứ đã xóa hoặc đã bị thay trong 30 ngày, khôi phục được trong thời gian đó.
_Tránh dùng_: lưu trữ, archive

**Khôi phục**:
Đưa một thứ từ **Thùng rác** về chỗ cũ. Dựng lại cả **Thư viện** từ bản backup thì gọi đủ là **Khôi phục từ backup**.
_Tránh dùng_: undo, restore

**Hoàn tác**:
Bỏ việc vừa làm, ngay lúc đó, bằng nút trong câu báo hay Ctrl + Z. Vừa xóa thì Hoàn tác là **Khôi phục** đúng lượt xóa đó.
_Tránh dùng_: undo, quay lại

**Xóa hẳn**:
Xóa khỏi **Thùng rác**, không lấy lại được trong app.
_Tránh dùng_: dọn, purge

**Bản đọc**:
Bản app tạo ra từ **File gốc** để hiển thị. PDF, ảnh, âm thanh và video hiển thị thẳng từ **File gốc**.
_Tránh dùng_: bản xem trước, bản chuyển đổi

**Nhãn**:
Từ ngắn gắn vào **Sách** để lọc, ví dụ "Công việc", "Học".
_Tránh dùng_: tag, danh mục, thể loại

**Bookmark**:
Một vị trí trong **Tài liệu** do người dùng đánh dấu, kèm một dòng ghi chú nếu muốn.
_Tránh dùng_: đánh dấu trang, ghi chú, highlight

**Đoạn tô**:
Một đoạn chữ trong **Tài liệu** được người dùng tô màu, kèm ghi chú nếu muốn. Khác **Bookmark** ở chỗ Đoạn tô là chữ, Bookmark là vị trí.
_Tránh dùng_: highlight, annotation, tô sáng

**Nét bút**:
Một nét người dùng vẽ tay thẳng lên **Tài liệu**, khi đọc hoặc khi viết. Trên **Trang** thì nét nằm yên một chỗ, trên chữ thì nét bám vào chữ hay ảnh ở dưới nó. Vẽ được cả ra hai bên lề. File gốc không đổi.
_Tránh dùng_: ink, stroke, hình vẽ tay

**Ảnh dán**:
Một ảnh người dùng đặt tự do lên **Tài liệu**, thường ở chỗ trống cạnh chữ, khi đọc hoặc khi viết. Kéo đi và đổi cỡ được, không đẩy chữ. Khác ảnh chèn trong **Bài viết** ở chỗ nó không phải một phần của bài. File gốc không đổi.
_Tránh dùng_: sticker, picture, ảnh nổi, ảnh minh họa

**Hình vẽ tay**:
Một hình người dùng tự vẽ, nằm trong **Bài viết** như một ảnh, mở ra vẽ tiếp được. Khác **Nét bút** ở chỗ nó là một phần của bài. Từ 28/12/2026 không tạo mới, chỉ vẽ tiếp hình đã có.
_Tránh dùng_: sketch, bản phác, sơ đồ

**Sơ đồ**:
Hình gồm các khối và dây nối, vẽ ngay trong app, sửa tiếp được. Là một **Tài liệu** riêng, tạo bằng nút Sơ đồ mới, hoặc nằm trong **Bài viết** như một ảnh.
_Tránh dùng_: diagram, biểu đồ, lược đồ

**Khối**:
Một ô trong **Sơ đồ**: thiết bị, Ô ý (để làm sơ đồ tư duy), hoặc Ghi chú. Ô ý nối dưới một Ô ý khác gọi là nhánh.
_Tránh dùng_: node, shape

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
