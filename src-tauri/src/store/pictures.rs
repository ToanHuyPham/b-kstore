//! Câu SQL của Ảnh dán.

use rusqlite::{Connection, params};

/// Ghi nhận một ảnh đã có dòng `blobs`. Đã có thì thôi.
pub fn insert(c: &Connection, hash: &str) -> rusqlite::Result<()> {
    c.execute(
        "INSERT OR IGNORE INTO pictures (hash, created_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        [hash],
    )?;
    Ok(())
}

pub fn exists(c: &Connection, hash: &str) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM pictures WHERE hash = ?1)", [hash], |r| r.get(0))
}

/// Bỏ các ảnh không còn Tài liệu nào dùng, kể cả Tài liệu trong Thùng rác, và không nằm trong bản nháp nào. Trả về mã băm.
pub fn delete_unused(c: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = c.prepare(
        "DELETE FROM pictures WHERE NOT EXISTS (SELECT 1 FROM strokes WHERE picture = hash)
           AND NOT EXISTS (SELECT 1 FROM edit_sessions e WHERE instr(e.strokes, hash) > 0) RETURNING hash",
    )?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

/// Tên các Tài liệu có Ảnh dán này.
pub fn documents_with(c: &Connection, hash: &str) -> rusqlite::Result<Vec<String>> {
    c.prepare("SELECT DISTINCT d.title FROM strokes s JOIN documents d ON d.id = s.document_id WHERE s.picture = ?1 ORDER BY d.id")?
        .query_map(params![hash], |r| r.get(0))?
        .collect()
}
