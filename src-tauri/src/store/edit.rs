//! Câu SQL của Viết mới, Sửa và bản nháp.

use rusqlite::{Connection, OptionalExtension, Row, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Một lần sửa đang mở.
#[derive(Debug, Clone)]
pub struct SessionRow {
    pub id: String,
    pub document_id: i64,
    pub base_revision_id: i64,
    /// Bài viết chưa bấm Xong lần nào.
    pub is_new: bool,
    pub title: String,
    /// `None` là chưa sửa chữ nào.
    pub body: Option<String>,
    pub updated_at: String,
    /// JSON các Nét bút trên chữ. `None` là chưa vẽ, chưa tẩy gì.
    pub strokes: Option<String>,
}

const COLUMNS: &str = "e.id, e.document_id, e.base_revision_id, e.is_new, e.title, e.body, e.updated_at, e.strokes";

fn session_row(r: &Row<'_>) -> rusqlite::Result<SessionRow> {
    Ok(SessionRow {
        id: r.get(0)?,
        document_id: r.get(1)?,
        base_revision_id: r.get(2)?,
        is_new: r.get(3)?,
        title: r.get(4)?,
        body: r.get(5)?,
        updated_at: r.get(6)?,
        strokes: r.get(7)?,
    })
}

/// Lần sửa trong app có mã `id`.
pub fn session(c: &Connection, id: &str) -> rusqlite::Result<Option<SessionRow>> {
    let sql = format!("SELECT {COLUMNS} FROM edit_sessions e WHERE e.id = ?1 AND e.kind = 'app'");
    c.query_row(&sql, [id], session_row).optional()
}

/// Lần sửa trong app đang mở của một Tài liệu.
pub fn session_of(c: &Connection, document_id: i64) -> rusqlite::Result<Option<SessionRow>> {
    let sql = format!("SELECT {COLUMNS} FROM edit_sessions e WHERE e.document_id = ?1 AND e.kind = 'app'");
    c.query_row(&sql, [document_id], session_row).optional()
}

/// Các bài đang viết dở của Tài liệu không nằm trong Thùng rác, kèm `book_id`. Mới nhất đứng trước.
pub fn open_sessions(c: &Connection) -> rusqlite::Result<Vec<(i64, SessionRow)>> {
    let mut stmt = c.prepare(&format!(
        "SELECT {COLUMNS}, b.id FROM edit_sessions e JOIN documents d ON d.id = e.document_id
         JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
         WHERE e.kind = 'app' AND d.trash_id IS NULL AND s.trash_id IS NULL AND b.trash_id IS NULL
         ORDER BY e.updated_at DESC, e.id"
    ))?;
    stmt.query_map([], |r| Ok((r.get(8)?, session_row(r)?)))?.collect()
}

/// Các lần sửa trong app chưa đổi gì: chữ và nét còn nguyên, tên vẫn như của Tài liệu (Bài viết mới thì tên còn trống).
pub fn untouched_sessions(c: &Connection) -> rusqlite::Result<Vec<SessionRow>> {
    let mut stmt = c.prepare(&format!(
        "SELECT {COLUMNS} FROM edit_sessions e JOIN documents d ON d.id = e.document_id
         WHERE e.kind = 'app' AND e.body IS NULL AND e.strokes IS NULL AND e.title = iif(e.is_new, '', d.title)"
    ))?;
    stmt.query_map([], session_row)?.collect()
}

pub fn insert_session(
    c: &Connection,
    id: &str,
    document_id: i64,
    base_revision_id: i64,
    is_new: bool,
    title: &str,
) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "INSERT INTO edit_sessions (id, document_id, kind, base_revision_id, is_new, title, started_at, updated_at)
             VALUES (?1, ?2, 'app', ?3, ?4, ?5, {NOW}, {NOW})"
        ),
        params![id, document_id, base_revision_id, is_new, title],
    )?;
    Ok(())
}

/// Ghi bản nháp, trả về giờ ghi. `None` khi lần sửa này đã đóng.
pub fn save_draft(c: &Connection, id: &str, title: &str, body: Option<&str>) -> rusqlite::Result<Option<String>> {
    c.query_row(
        &format!("UPDATE edit_sessions SET title = ?2, body = ?3, updated_at = {NOW} WHERE id = ?1 AND kind = 'app' RETURNING updated_at"),
        params![id, title, body],
        |r| r.get(0),
    )
    .optional()
}

/// Ghi các nét của bản nháp. Trả về `false` khi lần sửa này đã đóng.
pub fn save_strokes(c: &Connection, id: &str, strokes: Option<&str>) -> rusqlite::Result<bool> {
    let sql = "UPDATE edit_sessions SET strokes = ?2 WHERE id = ?1 AND kind = 'app'";
    Ok(c.execute(sql, params![id, strokes])? > 0)
}

