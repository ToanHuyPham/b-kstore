-- Mô-đun edit (ticket 17): lần sửa đang mở, trong app hoặc bằng Office.
-- Xong hoặc bỏ thì xóa dòng. Còn dòng lúc mở app nghĩa là lần trước tắt giữa chừng (US-39).

CREATE TABLE edit_sessions (
  id               TEXT PRIMARY KEY,
  document_id      INTEGER NOT NULL UNIQUE REFERENCES documents (id) ON DELETE CASCADE,
  kind             TEXT NOT NULL CHECK (kind IN ('app', 'office')),
  base_revision_id INTEGER NOT NULL REFERENCES revisions (id),
  -- 1 là Bài viết chưa bấm Xong lần nào: bản trước chỉ là file trống, không thành Bản cũ.
  is_new           INTEGER NOT NULL DEFAULT 0,
  title            TEXT NOT NULL,
  -- NULL là chưa sửa chữ nào so với bản trước.
  body             TEXT,
  last_hash        TEXT,
  started_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX edit_sessions_base ON edit_sessions (base_revision_id);
