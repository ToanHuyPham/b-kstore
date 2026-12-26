//! Câu SQL của Nét bút.

use rusqlite::{Connection, OptionalExtension, params};

#[derive(Debug, Clone, PartialEq)]
pub struct StrokeRow {
    pub id: i64,
    pub page_no: i64,
    pub color: String,
    /// "x y x y …".
    pub points: String,
}

/// Các Nét bút vẽ lúc Tài liệu là loại file `kind`, theo thứ tự vẽ.
pub fn of_document(c: &Connection, document_id: i64, kind: &str) -> rusqlite::Result<Vec<StrokeRow>> {
    let mut stmt =
        c.prepare("SELECT id, page_no, color, points FROM strokes WHERE document_id = ?1 AND kind = ?2 ORDER BY id")?;
    stmt.query_map(params![document_id, kind], |r| {
        Ok(StrokeRow { id: r.get(0)?, page_no: r.get(1)?, color: r.get(2)?, points: r.get(3)? })
    })?
    .collect()
}

/// Thêm Nét bút mới. Trả về `id`.
pub fn insert(c: &Connection, document_id: i64, kind: &str, page_no: i64, color: &str, points: &str) -> rusqlite::Result<i64> {
    c.query_row(
        "INSERT INTO strokes (document_id, kind, page_no, color, points, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) RETURNING id",
        params![document_id, kind, page_no, color, points],
        |r| r.get(0),
    )
}

/// Tài liệu có Nét bút này.
pub fn document_of(c: &Connection, id: i64) -> rusqlite::Result<Option<i64>> {
    c.query_row("SELECT document_id FROM strokes WHERE id = ?1", [id], |r| r.get(0)).optional()
}

pub fn delete(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM strokes WHERE id = ?1", [id])?;
    Ok(())
}
