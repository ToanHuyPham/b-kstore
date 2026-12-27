# Phân quyền

Đây là bản gốc. Spec và code làm theo file này.

App chỉ có một người dùng nên không có role và không có đăng nhập. Điều cần giới hạn là app được tự làm gì, và nội dung bên trong file lạ được làm gì.

| Bên | Là ai | Vì sao tách ra |
| --- | --- | --- |
| Chủ thư viện | Người đang ngồi trước máy | Làm được mọi việc. Ai mở được tài khoản này trên máy thì dùng được app |
| App tự làm | Việc chạy khi mở app, chạy nền, hoặc đi kèm một việc bạn vừa bấm | Chỉ được làm đúng vài việc đã liệt kê |
| Nội dung file | Chữ, ảnh, link, script, macro bên trong Tài liệu | File có thể lấy từ mạng, coi như không tin được |

| Tác vụ | Chủ thư viện | App tự làm | Nội dung file |
| --- | :-: | :-: | :-: |
| Tạo, mở Thư viện | ✓ | – | – |
| Mở lại Thư viện đã dùng gần nhất lúc mở app, nâng cấp database của nó nếu cần (chép `library.db` trước khi nâng) | – | ✓ | – |
| Tạo, sửa, xếp thứ tự Sách, Mục, Nhãn | ✓ | – | – |
| Thêm file, thêm cả thư mục, Thay file | ✓ | – | – |
| Viết mới, Sơ đồ mới; sửa Bài viết, .md, .txt, Sơ đồ | ✓ | – | – |
| Tự lưu bản nháp trong lúc đang viết | – | ✓ | – |
| Mở Tài liệu bằng Word, Excel, PowerPoint để sửa | ✓ | – | – |
| Lấy bản vừa lưu trong Office về Sách | – | ✓ | – |
| Nhờ Office tạo bản PDF để đọc, lúc thêm file hoặc sau khi sửa | – | ✓ | – |
| Lấy lại Bản cũ | ✓ | – | – |
| Đọc Tài liệu, tìm kiếm | ✓ | – | – |
| Ghi Chỗ đang đọc, đổi sang Đang đọc hoặc Đã đọc | ✓ | ✓ | – |
| Đổi Trạng thái đọc bằng tay, tạo, sửa và xóa Bookmark, Đoạn tô, Nét bút | ✓ | – | – |
| Đọc chữ trong ảnh của PDF scan, chỉ khi được bấm, chạy trên máy | ✓ | – | – |
| Đánh dấu Bookmark, Đoạn tô "không còn đúng vị trí" sau khi sửa hoặc Thay file | – | ✓ | – |
| Xóa vào Thùng rác, Khôi phục | ✓ | – | – |
| Xóa hẳn trước hạn | ✓ | – | – |
| Xóa hẳn khi đã quá 30 ngày | – | ✓ | – |
| Lưu file gốc ra ngoài, Xuất sách | ✓ | – | – |
| Chọn thư mục backup, Khôi phục từ backup | ✓ | – | – |
| Chạy backup | ✓ | ✓ | – |
| Xóa bản backup cũ hơn 7 bản gần nhất | – | ✓ | – |
| Mở link bằng trình duyệt của máy | ✓ | – | – |
| Trên Linux: mở một địa chỉ ở 127.0.0.1 để trình phát đọc MP3, MP4, chỉ khi nghe, xem hay thêm chúng | – | ✓ | – |
| Chạy script trong HTML, EPUB, SVG | – | – | – |
| Chạy macro khi app nhờ Office chuyển file | – | – | – |
| Tải ảnh, font, CSS từ mạng | – | – | – |
| Gọi command của app | ✓ | ✓ | – |

**Không ai làm được, kể cả Chủ thư viện:** ghi đè lên File gốc (mỗi lần sửa đều tạo bản mới và giữ Bản cũ 30 ngày); sửa nội dung PDF, HTML, EPUB, ảnh, âm thanh, video; ghi đè lên một Thư viện đang có khi Khôi phục từ backup; bật script cho file HTML; lấy lại thứ đã Xóa hẳn mà không dùng backup.

**App không bảo vệ được:** người khác dùng chung tài khoản của bạn trên máy; người lấy được ổ đĩa hoặc USB backup, vì dữ liệu không mã hóa; việc Word, Excel, PowerPoint tự kết nối mạng, vì đó là chương trình riêng, chạy theo cài đặt của Office. LibreOffice trên Linux cũng vậy khi bạn mở file để sửa.

**Địa chỉ 127.0.0.1 trên Linux:** khung web của Linux không phát được MP3, MP4 qua đường đọc file nội bộ `bookdoc://`. App mở một cổng chỉ nghe trong máy, máy khác không tới được. Địa chỉ có một đoạn ngẫu nhiên đổi mỗi lần mở app, chỉ trả âm thanh và video của Thư viện đang mở, và từ chối request có `Host` lạ. Bản Windows không mở cổng nào.
