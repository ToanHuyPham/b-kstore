-- Mô-đun reader (ticket 28): Đoạn tô.
-- Chỗ của Đoạn tô là chữ `quote` nằm gần `page_no` + `ratio` (Trang) hoặc gần `char_offset` (chữ), không lưu tọa độ,
-- nên phóng to, đổi cỡ chữ hay chèn chữ ở phía trước đều không làm lệch. `kind` và AUTOINCREMENT như bảng bookmarks.

CREATE TABLE highlights (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  page_no     INTEGER,
  ratio       REAL CHECK (ratio BETWEEN 0 AND 1),
  char_offset INTEGER,
  quote       TEXT NOT NULL CHECK (length(quote) BETWEEN 1 AND 5000),
  color       TEXT NOT NULL CHECK (color IN ('yellow', 'green', 'blue', 'pink')),
  note        TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  is_lost     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  CHECK ((page_no IS NULL) <> (char_offset IS NULL))
);
CREATE INDEX highlights_document ON highlights (document_id);
