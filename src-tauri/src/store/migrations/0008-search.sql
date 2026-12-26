-- Mô-đun search (ticket 21): chỉ mục chữ của mọi bản file, để tìm không dấu (US-24).
-- `fold` là hàm bỏ dấu của app, đăng ký lúc mở database (store/mod.rs). Từ khóa cũng qua đúng hàm đó.
-- Chỉ mục không giữ chữ gốc: đoạn trích lấy từ doc_texts, `rowid` là `doc_texts.id`.

CREATE VIRTUAL TABLE search_fts USING fts5 (
  body_norm, content = '', contentless_delete = 1, tokenize = 'unicode61 remove_diacritics 0'
);
INSERT INTO search_fts (rowid, body_norm) SELECT id, fold(body) FROM doc_texts;

-- Trigger giữ chỉ mục đúng với doc_texts, kể cả khi dòng bị xóa theo bản file.
CREATE TRIGGER doc_texts_added AFTER INSERT ON doc_texts BEGIN
  INSERT INTO search_fts (rowid, body_norm) VALUES (new.id, fold(new.body));
END;
CREATE TRIGGER doc_texts_removed AFTER DELETE ON doc_texts BEGIN
  DELETE FROM search_fts WHERE rowid = old.id;
END;
