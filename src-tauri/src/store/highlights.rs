//! Câu SQL của Đoạn tô.

use rusqlite::{Connection, OptionalExtension, Row, params};

use super::reader::Position;

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, PartialEq)]
pub struct HighlightRow {
    pub id: i64,
    pub document_id: i64,
    /// Loại file lúc tô.
    pub kind: String,
    /// Trang, hoặc ký tự. Không có `time_ms`.
    pub position: Position,
    /// Chữ được tô.
    pub quote: String,
    pub color: String,
    pub note: String,
    pub is_lost: bool,
    pub created_at: String,
}

const COLUMNS: &str = "id, document_id, kind, page_no, ratio, char_offset, quote, color, note, is_lost, created_at";
/// Từ đầu tới cuối Tài liệu, như Bookmark.
const ORDER: &str = "is_lost, page_no, ratio, char_offset, id";

fn row(r: &Row<'_>) -> rusqlite::Result<HighlightRow> {
    Ok(HighlightRow {
        id: r.get(0)?,
        document_id: r.get(1)?,
        kind: r.get(2)?,
        position: Position { page_no: r.get(3)?, ratio: r.get(4)?, time_ms: None, char_offset: r.get(5)? },
        quote: r.get(6)?,
        color: r.get(7)?,
        note: r.get(8)?,
        is_lost: r.get(9)?,
        created_at: r.get(10)?,
    })
}

pub fn of_document(c: &Connection, document_id: i64) -> rusqlite::Result<Vec<HighlightRow>> {
    let mut stmt = c.prepare(&format!("SELECT {COLUMNS} FROM highlights WHERE document_id = ?1 ORDER BY {ORDER}"))?;
    stmt.query_map([document_id], row)?.collect()
}

pub fn find(c: &Connection, id: i64) -> rusqlite::Result<Option<HighlightRow>> {
    c.query_row(&format!("SELECT {COLUMNS} FROM highlights WHERE id = ?1"), [id], row).optional()
}

/// Thêm Đoạn tô mới. Trả về `id`.
pub fn insert(c: &Connection, document_id: i64, kind: &str, p: Position, quote: &str, color: &str) -> rusqlite::Result<i64> {
    c.query_row(
        &format!(
            "INSERT INTO highlights (document_id, kind, page_no, ratio, char_offset, quote, color, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, {NOW}) RETURNING id"
        ),
        params![document_id, kind, p.page_no, p.ratio, p.char_offset, quote, color],
        |r| r.get(0),
    )
}

/// Đặt lại nguyên Đoạn tô vừa xóa.
pub fn put_back(c: &Connection, h: &HighlightRow) -> rusqlite::Result<()> {
    let p = h.position;
    c.execute(
        &format!("INSERT INTO highlights ({COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"),
        params![
            h.id, h.document_id, h.kind, p.page_no, p.ratio, p.char_offset, h.quote, h.color, h.note, h.is_lost,
            h.created_at
        ],
    )?;
    Ok(())
}

/// Đổi màu, ghi chú. `None` là giữ nguyên.
pub fn update(c: &Connection, id: i64, color: Option<&str>, note: Option<&str>) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE highlights SET color = coalesce(?2, color), note = coalesce(?3, note) WHERE id = ?1",
        params![id, color, note],
    )?;
    Ok(())
}

/// Kết quả dò lại sau khi đổi bản file.
pub fn set_place(c: &Connection, id: i64, p: Position, is_lost: bool) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE highlights SET page_no = ?2, char_offset = ?3, is_lost = ?4 WHERE id = ?1",
        params![id, p.page_no, p.char_offset, is_lost],
    )?;
    Ok(())
}

pub fn delete(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM highlights WHERE id = ?1", [id])?;
    Ok(())
}
