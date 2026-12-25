# 10. Thêm file: kiểm, chép, trùng, dừng giữa chừng

Status: DONE (2026-12-26)
Blocked by: 09
Spec: `docs/ban-nhap/index.html`. US-09, US-10, US-11, US-13; mô-đun `import`

## Việc cần làm

Đường đi tmp, đẩy xuống đĩa, originals theo SHA-256, rồi mới COMMIT. Dọn tmp lúc mở app. Nhận biết loại file theo nội dung. Ticket này làm .pdf, .md, .txt và ảnh. Loại khác thêm ở ticket đọc của loại đó.

## Xong khi

- Mọi tiêu chí của US-09, US-10, US-11, US-13 với các loại trên có test.
- Test tắt app giữa chừng: không có Tài liệu trống, file dở được dọn.

## Comments

**2026-12-26, đã làm.**

- Migration 0003 tạo `revisions` và `doc_texts` đúng như spec. `search_fts` để ticket tìm kiếm (21) dựng từ `doc_texts`. `store::books::delete_blob_if_unused` giờ xét cả `revisions`: bỏ ảnh bìa mà ảnh đó cũng là một Tài liệu thì File gốc vẫn còn. Test nâng cấp của ticket 26 xóa mọi bảng theo `sqlite_schema`, không còn liệt kê tên bảng.
- `services::import`: mỗi file đi ba bước. `stage` kiểm loại theo nội dung (PDF có `%PDF-` trong 1 KB đầu; PNG, JPG, GIF, WEBP theo chữ ký; SVG là chữ UTF-8 có thẻ `<svg`; .md, .txt là UTF-8, không có byte 0), cỡ, chỗ trống trên ổ, rồi chép vào `tmp/` vừa chép vừa tính SHA-256 và đẩy xuống đĩa. Bước này chạy khi đã nhả khóa Thư viện, nên trong lúc chép file lớn vẫn đọc và bấm chỗ khác được. `import_accept` tìm file trùng, cấp `item_id`. `import_commit` chuyển file sang `originals/` (chỉ đọc), rồi mới BEGIN, kiểm Mục còn không, INSERT `blobs`, `documents`, `revisions`, `doc_texts`, COMMIT. Lỗi ở bước ghi thì ROLLBACK và xóa File gốc vừa tạo nếu không còn dòng nào trỏ tới.
- Mở Thư viện thì dọn `tmp/` và xóa File gốc không có dòng `blobs` nào (tắt ngang sau khi chuyển sang `originals/` mà chưa COMMIT).
- PDF: giao diện đọc số Trang và chữ từng Trang bằng pdf.js qua `bookdoc://import/{item_id}`, gửi kèm `import_commit`. pdf.js báo cần password hay không mở được thì gửi `failure`, Rust bỏ file và báo `FILE_PASSWORD` hay `FILE_CORRUPT`. Rust không tự đọc PDF, vì PDF chỉ khóa quyền in, chép (password rỗng) vẫn đọc được và không được từ chối. .md, .txt thì Rust chia đoạn văn ghi vào `doc_texts`. pdf.js chỉ nạp khi gặp file PDF đầu tiên.
- `platform::DiskSpace` (Windows: `GetDiskFreeSpaceExW`) cho US-13: thêm file này xong mà ổ còn dưới `min_free_gb` thì từ chối.
- `bookdoc://original/{revision_id}` giờ tra `revisions` thật (trước đây luôn 404), kiểu MIME theo loại; ảnh theo nội dung.
- Command mới: `import_begin`, `import_commit`, `import_cancel`, `import_pick` (hộp chọn file của Windows, chọn nhiều, chỉ hiện các loại đọc được). Có trong `build.rs`, `capabilities/main.json`, bảng API của spec. Bỏ event `import:progress`: giao diện gửi từng file một nên tự đếm "Đang thêm 4/12". Capability thêm `core:event:allow-listen`, `core:event:allow-unlisten` (nghe kéo file từ File Explorer, nút đóng cửa sổ) và `core:window:allow-destroy` (đóng sau khi hỏi lại).
- Giao diện: nút Thêm file ở đầu Sách (thêm vào Mục đầu), nút Thêm file cuối mỗi Mục, Mục trống có ô "Kéo file vào đây" kèm Chọn file…; kéo file từ File Explorer thả lên Mục nào thì vào Mục đó, Mục được tô viền khi kéo qua. Khung tiến độ góc dưới phải như bản nháp hướng B: "Đang thêm 4/12 vào Mục …", thanh tiến độ, nút Dừng, từng file kèm lý do, file trùng có Vẫn thêm, Bỏ qua và ô "Làm vậy với các file trùng còn lại"; xong thì "Đã thêm 11 file. 1 file không thêm được." Mục lục hiện loại file ("PDF, 24 Trang", "Markdown", "Text", "Ảnh"). Đang thêm mà bấm đóng cửa sổ thì hỏi "Đang thêm file. Vẫn đóng?" với Chờ xong và Đóng.

