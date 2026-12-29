# 43. Thao tác mượt hơn, giao diện gọn hơn

Status: DONE (2026-12-29)
Blocked by: 40, 41, 42

Story: US-04, US-14, US-24, US-47, US-54. Người dùng yêu cầu 29/12/2026: thao tác mượt hơn, tối ưu hiệu năng, hiệu ứng, giao diện hợp với người dùng thực tế, bỏ những phần không quan trọng.

## Việc

- `src/ui/Library.tsx`: màn hình cũ ở lại tới khi màn hình mới có dữ liệu; nhớ chỗ đã cuộn; gộp các lần đọc lại sát nhau; câu báo có nút tự ẩn sau 10 giây.
- `src/ui/Toc.tsx`: mục lục trong bài sáng ở phần đang đọc.
- `src/ui/Search.tsx`: chưa gõ gì thì gợi ý Sách đọc gần đây.
- `src/ui/Reader.tsx`, `Home.tsx`, `BookPage.tsx`: việc ít dùng vào nút ⋯, Thông tin gập sẵn, Mục trống còn một dòng, thẻ Đọc tiếp có bìa nhỏ, Sách đọc dở có vạch tiến độ.
- `src/ui/styles.css`: hiệu ứng lúc hiện ra, thanh cuộn mảnh, sửa chữ tiếng Việt bị cắt dấu nặng và đuôi g, p.
- `scripts/thu-muot.mjs`: kiểm các điều trên.

## Comments

**2026-12-29, đo trên Edge chạy ẩn, CPU giả chậm 4 lần, mỗi command giả chậm 15 ms.** Số dao động nhiều giữa các lượt, chỉ tin được các mục sau:

- Mở Sách, đổi Sách: từ 3 tới 4 khung hình trống còn 0.
- Chuyển từ Tài liệu này sang Tài liệu khác: `books_list` và `book_get` gọi một lần thay vì hai.
- Cuộn bài dài, cuộn PDF, gõ chữ: không thấy khác bản trước.
- Mở Tài liệu vẫn có một thoáng trống trong lúc nạp nội dung.

**Cần người dùng chốt** (đã làm theo đề xuất):

- Bản cũ, Thay file, Lưu file gốc, Xóa nằm trong nút ⋯ ở mọi bề rộng cửa sổ.
- Nút Dán ảnh chỉ còn ở thanh bút. Ctrl + V và kéo thả vẫn dùng được khi không bật Bút.
- Thêm cả thư mục và Sửa Nhãn ở màn hình chính nằm trong nút ⋯. Thư viện trống thì vẫn có nút Thêm cả thư mục.
- Nút Đoạn tô của cả Sách ở màn hình Đọc chỉ hiện khi Tài liệu có Đoạn tô. Màn hình Sách luôn có nút này.
- Câu báo kèm nút Khôi phục tự ẩn sau 10 giây. Sau đó vẫn khôi phục được trong Thùng rác.

**Sửa script chập chờn có sẵn:** `thu-sua-office.mjs` chờ khung hình thay vì chờ 100 ms; `thu-phim-tat.mjs` chờ quá 0,5 giây để hai lần gõ là hai bước Hoàn tác; `edge-an.mjs` bỏ qua request mà trang đã hủy.

**Thấy thêm, có từ trước ticket này, đã sửa ở ticket 44:** vẽ lên chữ khi đọc, bấm Sửa rồi Xong thì nét có lúc lệch 3 px so với lúc vừa vẽ. Dựng lại được ở cả bản trước. `thu-app-that.mjs` thỉnh thoảng trượt vì vậy: 1 trong 4 lượt chạy ngày 29/12/2026.
