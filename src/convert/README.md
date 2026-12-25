# convert/

Đọc và đổi file ở phía giao diện, không làm đứng giao diện.

- `pdf.ts`: mở PDF bằng pdf.js, đọc từng đoạn qua `bookdoc://original/{revision_id}` (ticket 06). pdf.js tự chạy phần đọc file trong Web Worker của nó.
- `rangeFetch.ts`: đọc một đoạn byte bằng header Range, ghép lại khi Rust trả từng phần.
- `pdfText.ts`: lúc Thêm file, đọc số Trang và chữ từng Trang của PDF qua `bookdoc://import/{item_id}` (ticket 10). PDF có password hay hỏng lộ ra ở đây. Nạp khi gặp file PDF đầu tiên, không nạp lúc mở app.

mammoth.js vào đây ở ticket đọc Word.