/// Một lần sửa bằng Office đang mở.
#[derive(Debug, Clone)]
pub struct OfficeRow {
    pub id: String,
    pub document_id: i64,
    pub base_revision_id: i64,
    /// Mã băm bản làm việc lần lấy gần nhất.
    pub last_hash: String,
    /// Tên file của bản đang dùng.
    pub file_name: String,
}

const OFFICE: &str = "SELECT e.id, e.document_id, e.base_revision_id, e.last_hash, v.file_name FROM edit_sessions e
     JOIN revisions v ON v.document_id = e.document_id AND v.trash_id IS NULL WHERE e.kind = 'office'";

fn office_row(r: &Row<'_>) -> rusqlite::Result<OfficeRow> {
    Ok(OfficeRow { id: r.get(0)?, document_id: r.get(1)?, base_revision_id: r.get(2)?, last_hash: r.get(3)?, file_name: r.get(4)? })
}

/// Mọi lần sửa bằng Office đang mở.
pub fn office_sessions(c: &Connection) -> rusqlite::Result<Vec<OfficeRow>> {
    c.prepare_cached(OFFICE)?.query_map([], office_row)?.collect()
}

/// Lần sửa bằng Office đang mở của một Tài liệu.
pub fn office_session_of(c: &Connection, document_id: i64) -> rusqlite::Result<Option<OfficeRow>> {
    c.query_row(&format!("{OFFICE} AND e.document_id = ?1"), [document_id], office_row).optional()
}

/// Mở lần sửa bằng Office. Đã mở rồi thì chỉ đặt lại mã băm, vì bản làm việc vừa được chép lại.
pub fn put_office_session(
    c: &Connection,
    id: &str,
    document_id: i64,
    base_revision_id: i64,
    title: &str,
    hash: &str,
) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "INSERT INTO edit_sessions (id, document_id, kind, base_revision_id, title, last_hash, started_at, updated_at)
             VALUES (?1, ?2, 'office', ?3, ?4, ?5, {NOW}, {NOW})
             ON CONFLICT (id) DO UPDATE SET last_hash = excluded.last_hash, updated_at = excluded.updated_at"
        ),
        params![id, document_id, base_revision_id, title, hash],
    )?;
    Ok(())
}

/// Vừa lấy về bản có mã băm `hash`.
pub fn set_last_hash(c: &Connection, id: &str, hash: &str) -> rusqlite::Result<()> {
    c.execute(&format!("UPDATE edit_sessions SET last_hash = ?2, updated_at = {NOW} WHERE id = ?1"), [id, hash])?;
    Ok(())
}

pub fn delete_session(c: &Connection, id: &str) -> rusqlite::Result<()> {
    c.execute("DELETE FROM edit_sessions WHERE id = ?1", [id])?;
    Ok(())
}

/// Mã của mọi lần sửa, cũng là tên thư mục trong `drafts/`.
pub fn all_session_ids(c: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = c.prepare("SELECT id FROM edit_sessions")?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

/// Mục và vị trí của một Tài liệu.
pub fn place(c: &Connection, document_id: i64) -> rusqlite::Result<Option<(i64, i64)>> {
    c.query_row("SELECT section_id, position FROM documents WHERE id = ?1", [document_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
}

/// Dời Tài liệu `id` lên ngay sau vị trí `after` trong Mục của nó.
pub fn move_after(c: &Connection, id: i64, section_id: i64, after: i64) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE documents SET position = position + 1 WHERE section_id = ?1 AND position > ?2 AND id <> ?3",
        params![section_id, after, id],
    )?;
    c.execute("UPDATE documents SET position = ?2 WHERE id = ?1", [id, after + 1])?;
    Ok(())
}

pub fn set_title(c: &Connection, document_id: i64, title: &str, title_norm: &str) -> rusqlite::Result<()> {
    c.execute(
        &format!("UPDATE documents SET title = ?2, title_norm = ?3, updated_at = {NOW} WHERE id = ?1"),
        params![document_id, title, title_norm],
    )?;
    Ok(())
}

/// Đổi tên trong bản nháp theo tên mới của Tài liệu, nếu ở đó còn là tên cũ hoặc chưa đặt tên.
pub fn rename_draft(c: &Connection, document_id: i64, old: &str, new: &str) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE edit_sessions SET title = ?3 WHERE document_id = ?1 AND (title = ?2 OR is_new AND title = '')",
        params![document_id, old, new],
    )?;
    Ok(())
}

/// Xóa thật Tài liệu, không qua Thùng rác. Chỉ dùng cho Bài viết mới chưa bấm Xong.
pub fn delete_document(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM documents WHERE id = ?1", [id])?;
    Ok(())
}

pub fn delete_revision(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM revisions WHERE id = ?1", [id])?;
    Ok(())
}
