# 21. Tìm theo tên và nội dung

Status: ready-for-agent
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
