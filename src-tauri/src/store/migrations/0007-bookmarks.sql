-- Mô-đun reader (ticket 20): Bookmark.
-- Vị trí dùng cột nào tùy loại Tài liệu, giống reading_states. `kind` là loại file lúc đánh dấu: đổi sang loại khác
-- thì vị trí cũ vô nghĩa, dùng lại bản cũ cùng loại thì vị trí lại đúng.
-- AUTOINCREMENT để `id` vừa xóa không bị dòng khác dùng lại, Hoàn tác mới đặt lại được.

CREATE TABLE bookmarks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  page_no     INTEGER,
  ratio       REAL CHECK (ratio BETWEEN 0 AND 1),
  time_ms     INTEGER,
  char_offset INTEGER,
  quote       TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  is_lost     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);
CREATE INDEX bookmarks_document ON bookmarks (document_id);
