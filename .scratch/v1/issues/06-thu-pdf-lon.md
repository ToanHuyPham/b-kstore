# 06. Thử: PDF 300 MB đọc từng đoạn

Status: ready-for-agent
Blocked by: 02
Spec: `docs/ban-nhap/index.html`. Spec, mục "Cần thử sớm: PDF 300 MB"; US-15

## Việc cần làm

pdf.js đọc PDF qua protocol `bookdoc://original/{revision_id}`, có hỗ trợ Range, không nạp cả file vào bộ nhớ.

## Xong khi

- PDF 300 MB hiện Trang đầu trong dưới 2 giây.
- Bộ nhớ của app tăng không quá 300 MB khi cuộn hết file.
- Code protocol giữ lại được cho ticket Đọc PDF.

## Comments
