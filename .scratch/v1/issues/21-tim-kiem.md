# 21. Tìm theo tên và nội dung

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-24; mô-đun `search`

## Việc cần làm

FTS5, hàm bỏ dấu dùng chung cho chữ và từ khóa, đoạn trích từ bản có dấu.

## Xong khi

- Mọi tiêu chí của US-24 có test.
- Gõ "cau hinh" ra "cấu hình", kết quả đúng dấu xếp trước.

## Comments

**2026-12-26, từ ticket 18.** `doc_texts` có cả chữ của Bản cũ. Tìm kiếm chỉ lấy bản có `revisions.trash_id IS NULL`.

**2026-12-26, từ ticket 20.** Mở kết quả ở đúng chỗ thì dùng `Place.go` của màn hình Đọc (`Reader.tsx`), như Bookmark. `openMark` ở đó đã lo việc đổi chế độ xem của Word.

**2026-12-26, đã làm.**

- Ctrl + K hoặc ô Tìm ở cột trái, ở mọi màn hình, kể cả khi đang bấm trong Khung đọc. Gõ tới đâu ra tới đó, phím mũi tên và Enter chọn được. Mở lại thì còn từ khóa cũ.
- Chỉ mục là FTS5 không giữ chữ gốc. Trigger trên `doc_texts` tự thêm, tự xóa, nên thêm file, sửa, lấy bản từ Office hay xóa hẳn đều không phải nhớ cập nhật. Thư viện cũ thì dựng chỉ mục một lần lúc nâng cấp.
- Mở kết quả thì tới đúng Trang, slide, dòng của sheet hoặc đoạn, và cuộn cho thấy từ khóa. Tô bằng CSS Custom Highlight, không sửa nội dung trong khung.
- Sửa kèm: đánh dấu Bookmark trong PDF làm PDF nạp lại từ đầu. Nay PDF đứng yên.
- Sửa kèm: ô bảng tính có xuống dòng làm số dòng trong `doc_texts` bị lệch. File thêm trước hôm nay vẫn lệch, thêm lại hoặc Thay file thì đúng.

Đo trên 1.000 Tài liệu, 120.000 đoạn, 106 MB chữ (bản release): mỗi lần tìm 0,03 đến 0,33 giây. Chỉ mục 38 MB. Test `do_toc_do`.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-tim.mjs` (mới) và các script khác trên Edge ẩn.
- `scripts/thu-app-that.mjs` trên app thật.

Giới hạn đã biết:

- Bài Markdown tìm trên chữ của file, nên đoạn trích còn dấu như `**`. Từ chỉ nằm trong địa chỉ link thì vẫn ra kết quả, nhưng mở ra không có gì để tô.
- Từ gặp ở quá nhiều chỗ thì app chỉ đọc lại 5 MB chữ khớp nhất để xét đúng dấu, phần còn lại xếp sau.
- Cửa sổ hẹp hơn 820 px không có cột trái, nên chỉ mở được bằng Ctrl + K.

**Cần người dùng chốt:**

- Mở kết quả chỉ để xem thì Chỗ đang đọc giữ nguyên, tới khi cuộn. Đề xuất: giữ, để tìm một chút không làm mất chỗ đang đọc dở.
- Bảng tính tính "cùng một đoạn" là trong 200 dòng liền nhau, không phải cùng một dòng. Đề xuất: giữ.
- Gõ không dấu thì chữ không dấu được coi là đúng dấu, nên "cau hinh" viết không dấu đứng trước "cấu hình". Đề xuất: giữ, theo đúng câu trong US-24.