Đã kiểm: `cargo test` (129 test; 32 test mới ở `services/import/tests.rs` cùng test câu báo, `bookdoc://import`, xếp tên tự nhiên, chỗ trống ổ đĩa đi qua từng tiêu chí US-09, US-10, US-11, US-13, kể cả tắt app khi file còn trong `tmp/`, tắt sau khi chuyển sang `originals/` mà chưa COMMIT, database lỗi giữa giao dịch, Mục vào Thùng rác giữa chừng; mỗi lần đều kiểm không có Tài liệu nào thiếu File gốc hay sai mã băm), `cargo clippy --all-targets`, `npm test` (70 test, 14 test mới ở `Import.test.tsx`), `tsc`.

Để lại cho ticket sau:

- Ticket 11: mở và đọc Tài liệu. `bookdoc://original/{revision_id}` đã trả File gốc từ `revisions`; `DocumentItem` đã có `kind` và `page_count`. Dòng Tài liệu trong Mục lục chưa bấm vào để mở được.
- Ticket 12: đọc PDF. Chữ từng Trang đã nằm trong `doc_texts` với `page_no`.
- Ticket 21: dựng `search_fts` từ `doc_texts`.
- Ticket 23: file trùng chỉ còn trong Thùng rác đang hiện "File này đang ở trong Thùng rác." kèm Vẫn thêm, Bỏ qua; nút Khôi phục làm cùng Thùng rác.
- Ticket 27 (Thay file): `import_begin` nhận `target` là `{section_id}`, Thay file thêm `{document_id}`.
- US-12 (.zip có ảnh, `missing_images`) làm cùng ticket đọc Markdown có ảnh.
- Ảnh có phần đầu đúng mà phần sau hỏng vẫn được nhận; ticket 11 hiện ảnh thì báo lỗi lúc đọc.

Cần người dùng chốt:

- .md, .txt, .svg chỉ nhận UTF-8 (có hay không có BOM). File UTF-16 hay mã cũ như Windows-1258 bị từ chối: "BookStore chưa đọc được file chữ không dùng mã UTF-8. Hãy lưu lại bằng UTF-8 rồi thêm lại." Đề xuất: giữ, vì đoán mã cũ dễ ra chữ sai. **Đính chính 2026-12-26 (ticket 11):** điểm này trái US-16, spec đã ghi .txt đọc được cả Windows-1258. Giờ .md, .txt nhận UTF-8, UTF-16 có BOM và Windows-1258; chỉ .svg còn bắt buộc UTF-8. Không cần chốt nữa.
- Kéo cả thư mục vào thì từ chối: "Không thêm được thư mục. Hãy chọn các file bên trong." Đề xuất: giữ cho bản đầu.
- Nút Thêm file ở đầu Sách thêm vào Mục đầu tiên; mỗi Mục có nút Thêm file riêng ở cuối.
- Thả file ra ngoài các Mục: Sách chỉ có một Mục thì vào Mục đó, nhiều Mục thì nhắc "Hãy thả file vào một Mục."
- Mỗi lúc chỉ một lượt thêm. Đang thêm mà thêm tiếp thì nhắc "Đang thêm file. Hãy chờ xong rồi thêm tiếp."
- Ảnh mang đuôi của loại ảnh khác (ảnh PNG đặt tên .jpg) vẫn nhận, kiểu MIME theo nội dung. Đề xuất: giữ, vì ảnh tải từ mạng hay bị đặt sai đuôi.
- Chỗ trống trên ổ tính 1 GB = 1024³ byte, câu báo làm tròn xuống một số lẻ ("1,4 GB"). Không đọc được chỗ trống thì vẫn cho thêm.
- Tên Tài liệu lấy từ tên file bỏ đuôi, tối đa 200 ký tự; tên trống thì là "Không tên".
- Bỏ event `import:progress` trong spec: giao diện gửi từng file một, tự đếm tiến độ.
- Câu báo mới: `DUPLICATE_FILE` "File này đã có trong Thư viện. Hãy chọn Bỏ qua hoặc Vẫn thêm." (khi gọi `import_commit` cho file trùng mà chưa chọn), `IMPORT_ITEM_INVALID` "File này không còn trong danh sách đang thêm. Hãy thêm lại."
- Đang thêm mà đóng cửa sổ: hỏi "Đang thêm file. Vẫn đóng?", "File đã thêm xong vẫn giữ. File đang thêm dở sẽ không có trong Sách.", hai nút Chờ xong và Đóng.
- Mở Thư viện thì xóa hẳn File gốc không có dòng `blobs` nào, đúng như spec. Nhưng nếu tự tay thay `library.db` bằng bản cũ hơn (ví dụ `library-before-upgrade.db`) thì File gốc thêm sau bản đó cũng bị xóa hẳn. Đề xuất: chuyển các file này vào một thư mục riêng trong Thư viện, giữ 30 ngày rồi mới xóa. Chưa sửa vì spec đang ghi là xóa.
- File gốc trên đĩa bị hỏng mà thêm lại đúng file đó: app thấy đã có tên file nên giữ bản hỏng, bỏ bản lành vừa chép. Đề xuất: khi thêm lại thì băm File gốc đang có, sai mã thì thay bằng bản vừa chép.

Chưa kiểm trên app thật: kéo thả từ File Explorer, hộp chọn file, hỏi lại lúc đóng cửa sổ. Test giao diện dùng command giả. Kiểm cùng lúc chạy app ở ticket 11.
