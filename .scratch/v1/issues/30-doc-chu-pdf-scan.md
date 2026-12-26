# 30. Tìm được chữ trong PDF scan

Status: DONE (2026-12-27)
Blocked by: 12, 21

Story: US-50. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Đọc chữ trong ảnh bằng `Windows.Media.Ocr`, chỉ gọi trong `platform/windows/ocr.rs`.
- Command `ocr_pending`, `ocr_page`, bảng `ocr_pages`; chữ ghi vào `doc_texts` nên Tìm dùng được ngay.
- Nút, tiến độ và Dừng ở cột phải màn hình Đọc.

## Comments

**2026-12-27, thử tiếng Việt trước khi làm.** Windows không có bộ đọc tiếng Việt. Bộ đọc tiếng Anh trên chữ Việt in rõ: sai dấu gần hết, nhưng bỏ dấu thì đúng 84–91% số từ (Times New Roman và Arial cỡ 12, từ 150 tới 300 dpi), 30–70 ms một Trang.

**Tự chốt theo đề xuất:**

- Dùng bộ đọc của Windows, không kèm Tesseract: không thêm dung lượng, nhanh, và Tìm vốn không kể dấu. Sót nhiều quá thì xem lại, lúc đó `platform::Ocr` là chỗ thay.
- Lưu chữ không dấu, vì dấu đọc sai nhìn khó hơn không có dấu. Sửa `6`, `0` nằm giữa hai chữ cái thành `o`.
- Chỉ chạy khi bấm, để máy không tự nóng lên và tốn RAM. Mỗi lúc một file.
- Trang đã có chữ sẵn thì không đọc, kể cả khi có thêm ảnh. Tài liệu loại Ảnh chưa làm.
- Không tạo lớp chữ trên Trang scan, nên chưa bôi đen, chưa tô từ khóa trên Trang được.

**Đã làm, đo trên app thật** (`scripts/thu-doc-chu-anh-that.mjs`, 30 Trang giả scan 200 dpi, nghiêng nhẹ, có hạt): 8 giây, bộ nhớ từ 145 lên cao nhất khoảng 370 MB rồi về 190 MB, tìm ra 81/90 từ. Mọi Trang cùng một nội dung nên sách thật sẽ sót nhiều hơn. Chưa thử trên bản scan thật.
