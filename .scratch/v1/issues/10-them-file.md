# 10. Thêm file: kiểm, chép, trùng, dừng giữa chừng

Status: ready-for-agent
Blocked by: 09
Spec: `docs/ban-nhap/index.html`. US-09, US-10, US-11, US-13; mô-đun `import`

## Việc cần làm

Đường đi tmp, đẩy xuống đĩa, originals theo SHA-256, rồi mới COMMIT. Dọn tmp lúc mở app. Nhận biết loại file theo nội dung. Ticket này làm .pdf, .md, .txt và ảnh. Loại khác thêm ở ticket đọc của loại đó.

## Xong khi

- Mọi tiêu chí của US-09, US-10, US-11, US-13 với các loại trên có test.
- Test tắt app giữa chừng: không có Tài liệu trống, file dở được dọn.

## Comments
