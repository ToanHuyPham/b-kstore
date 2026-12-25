# Phân quyền

Đây là bản gốc. Spec và code làm theo file này.

App chỉ có một người dùng nên không có role và không có đăng nhập. Điều cần giới hạn là app được tự làm gì, và nội dung bên trong file lạ được làm gì.

| Bên | Là ai | Vì sao tách ra |
| --- | --- | --- |
| Chủ thư viện | Người đang ngồi trước máy | Làm được mọi việc. Ai mở được tài khoản Windows này thì dùng được app |
| App tự làm | Việc chạy khi mở app hoặc chạy nền | Không ai bấm nút, nên chỉ được làm đúng vài việc đã liệt kê |
| Nội dung file | Chữ, ảnh, link, script bên trong Tài liệu | File có thể lấy từ mạng, coi như không tin được |

| Tác vụ | Chủ thư viện | App tự làm | Nội dung file |
| --- | :-: | :-: | :-: |
| Tạo, mở Thư viện | ✓ | – | – |
| Tạo, sửa, xếp thứ tự Sách, Mục, Nhãn | ✓ | – | – |
| Thêm file, Thay file | ✓ | – | – |
| Đọc Tài liệu, tìm kiếm | ✓ | – | – |
| Ghi Chỗ đang đọc, đổi sang Đang đọc hoặc Đã đọc | ✓ | ✓ | – |
| Đổi Trạng thái đọc bằng tay, tạo và sửa Bookmark | ✓ | – | – |
| Đánh dấu Bookmark "không còn đúng vị trí" sau khi Thay file | – | ✓ | – |
| Xóa vào Thùng rác, Khôi phục | ✓ | – | – |
| Xóa hẳn trước hạn | ✓ | – | – |
| Xóa hẳn khi đã quá 30 ngày | – | ✓ | – |
| Lưu file gốc ra ngoài, Xuất sách | ✓ | – | – |
| Chọn thư mục backup, Khôi phục từ backup | ✓ | – | – |
| Chạy backup | ✓ | ✓ | – |
| Xóa bản backup cũ hơn 7 bản gần nhất | – | ✓ | – |
| Mở link bằng trình duyệt của Windows | ✓ | – | – |
| Chạy script | – | – | – |
| Tải ảnh, font, CSS từ mạng | – | – | – |
| Gọi command của app | ✓ | ✓ | – |

**Không ai làm được, kể cả Chủ thư viện:** sửa nội dung File gốc trong app; ghi đè lên một Thư viện đang có khi Khôi phục từ backup; bật script cho file HTML; lấy lại thứ đã Xóa hẳn mà không dùng backup.

**App không bảo vệ được:** người khác dùng chung tài khoản Windows của bạn; người lấy được ổ đĩa hoặc USB backup, vì dữ liệu không mã hóa.
