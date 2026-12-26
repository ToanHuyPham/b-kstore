//! Câu SQL của việc đọc chữ trong ảnh.

use rusqlite::{Connection, OptionalExtension, params};

/// Các Trang chưa có chữ và chưa đọc ảnh, từ Trang đầu. `pages` là số Trang của bản.
pub fn pending(c: &Connection, revision_id: i64, pages: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = c.prepare(
        "WITH RECURSIVE page (n) AS (SELECT 1 WHERE ?2 >= 1 UNION ALL SELECT n + 1 FROM page WHERE n < ?2)
         SELECT n FROM page
         WHERE n NOT IN (SELECT page_no FROM doc_texts WHERE revision_id = ?1 AND page_no IS NOT NULL)
           AND n NOT IN (SELECT page_no FROM ocr_pages WHERE revision_id = ?1)
         ORDER BY n",
    )?;
    stmt.query_map([revision_id, pages], |r| r.get(0))?.collect()
}

/// Ghi Trang đã đọc xong. `false` là Trang này có từ trước.
pub fn mark(c: &Connection, revision_id: i64, page_no: i64) -> rusqlite::Result<bool> {
    Ok(c.execute("INSERT OR IGNORE INTO ocr_pages (revision_id, page_no) VALUES (?1, ?2)", [revision_id, page_no])? > 0)
}

/// Thêm chữ của một Trang vào sau các Trang đã có, và bản này từ giờ tìm được bên trong.
pub fn add_text(c: &Connection, revision_id: i64, page_no: i64, body: &str) -> rusqlite::Result<()> {
    let last: Option<i64> =
        c.query_row("SELECT max(seq) FROM doc_texts WHERE revision_id = ?1", [revision_id], |r| r.get(0)).optional()?.flatten();
    c.execute(
        "INSERT INTO doc_texts (revision_id, seq, page_no, char_start, body) VALUES (?1, ?2, ?3, 0, ?4)",
        params![revision_id, last.unwrap_or(0) + 1, page_no, body],
    )?;
    c.execute("UPDATE revisions SET has_text = 1 WHERE id = ?1", [revision_id])?;
    Ok(())
}
