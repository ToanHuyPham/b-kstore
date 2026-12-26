-- Mô-đun reader (ticket 29): Nét bút vẽ lên Trang.
-- `points` là "x y x y …", đơn vị là một phần mười nghìn bề ngang Trang cho cả hai chiều, nên phóng to vẫn đúng chỗ.
-- `kind` và AUTOINCREMENT như bảng bookmarks. Bề dày nét theo `color`, nằm trong mã giao diện.

CREATE TABLE strokes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  page_no     INTEGER NOT NULL CHECK (page_no >= 1),
  color       TEXT NOT NULL CHECK (color IN ('black', 'red', 'blue', 'green', 'marker')),
  points      TEXT NOT NULL CHECK (length(points) > 0),
  created_at  TEXT NOT NULL
);
CREATE INDEX strokes_document ON strokes (document_id);
