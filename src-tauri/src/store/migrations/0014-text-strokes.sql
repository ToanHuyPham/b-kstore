-- Mô-đun reader (ticket 33): Nét bút trên Tài liệu đọc theo chữ.
-- Nét trên Trang giữ như cũ: có `page_no`. Nét trên chữ có `char_offset`: nó bám vào đoạn chữ `quote` gần ký tự đó, `points`
-- tính từ góc trên bên trái chữ đầu của đoạn, 220 đơn vị là một cỡ chữ, nên đổi cỡ chữ hay bề rộng cửa sổ thì nét đi theo chữ.
-- Nét trên ảnh thì `quote` là địa chỉ ảnh, `points` tính từ góc ảnh, `image_width` là bề ngang ảnh lúc vẽ.
-- Dựng lại bảng vì `page_no` trước đây không được trống.

CREATE TABLE strokes_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  page_no     INTEGER CHECK (page_no >= 1),
  char_offset INTEGER CHECK (char_offset >= 0),
  quote       TEXT,
  image_width INTEGER CHECK (image_width >= 1),
  color       TEXT NOT NULL CHECK (color IN ('black', 'red', 'blue', 'green', 'marker')),
  points      TEXT NOT NULL CHECK (length(points) > 0),
  created_at  TEXT NOT NULL,
  CHECK ((page_no IS NULL) <> (char_offset IS NULL)),
  CHECK ((quote IS NULL) = (char_offset IS NULL)),
  CHECK (image_width IS NULL OR char_offset IS NOT NULL)
);
INSERT INTO strokes_new (id, document_id, kind, page_no, color, points, created_at)
  SELECT id, document_id, kind, page_no, color, points, created_at FROM strokes;
DROP TABLE strokes;
ALTER TABLE strokes_new RENAME TO strokes;
CREATE INDEX strokes_document ON strokes (document_id);
