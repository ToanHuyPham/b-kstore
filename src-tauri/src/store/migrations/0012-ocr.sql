-- Mô-đun reader (ticket 30): Trang PDF chỉ có ảnh mà app đã đọc chữ. Có dòng ở đây nghĩa là đã đọc xong Trang đó,
-- kể cả khi không thấy chữ nào, nên dừng giữa chừng rồi làm tiếp được. Chữ đọc được nằm trong doc_texts.

CREATE TABLE ocr_pages (
  revision_id INTEGER NOT NULL REFERENCES revisions (id) ON DELETE CASCADE,
  page_no     INTEGER NOT NULL,
  PRIMARY KEY (revision_id, page_no)
) WITHOUT ROWID;
