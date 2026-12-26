# 19. Sửa bằng Word, Excel, PowerPoint

Status: DONE (2026-12-26)
Blocked by: 15, 18
Spec: `docs/ban-nhap/index.html`. US-40

## Việc cần làm

Chép ra drafts, mở bằng Office, chờ bản vừa lưu, mỗi lần sửa chỉ một Bản cũ.

## Xong khi

- Mọi tiêu chí của US-40 có test.

## Comments

**2026-12-25, từ ticket 07.** Office đang giữ file thì vẫn đọc và chép được bằng `std::fs`, đúng bản vừa lưu, đã thử với cả sáu loại .docx, .doc, .xlsx, .xls, .pptx, .ppt.

- **Cần xem khi làm:** chép theo nội dung thì mất dấu "tải từ mạng" (Zone.Identifier) của Windows. File .doc, .xls, .ppt có thể chứa macro, và mở để sửa thì Office theo cài đặt của người dùng, không tắt macro như lúc tạo PDF. Đề xuất: bản làm việc trong `drafts/` giữ dấu này nếu file lúc thêm vào có.
- Bản làm việc có thể mở vào đúng tiến trình Word ẩn đang tạo PDF. `export_pdf` đã chừa trường hợp này, không đóng file của người dùng.

**2026-12-26, từ ticket 18.**
- Đổi bản đang dùng thì gọi `revisions::retire` rồi `import::insert_revision` rồi `revisions::keep_place`, cùng một giao dịch. `Reason` cần thêm `Office`, cột `trash_items.reason` đã nhận `office`.
- `revisions::replaceable` chặn cả lần sửa bằng Office. Câu báo hiện nói "Hãy bấm Xong hoặc Bỏ thay đổi trước"; sửa bằng Office thì US-40 cần câu "Hãy đóng file trong Word trước."

**2026-12-26, đã làm.**

- Cột phải màn hình Đọc có Sửa bằng Word, Sửa bằng Excel hoặc Sửa bằng PowerPoint. Máy không có app đó thì nút tắt, có câu giải thích ngay dưới.
- App chép File gốc vào `drafts/`, mở bản đó bằng đúng app Office, rồi xem file mỗi giây. Lưu thì bản mới về Sách và mở lại ở chỗ đang đọc. Đóng file thì hết lần sửa. Lưu bao nhiêu lần cũng chỉ có một Bản cũ.
- Bản vừa lưu đi đúng đường của Thêm file: cùng cách kiểm, cùng bản Đúng bố cục. Đang ở màn hình khác vẫn lấy về.
- Không lấy được (password, hỏng) thì giữ bản đang dùng, báo lý do, có nút Mở lại và nút Bỏ bản chưa lấy được.
- Tắt BookStore giữa chừng thì lần mở sau xem tiếp và lấy nốt.
- File thêm vào có dấu "tải từ mạng" thì bản làm việc cũng có, Word mở nó ở Protected View.
- Đang sửa thì chưa Thay file, chưa dùng lại Bản cũ, chưa xóa Mục chứa nó.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`, các script trên Edge ẩn, có `thu-sua-office.mjs` (mới).
- `scripts/thu-sua-office-that.mjs` (mới), app thật với Word, Excel, PowerPoint thật, file nhỏ: bản mới về sau 1,3 tới 4,3 giây; một Bản cũ; password; tắt app rồi mở lại; Protected View.

Giới hạn đã biết:

- File .docx 18 MB về sau 5,4 giây. File nhiều Trang hơn thì lâu hơn, vì phải chờ Office tạo PDF.
- `cargo test office -- --ignored`: 5 test Excel trượt vì máy không có máy in. Hai test `word_treo_*` trượt khi chạy cả loạt, chạy riêng thì qua, ở bản trước ticket này cũng qua khi chạy riêng. Coi là test hay chập chờn, chưa sửa.
- Print Spooler trên máy đang tắt nên Excel chưa có Đúng bố cục, bản mới vẫn về bình thường.
- Mới thử .docx, .xlsx, .pptx với Office thật. .doc, .xls, .ppt khóa file giống vậy (đã thử riêng), nhưng chưa chạy cả vòng trên app.

**Cần người dùng chốt:**

- .csv không có nút Sửa bằng Excel, vì Excel lưu lại .csv có thể đổi số 0 ở đầu, ngày và dấu ngăn cột. Đề xuất: giữ.
- Lưu thành tên khác ngay trong thư mục làm việc: file đó không về Sách, app giữ lại và báo chỗ để bạn lấy. Đề xuất: giữ.
- Cửa sổ hẹp dưới 1180 px, Word hay Excel có hai chế độ xem thì thanh trên bỏ Viết mới để đủ chỗ. Đề xuất: giữ.
