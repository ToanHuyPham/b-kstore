-- Mô-đun books (ticket 09): Sách, Mục, Nhãn, Tài liệu.
-- Kèm ba bảng của mô-đun khác mà Sách cần ngay từ bây giờ:
--   blobs: ảnh bìa là file nằm trong originals/ (US-06);
--   trash_items: Xóa Mục đưa Mục vào Thùng rác (US-08);
--   reading_states: số Tài liệu đã đọc và cách xếp Mới đọc gần đây (US-04).
-- Giờ ghi dạng ISO 8601 theo UTC, ví dụ 2026-12-25T08:30:00.123Z.

CREATE TABLE blobs (
  hash       TEXT PRIMARY KEY CHECK (length(hash) = 64),
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE trash_items (
  id             INTEGER PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('book', 'section', 'document', 'revision')),
  label          TEXT NOT NULL,
  place          TEXT NOT NULL,
  document_count INTEGER NOT NULL,
  deleted_at     TEXT NOT NULL,
  expires_at     TEXT NOT NULL CHECK (expires_at > deleted_at)
);
CREATE INDEX trash_items_expires ON trash_items (expires_at);

CREATE TABLE books (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  title_norm  TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  cover_hash  TEXT REFERENCES blobs (hash),
  cover_color TEXT NOT NULL,
  trash_id    INTEGER REFERENCES trash_items (id),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX books_trash ON books (trash_id);
CREATE INDEX books_cover ON books (cover_hash);

CREATE TABLE tags (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  name_key TEXT NOT NULL UNIQUE
);

CREATE TABLE book_tags (
  book_id INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  PRIMARY KEY (book_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX book_tags_tag ON book_tags (tag_id);

CREATE TABLE sections (
  id         INTEGER PRIMARY KEY,
  book_id    INTEGER NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  title_norm TEXT NOT NULL,
  position   INTEGER NOT NULL,
  trash_id   INTEGER REFERENCES trash_items (id),
  created_at TEXT NOT NULL
);
CREATE INDEX sections_book ON sections (book_id, position);

CREATE TABLE documents (
  id         INTEGER PRIMARY KEY,
  section_id INTEGER NOT NULL REFERENCES sections (id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  title_norm TEXT NOT NULL,
  position   INTEGER NOT NULL,
  trash_id   INTEGER REFERENCES trash_items (id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX documents_section ON documents (section_id, position);
CREATE INDEX documents_trash ON documents (trash_id);

CREATE TABLE reading_states (
  document_id  INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
  page_no      INTEGER,
  ratio        REAL CHECK (ratio BETWEEN 0 AND 1),
  time_ms      INTEGER,
  view_mode    TEXT CHECK (view_mode IN ('flow', 'layout')),
  char_offset  INTEGER,
  last_read_at TEXT,
  finished_at  TEXT
);
CREATE INDEX reading_states_last_read ON reading_states (last_read_at);
