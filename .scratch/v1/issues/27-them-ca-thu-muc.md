# 27. Thêm cả thư mục một lần

Status: DONE (2026-12-27)
Blocked by: 10

Story: US-47. Người dùng giao 27/12/2026 ("Làm tất cả lần lượt").

## Việc

- Command `folder_scan`: xem thư mục có những file nào thêm được, thư mục nào thành Mục nào.
- Kéo thư mục vào màn hình chính hoặc vào Sách, và nút Thêm cả thư mục.
- Hộp xem trước, rồi thêm từng file bằng đường có sẵn của US-09.
- Logo trong app theo icon mới.

## Comments

**2026-12-27, tự chốt theo đề xuất:**

- Mục không chứa Mục con (US-08), nên thư mục lồng nhau thành Mục riêng tên "Bài 2 / Thêm", đứng ngay sau Mục của thư mục cha.
- Giới hạn 2000 file cho một thư mục, không dùng giới hạn 100 file của Thêm file: giới hạn đó để tránh kéo nhầm, còn ở đây đã có hộp xem trước.
- Kéo thư mục vào Sách đang mở luôn thêm Mục mới, kể cả khi thả trúng một Mục hay đã có Mục cùng tên. File trùng vẫn được hỏi như US-11.
- Mỗi lần một thư mục. Kéo thư mục chung với file khác thì file vẫn được thêm, thư mục bị từ chối và ghi lý do.
- Mục mà mọi file đều lỗi thì vẫn còn, là Mục trống.

**2026-12-27, đã làm.** Kèm sửa một lỗi có từ trước: file thêm xong ghi "Đã thêm.null" dưới tên khi không có gì để báo thêm.

Đã kiểm: Vitest, `cargo test --lib`, clippy, typecheck, và `scripts/thu-thu-muc.mjs` trên app thật (thư mục có PDF, Markdown, Text, SVG, thư mục lồng nhau, file .exe, thư mục .git). Chưa thử được bằng máy: kéo thư mục từ File Explorer, và hộp chọn thư mục của Windows.
