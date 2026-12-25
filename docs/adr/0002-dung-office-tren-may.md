# Dùng Office trên máy để đọc và sửa file Office

App nhờ Word, Excel, PowerPoint đã cài trên máy tạo bản PDF để đọc đúng bố cục, và mở chính các app đó khi người dùng muốn sửa. Người dùng muốn mọi định dạng đọc được trong app, còn tự hiển thị PowerPoint hay `.doc` cho đúng thì quá tốn công.

## Phương án đã bỏ

- **Kèm LibreOffice trong bộ cài:** không phụ thuộc Office, nhưng bộ cài nặng thêm vài trăm MB và bố cục hay lệch so với Office.
- **Soạn thảo Word ngay trong app:** lưu lại dễ mất định dạng của file.

## Hệ quả

Máy không có Office thì không thêm được PowerPoint và `.doc`. Thứ đã thêm vẫn đọc được, vì bản PDF nằm sẵn trong Thư viện.

Excel cần Windows có ít nhất một máy in, kể cả Microsoft Print to PDF, nên dịch vụ Print Spooler phải đang chạy. Không có thì `.xlsx`, `.xls` chỉ thiếu chế độ Đúng bố cục.

Tiến trình Office không phải lúc nào cũng là của riêng app. PowerPoint chỉ có một tiến trình, dùng chung với người dùng. Word thì mở file người dùng bấm đúp vào tiến trình ẩn đang chạy. Vì vậy trước khi thoát hay tắt Office, app phải xem người dùng có đang dùng nhờ không.
