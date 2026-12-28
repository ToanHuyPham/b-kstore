-- Mô-đun reader (ticket 40): Ảnh dán, là ảnh đặt tự do lên Trang hay lên chữ.
-- Ảnh dán là một dòng của `strokes` có `picture`: chỗ bám giống Nét bút, `points` là "trái trên phải dưới" của ảnh.
-- File ảnh nằm trong originals/ như File gốc. Dòng `pictures` giữ cho file đó không bị xóa khi vừa bỏ ảnh, để Hoàn tác được.
-- Lần mở app sau thì ảnh không còn Tài liệu hay bản nháp nào dùng mới bị dọn.

CREATE TABLE pictures (
  hash       TEXT PRIMARY KEY REFERENCES blobs (hash),
  created_at TEXT NOT NULL
);
ALTER TABLE strokes ADD COLUMN picture TEXT REFERENCES pictures (hash);
