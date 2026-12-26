# 09. Sách, Mục, Nhãn và màn hình chính

Status: DONE (2026-12-25)
Blocked by: 08
Spec: `docs/ban-nhap/index.html`. US-04, US-05, US-06, US-07, US-08; mô-đun `books`

## Việc cần làm

Cột trái, màn hình chính có lưới Sách, tạo và sửa Sách, bìa tự vẽ, Nhãn, Mục.

## Xong khi

- Mọi tiêu chí của US-04 tới US-08 có test.
- Giao diện khớp bản nháp hướng B.

## Comments

**2026-12-25, đã làm.**

- Migration 0002 tạo bảng của mô-đun `books` (`books`, `tags`, `book_tags`, `sections`, `documents`) và luôn `blobs`, `trash_items`, `reading_states`, vì ảnh bìa, Xóa Mục và số "x/y đã đọc" cần tới. `revisions` để ticket 10 thêm.
- `services::Library` có các việc của US-04..08: màn hình chính, danh sách Sách (lọc theo Nhãn, xếp theo cài đặt `books_sort`), tạo và sửa Sách, ảnh bìa, Nhãn, thêm, đổi tên, xếp thứ tự và xóa Mục. Tên được chuẩn hóa NFC, bỏ khoảng trắng thừa; xếp theo tên không xét dấu.
- Ảnh bìa được chép vào `originals/ab/<sha256>`, chỉ đọc, file của người dùng giữ nguyên. Protocol `bookdoc://cover/{book_id}` trả ảnh bìa; CSP thêm `img-src` cho `bookdoc`.
- 16 command mới, có trong `build.rs`, `capabilities/main.json` và bảng API của spec. Command mới ngoài spec: `cover_pick` (hộp thoại chọn ảnh của Windows, gọi từ Rust như `folder_pick`).
- Giao diện theo hướng B: cột trái có danh sách Sách và Mục lục của Sách đang mở, màn hình chính có lưới Sách, lọc Nhãn, chọn cách xếp; màn hình Sách; Sắp xếp Mục lục (kéo thả, nút Lên, Xuống); hộp Tạo Sách, Sửa Sách, Nhãn.

Đã kiểm: `cargo test` (93 test sau khi rebase lên ticket 07 và 26, 30 test mới ở `services/books.rs`), `cargo clippy --all-targets`, `npm test` (56 test, 29 test mới ở `Library.test.tsx` đi qua từng tiêu chí US-04..08), `tsc`. Trên app thật (bản debug, thư mục tạm, UI Automation, chụp bằng PrintWindow): tạo Thư viện, màn hình trống, Tạo Sách, mở Sách, thêm hai Mục, đưa Mục lên, xóa Mục có hỏi lại, Xong, về màn hình chính, mở lại app vẫn còn Sách và Mục.

Chưa kiểm trên app thật: chọn ảnh bìa (cần bấm trong hộp thoại của Windows), kéo thả Mục bằng chuột, Enter để thêm Nhãn. Ba việc này có test ở Rust và Vitest.

Để lại cho ticket sau:
- Nút Thêm file đang tắt: ticket 10. Ticket 10 cũng phải sửa `store::books::delete_blob_if_unused` để xét thêm `revisions`.
- Nút Đọc tiếp hiện nhưng đang tắt, vì chưa mở được Tài liệu: ticket 11.
- Mục vào Thùng rác được ghi `trash_items`, nhưng chưa có màn hình Thùng rác, Khôi phục, Xóa hẳn: ticket 23. Nút Thùng rác, Cài đặt, Tìm ở cột trái đang tắt.
- Bìa ASCII trong bản nháp là của spec v0.4 (ticket 03, needs-info), chưa làm. Bản này là bìa một màu kèm tên Sách như spec v0.3.

- **Cần người dùng chốt:** những chỗ spec chưa nói, đã làm theo đề xuất dưới đây:
  - Màu bìa tự vẽ do app chọn: màu ít Sách dùng nhất trong 8 màu, giữ nguyên khi đổi tên. Người dùng chưa chọn được màu. Đề xuất: giữ vậy, thêm ô chọn màu khi làm bìa ASCII (v0.4).
  - Đổi ảnh bìa trong hộp Sửa Sách có hiệu lực ngay, bấm Hủy không lấy lại ảnh cũ. Đề xuất: giữ vậy, vì ảnh cũ vẫn chọn lại được.
  - Gỡ Nhãn khỏi Sách cuối cùng đang dùng thì Nhãn bị xóa luôn, không còn trong gợi ý. Đề xuất: giữ vậy để danh sách Nhãn gọn.
  - Nhãn không phân biệt hoa thường nhưng phân biệt dấu: "học" là "Học", "hoc" là Nhãn khác. Gợi ý thì không xét dấu, gõ "hoc" vẫn thấy "Học".
  - Sách chưa đọc lần nào xếp sau Sách đã đọc, Sách tạo sau đứng trước. Xếp theo tên không xét dấu.
  - Xóa Mục đưa Mục và mọi Tài liệu trong đó vào Thùng rác 30 ngày, hỏi lại trước khi xóa. Sách chỉ còn một Mục thì không xóa được.
  - Tên trùng Sách khác: hộp Tạo Sách báo "Đã có Sách tên này." nhưng vẫn cho tạo. So không phân biệt hoa thường.
  - Bấm Tạo hai lần chỉ tạo một Sách: mỗi lần mở hộp có một `request_id`, Rust nhớ trong lúc Thư viện đang mở.

**2026-12-25, sau khi rebase lên ticket 26.** Migration 0002 giờ đi qua đường nâng cấp của ticket 26: Thư viện tạo ở ticket 08 (bản 1) được chép thành `library-before-upgrade.db` rồi mới thêm bảng Sách. Sửa hai test của ticket 26 vì đụng bảng mới: test giả bản 0 giờ xóa mọi bảng, không chỉ `settings`, và so `user_version` với Thư viện vừa tạo thay vì số 1; test hai lần nâng cấp đổi bảng giả `tags` thành `marks`.

**2026-12-26, từ ticket 22.** Kéo thả Mục trước đây dùng kéo thả của HTML5. Theo tài liệu của Tauri, cách đó không chạy trên Windows khi app nhận file kéo vào. Đã thay bằng pointer event. Trên app thật mới kiểm kéo Tài liệu; kéo Mục dùng cùng đoạn code, kiểm trên Edge ẩn.
