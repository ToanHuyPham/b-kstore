-- Mô-đun backup (ticket 25).

CREATE TABLE backups (
  id            INTEGER PRIMARY KEY,
  -- Thư mục backup lúc đó.
  folder        TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('running', 'ok', 'failed')),
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  files_copied  INTEGER NOT NULL DEFAULT 0,
  bytes_copied  INTEGER NOT NULL DEFAULT 0,
  -- File trong Thư viện bị mất hay hỏng từ trước nên bản backup cũng không có.
  files_missing INTEGER NOT NULL DEFAULT 0,
  error_code    TEXT
);
-- Không có hai lần backup cùng lúc.
CREATE UNIQUE INDEX backups_running ON backups (status) WHERE status = 'running';

-- Lúc tạo Thư viện, để đếm 7 ngày chưa backup (US-34). Thư viện có từ trước thì lấy ngày của Sách đầu tiên.
INSERT OR IGNORE INTO settings (key, value)
  SELECT 'created_at', json_quote(coalesce(min(created_at), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))) FROM books;
