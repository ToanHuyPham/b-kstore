# 23. Thùng rác: xóa, khôi phục, xóa hẳn

Status: DONE (2026-12-26)
Blocked by: 11
Spec: `docs/ban-nhap/index.html`. US-28, US-29, US-30; mô-đun `trash`

## Việc cần làm

Mỗi lượt xóa một dòng trash_items. File gốc chỉ xóa khỏi đĩa khi không còn ai dùng.

## Xong khi

- Mọi tiêu chí của US-28, US-29, US-30 có test.

## Comments

**2026-12-26, từ ticket 18.**
- `trash_restore` đã có nhưng chỉ nhận dòng Bản cũ. Thêm Sách, Mục, Tài liệu vào `Library::restore_trash`.
- Tự xóa hẳn khi hết 30 ngày phải gồm cả Bản cũ và thư mục `views/{revision_id}`. Xóa hẳn Tài liệu thì xóa luôn các dòng `trash_items` của Bản cũ của nó.

**2026-12-26, từ ticket 19.** Đang sửa bằng Office thì chưa xóa được. Xóa Mục đã chặn bằng `office_edit::editing_in_section`; xóa Tài liệu và xóa Sách phải chặn cùng cách.

**2026-12-26, từ ticket 20.** Bookmark đi theo Tài liệu (`ON DELETE CASCADE`), nên khôi phục Sách, Mục, Tài liệu không phải làm gì thêm. Tài liệu trong Thùng rác thì chưa sửa Bookmark được.

**2026-12-26, đã làm.**

- Xóa Tài liệu ở màn hình Đọc và trong Sắp xếp Mục lục (từng cái hoặc các cái đã chọn), làm ngay, câu báo có nút Khôi phục. Xóa Sách ở nút ⋯ của Sách, có Tài liệu bên trong thì hỏi trước.
- Cửa sổ hẹp thì Bản cũ, Thay file, Xóa của màn hình Đọc gom vào nút ⋯, để thanh trên không tràn.
- Màn hình Thùng rác: mỗi lượt xóa một dòng, Bản cũ gom theo Tài liệu, Khôi phục, Xóa hẳn, Dọn sạch. Khôi phục xong có nút Mở.
- Khôi phục riêng một Tài liệu khi Mục, Sách của nó cũng đã xóa: Mục và Sách trở lại, dòng cũ thành "Phần còn lại của …".
- Quá 30 ngày thì xóa hẳn lúc mở Thư viện. File gốc, Bản đọc và bản nháp trên đĩa chỉ xóa sau khi database đã ghi xong; tắt giữa chừng thì lần mở sau dọn nốt.
- Dọn sạch chỉ xóa đúng những dòng đã hỏi. Bản cũ mới sinh ra trong lúc đang hỏi thì vẫn còn.
- Làm nốt US-11: thêm file đang nằm trong Thùng rác thì có nút Khôi phục cạnh Vẫn thêm.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-thung-rac.mjs` (mới) và các script khác trên Edge ẩn.
- `scripts/thu-app-that.mjs` trên app thật: xóa, Khôi phục, Mở, xóa hẳn, đúng một File gốc mất khỏi đĩa.
- `scripts/thu-sua-office-that.mjs` với Office thật. Lần đầu trượt phép kiểm Protected View, vì Word tự mở lại hai file mẫu do test cũ để lại. Nay phép kiểm chỉ đếm bản làm việc.

Giới hạn đã biết:

- Xóa Mục chỉ có câu báo, chưa có nút Khôi phục ngay; lấy lại ở Thùng rác.
- Khôi phục một Mục sau khi đã xếp lại các Mục khác thì vị trí chỉ gần đúng.
- Cửa sổ hẹp hơn 820 px không có cột trái, nên không mở được Thùng rác ở đó.

**Cần người dùng chốt:**

- Xóa Sách trống thì không hỏi, làm ngay như Tài liệu. Đề xuất: giữ.
- Xóa nhiều Tài liệu đã chọn cũng không hỏi, vì khôi phục được. Đề xuất: giữ.
- Thứ đã quá 30 ngày mất thật ở lần mở app kế tiếp, app không báo trước. Đề xuất: giữ, vì dòng nào cũng ghi còn mấy ngày.
