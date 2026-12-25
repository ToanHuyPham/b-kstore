# convert/

Đọc và đổi file ở phía giao diện, không làm đứng giao diện.

- `pdf.ts`: mở PDF bằng pdf.js, đọc từng đoạn qua `bookdoc://original/{revision_id}` (ticket 06). pdf.js tự chạy phần đọc file trong Web Worker của nó.
- `rangeFetch.ts`: đọc một đoạn byte bằng header Range, ghép lại khi Rust trả từng phần.

mammoth.js và phần lấy chữ cho tìm kiếm vào đây ở các ticket sau.
