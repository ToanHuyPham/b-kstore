//! Câu SQL của Bookmark.

use rusqlite::{Connection, OptionalExtension, Row, params};

use super::reader::Position;

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, PartialEq)]
pub struct BookmarkRow {
    pub id: i64,
    pub document_id: i64,
    /// Loại file lúc đánh dấu.
    pub kind: String,
    pub position: Position,
    /// Đoạn chữ từ chỗ đánh dấu trở đi, để dò lại khi đổi bản file.
    pub quote: String,
    pub note: String,
    pub is_lost: bool,
    pub created_at: String,
}

const COLUMNS: &str = "id, document_id, kind, page_no, ratio, time_ms, char_offset, quote, note, is_lost, created_at";

fn row(r: &Row<'_>) -> rusqlite::Result<BookmarkRow> {
    Ok(BookmarkRow {
        id: r.get(0)?,
        document_id: r.get(1)?,
        kind: r.get(2)?,
        position: Position { page_no: r.get(3)?, ratio: r.get(4)?, time_ms: r.get(5)?, char_offset: r.get(6)? },
        quote: r.get(7)?,
        note: r.get(8)?,
        is_lost: r.get(9)?,
        created_at: r.get(10)?,
    })
}

/// Bookmark của Tài liệu từ đầu tới cuối, bản không còn đúng vị trí nằm cuối. Word có cả hai chế độ xem thì
/// Bookmark ở Dễ đọc (`char_offset`) đứng trước Bookmark ở Đúng bố cục (`page_no`).
pub fn of_document(c: &Connection, document_id: i64) -> rusqlite::Result<Vec<BookmarkRow>> {
    let mut stmt = c.prepare(&format!(
        "SELECT {COLUMNS} FROM bookmarks WHERE document_id = ?1
         ORDER BY is_lost, page_no, ratio, time_ms, char_offset, id"
    ))?;
    stmt.query_map([document_id], row)?.collect()
}

pub fn find(c: &Connection, id: i64) -> rusqlite::Result<Option<BookmarkRow>> {
    c.query_row(&format!("SELECT {COLUMNS} FROM bookmarks WHERE id = ?1"), [id], row).optional()
}

/// Thêm Bookmark mới. Trả về `id`.
pub fn insert(c: &Connection, document_id: i64, kind: &str, p: Position, quote: &str) -> rusqlite::Result<i64> {
    c.query_row(
        &format!(
            "INSERT INTO bookmarks (document_id, kind, page_no, ratio, time_ms, char_offset, quote, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, {NOW}) RETURNING id"
        ),
        params![document_id, kind, p.page_no, p.ratio, p.time_ms, p.char_offset, quote],
        |r| r.get(0),
    )
}

/// Đặt lại nguyên Bookmark vừa xóa.
pub fn put_back(c: &Connection, b: &BookmarkRow) -> rusqlite::Result<()> {
    let p = b.position;
    c.execute(
        &format!("INSERT INTO bookmarks ({COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"),
        params![
            b.id, b.document_id, b.kind, p.page_no, p.ratio, p.time_ms, p.char_offset, b.quote, b.note, b.is_lost,
            b.created_at
        ],
    )?;
    Ok(())
}

pub fn set_note(c: &Connection, id: i64, note: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE bookmarks SET note = ?2 WHERE id = ?1", params![id, note])?;
    Ok(())
}

/// Kết quả dò lại sau khi đổi bản file. `char_offset` chỉ có nghĩa với loại đọc theo chữ.
pub fn set_place(c: &Connection, id: i64, char_offset: Option<i64>, is_lost: bool) -> rusqlite::Result<()> {
    c.execute("UPDATE bookmarks SET char_offset = ?2, is_lost = ?3 WHERE id = ?1", params![id, char_offset, is_lost])?;
    Ok(())
}

pub fn delete(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM bookmarks WHERE id = ?1", [id])?;
    Ok(())
}
