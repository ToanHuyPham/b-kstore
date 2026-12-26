# 25. Backup, cảnh báo và Khôi phục từ backup

Status: DONE (2026-12-26)
Blocked by: 10
Spec: `docs/ban-nhap/index.html`. US-33, US-34, US-35; mô-đun `backup`

## Việc cần làm

Backup API của SQLite, manifest.json ghi sau cùng, giữ 7 bản, khôi phục vào thư mục trống.

## Xong khi

- Mọi tiêu chí của US-33, US-34, US-35 có test.
- Tự thử: backup Thư viện mẫu, khôi phục sang thư mục khác, mở lên đủ Sách.

## Comments

**2026-12-25, từ ticket 08.**
- Bật nút Khôi phục từ backup ở `src/ui/RestoreButton.tsx` (màn hình Bắt đầu và màn hình lỗi Thư viện).
- Lời nhắc "Bạn chưa chọn thư mục backup." ở `src/ui/Home.tsx` đang luôn hiện. Đổi thành chỉ hiện khi `backup_folder` trống.
- `library_check_path` chưa trả chỗ trống trên ổ, US-35 cần.
- US-34 tính 7 ngày "từ lúc tạo Thư viện" nhưng spec chưa có chỗ ghi ngày tạo. Cần chốt.

**2026-12-26, từ ticket 15.**
- Backup phải gồm cả `views/`: `layout.pdf` do Office tạo và Bản đọc của Word không tạo lại được khi máy không còn Office.

**2026-12-26, từ ticket 17.**
- Backup phải gồm cả `drafts/`: ảnh của bài đang viết dở nằm ở đó, chữ của bản nháp thì nằm trong database.

**2026-12-26, từ ticket 19.** `drafts/` có thể có thư mục mang file `.giu-lai`: đó là file người dùng lưu thành tên khác trong Office. Quyết xem backup có chép không.

**2026-12-26, đã làm.**

- Trong thư mục backup có `BookStore-backup/{library_id}/`: `files/` chứa mọi file theo mã băm, bảy bản dùng chung nên file không đổi chỉ chép một lần; `snapshots/{giờ}/` chứa `library.db` và `manifest.json`.
- Chép ở luồng riêng, không giữ khóa Thư viện, nên vẫn đọc và thêm file được. Danh sách file lấy từ chính bản database vừa chép ra.
- Không đủ chỗ thì báo trước khi chép, cả lúc backup lẫn lúc khôi phục. `library_check_path` không cần trả chỗ trống, `backup_restore` tự kiểm.
- Ngày tạo Thư viện nằm ở cài đặt `created_at`.
- Khôi phục băm lại từng file, chép `library.db` sau cùng. Lỗi giữa chừng thì dọn sạch thư mục mới. Xong thì mở Thư viện đó và kể tên Tài liệu mất File gốc.
- Từ Cài đặt mà bấm Khôi phục thì app lưu bài đang viết trước. Đang sửa bằng Office thì phải đóng file trong Office trước.
- Chọn thư mục backup xong thì backup luôn. Cột trái có giờ của lần thành công cuối.

Đã kiểm:

- `cargo test --lib`, clippy, `tsc`, `npm test`.
- `scripts/thu-backup.mjs` (mới) và 13 script khác trên Edge ẩn.
- `scripts/thu-app-that.mjs` trên app thật: mở app thì tự backup, khôi phục sang thư mục khác, mọi file giống hệt theo SHA-256, mở lên đủ Sách.

Giới hạn đã biết:

- Chưa thử với USB thật, chưa thử rút USB giữa lúc chép. Test chỉ giả bằng cách đổi tên thư mục.
- Chưa bấm thử hộp chọn thư mục thật của Windows.
- Máy tắt đột ngột khi đang khôi phục thì thư mục mới còn file dở, phải tự xóa hoặc chọn thư mục khác.
- Mỗi lần backup không băm lại file đã có trong thư mục backup, chỉ so cỡ. File hỏng trong đó chỉ lộ ra lúc khôi phục.

**2026-12-26, rà lại, đã sửa.**

- File gốc đã hỏng mà Thay file bằng đúng file đó, hoặc thêm lại file đó, thì nay lấy lại được File gốc. Trước đây app báo giống hệt, hoặc bỏ bản tốt và giữ bản hỏng. Đây là việc ticket 18 để lại.
- Rút USB giữa lúc khôi phục thì báo không thấy thư mục, không báo nhầm là bản backup hỏng.
- Rút ổ chứa Thư viện giữa lúc backup thì lần đó tính là hỏng, không ghi thành công.

**Cần người dùng chốt:**

- Chưa chọn thư mục backup thì màn hình chính nhắc ngay từ đầu, không đợi 7 ngày. Đề xuất: giữ, đúng US-01.
- Bấm Backup ngay cũng tính là một bản trong 7 bản, nên bấm nhiều lần một ngày thì các bản cũ hơn bị đẩy ra. Đề xuất: giữ cho đơn giản.
- File gốc đã hỏng sẵn trong Thư viện thì vẫn tính là backup thành công, kèm số file thiếu. Đề xuất: giữ, để một file hỏng không chặn cả bản backup.
- Chép cả thư mục `.giu-lai` trong `drafts/`. Đề xuất: giữ, vì đó là file người dùng tự lưu.
- Khôi phục một bản cũ hơn 30 ngày thì thứ đã quá hạn trong Thùng rác của bản đó bị xóa hẳn ngay khi mở. Đề xuất: giữ, vẫn còn trong bản backup.
