-- Mô-đun import (ticket 10): các bản file của Tài liệu và chữ bên trong để tìm.
-- Chỉ mục tìm kiếm search_fts dựng từ doc_texts ở ticket tìm kiếm.

CREATE TABLE revisions (
  id             INTEGER PRIMARY KEY,
  document_id    INTEGER NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  blob_hash      TEXT NOT NULL REFERENCES blobs (hash),
  file_name      TEXT NOT NULL,
  kind           TEXT NOT NULL
                 CHECK (kind IN ('pdf', 'word', 'sheet', 'slide', 'md', 'html', 'txt', 'epub', 'image', 'audio', 'video')),
  origin         TEXT NOT NULL CHECK (origin IN ('import', 'written', 'edited', 'office')),
  has_layout     INTEGER NOT NULL DEFAULT 0,
  duration_ms    INTEGER,
  is_zip         INTEGER NOT NULL DEFAULT 0,
  page_count     INTEGER,
  has_text       INTEGER NOT NULL,
  had_script     INTEGER NOT NULL DEFAULT 0,
  missing_images TEXT NOT NULL DEFAULT '[]',
  trash_id       INTEGER REFERENCES trash_items (id),
  created_at     TEXT NOT NULL
);
-- Mỗi Tài liệu chỉ có một bản đang dùng.
CREATE UNIQUE INDEX revisions_current ON revisions (document_id) WHERE trash_id IS NULL;
-- Tìm file trùng.
CREATE INDEX revisions_blob ON revisions (blob_hash);

CREATE TABLE doc_texts (
  id          INTEGER PRIMARY KEY,
  revision_id INTEGER NOT NULL REFERENCES revisions (id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  page_no     INTEGER,
  char_start  INTEGER NOT NULL,
  body        TEXT NOT NULL,
  UNIQUE (revision_id, seq)
);
