//! Câu SQL của màn hình Đọc: Tài liệu đang mở, Chỗ đang đọc, Trạng thái đọc.

use rusqlite::{Connection, OptionalExtension, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Vị trí trong Tài liệu. Loại nào dùng cột nào: xem bảng `reading_states` của spec.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Position {
    pub page_no: Option<i64>,
    pub ratio: Option<f64>,
    pub time_ms: Option<i64>,
    pub char_offset: Option<i64>,
}

/// Một Tài liệu cùng bản đang dùng, chỗ nằm và Chỗ đang đọc của nó.
#[derive(Debug, Clone)]
pub struct OpenRow {
    pub title: String,
    /// Tài liệu, Mục hoặc Sách chứa nó đang ở trong Thùng rác.
    pub in_trash: bool,
    pub section_title: String,
    pub book_id: i64,
    pub book_title: String,
    pub revision_id: i64,
    pub kind: String,
    pub file_name: String,
    pub page_count: Option<i64>,
    pub blob_hash: String,
    /// Tài liệu là .zip gồm bài và ảnh.
    pub is_zip: bool,
    /// Lúc thêm vào, file có dấu "tải từ mạng".
    pub from_web: bool,
    pub size_bytes: u64,
    pub added_at: String,
    pub had_script: bool,
    /// Có bản PDF do Office tạo.
    pub has_layout: bool,
    /// Chế độ xem đã chọn: `flow` hoặc `layout`.
    pub view_mode: Option<String>,
    pub position: Position,
}

/// Tài liệu `id` và bản đang dùng, hoặc bản `revision` của nó khi có, kể cả Bản cũ. `None` khi không có.
pub fn open_row(c: &Connection, id: i64, revision: Option<i64>) -> rusqlite::Result<Option<OpenRow>> {
    c.query_row(
        "SELECT d.title, d.trash_id IS NOT NULL OR s.trash_id IS NOT NULL OR b.trash_id IS NOT NULL,
                s.title, b.id, b.title, v.id, iif(v.is_diagram, 'diagram', v.kind), v.file_name, v.page_count, v.blob_hash, f.size_bytes,
                d.created_at, r.page_no, r.ratio, r.time_ms, r.char_offset, v.had_script, v.has_layout, r.view_mode, v.is_zip,
                v.from_web
         FROM documents d JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
         JOIN revisions v ON v.document_id = d.id AND iif(?2 IS NULL, v.trash_id IS NULL, v.id = ?2)
         JOIN blobs f ON f.hash = v.blob_hash
         LEFT JOIN reading_states r ON r.document_id = d.id
         WHERE d.id = ?1",
        params![id, revision],
        |r| {
            Ok(OpenRow {
                title: r.get(0)?,
                in_trash: r.get(1)?,
                section_title: r.get(2)?,
                book_id: r.get(3)?,
                book_title: r.get(4)?,
                revision_id: r.get(5)?,
                kind: r.get(6)?,
                file_name: r.get(7)?,
                page_count: r.get(8)?,
                blob_hash: r.get(9)?,
                size_bytes: r.get::<_, i64>(10)? as u64,
                added_at: r.get(11)?,
                had_script: r.get(16)?,
                has_layout: r.get(17)?,
                view_mode: r.get(18)?,
                is_zip: r.get(19)?,
                from_web: r.get(20)?,
                position: Position {
                    page_no: r.get(12)?,
                    ratio: r.get(13)?,
                    time_ms: r.get(14)?,
                    char_offset: r.get(15)?,
                },
            })
        },
    )
    .optional()
}

/// `last_read_at` và `finished_at` của Tài liệu, để suy ra Trạng thái đọc.
pub fn read_times(c: &Connection, id: i64) -> rusqlite::Result<(Option<String>, Option<String>)> {
    let found = c
        .query_row("SELECT last_read_at, finished_at FROM reading_states WHERE document_id = ?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    Ok(found.unwrap_or_default())
}

/// Vừa mở Tài liệu: thành Đang đọc, hoặc vẫn là Đã đọc nếu đã đọc xong từ trước.
pub fn mark_opened(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "INSERT INTO reading_states (document_id, last_read_at) VALUES (?1, {NOW})
             ON CONFLICT (document_id) DO UPDATE SET last_read_at = excluded.last_read_at"
        ),
        [id],
    )?;
    Ok(())
}

/// Ghi Chỗ đang đọc. Tài liệu chưa mở, hay vừa đổi về Chưa đọc, thì không ghi gì.
/// `position` là `None` thì giữ vị trí cũ, cột nào `None` cũng vậy: Word nhớ cả chỗ ở Dễ đọc (`char_offset`)
/// lẫn chỗ ở Đúng bố cục (`page_no`, `ratio`). `finished` là đã đọc tới cuối.
/// Không đổi `last_read_at`: lần ghi lúc rời Tài liệu có thể tới sau khi Tài liệu kế tiếp đã mở.
pub fn save_position(c: &Connection, id: i64, position: Option<Position>, finished: bool) -> rusqlite::Result<()> {
    if let Some(p) = position {
        c.execute(
            "UPDATE reading_states SET page_no = coalesce(?2, page_no), ratio = coalesce(?3, ratio),
                    time_ms = coalesce(?4, time_ms), char_offset = coalesce(?5, char_offset)
             WHERE document_id = ?1 AND last_read_at IS NOT NULL",
            params![id, p.page_no, p.ratio, p.time_ms, p.char_offset],
        )?;
    }
    if finished {
        c.execute(
            &format!(
                "UPDATE reading_states SET finished_at = coalesce(finished_at, {NOW})
                 WHERE document_id = ?1 AND last_read_at IS NOT NULL"
            ),
            [id],
        )?;
    }
    Ok(())
}

/// Đặt lại cả bốn cột của Chỗ đang đọc, sau khi đổi bản đang dùng. Trạng thái đọc không đổi.
pub fn set_place(c: &Connection, id: i64, p: Position) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE reading_states SET page_no = ?2, ratio = ?3, time_ms = ?4, char_offset = ?5 WHERE document_id = ?1",
        params![id, p.page_no, p.ratio, p.time_ms, p.char_offset],
    )?;
    Ok(())
}

/// Về Chưa đọc: xóa luôn Chỗ đang đọc. Chế độ xem (`view_mode`) không phải vị trí nên giữ.
pub fn set_unread(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE reading_states SET page_no = NULL, ratio = NULL, time_ms = NULL, char_offset = NULL,
                last_read_at = NULL, finished_at = NULL
         WHERE document_id = ?1",
        [id],
    )?;
    Ok(())
}

/// Nhớ chế độ xem. `forget_place` là bỏ `page_no` và `ratio`, vì chúng có nghĩa khác ở chế độ mới.
pub fn set_view_mode(c: &Connection, id: i64, mode: &str, forget_place: bool) -> rusqlite::Result<()> {
    c.execute(
        "INSERT INTO reading_states (document_id, view_mode) VALUES (?1, ?2)
         ON CONFLICT (document_id) DO UPDATE SET view_mode = excluded.view_mode,
             page_no = iif(?3, NULL, page_no), ratio = iif(?3, NULL, ratio)",
        params![id, mode, forget_place],
    )?;
    Ok(())
}

/// Bản `revision_id` có bản PDF do Office tạo không. `None` khi không có bản này.
pub fn has_layout(c: &Connection, revision_id: i64) -> rusqlite::Result<Option<bool>> {
    c.query_row("SELECT has_layout FROM revisions WHERE id = ?1", [revision_id], |r| r.get(0)).optional()
}

/// Về Đang đọc, giữ Chỗ đang đọc.
pub fn set_reading(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "INSERT INTO reading_states (document_id, last_read_at) VALUES (?1, {NOW})
             ON CONFLICT (document_id) DO UPDATE
             SET last_read_at = coalesce(last_read_at, excluded.last_read_at), finished_at = NULL"
        ),
        [id],
    )?;
    Ok(())
}

/// Sang Đã đọc. Không đụng `last_read_at`: đánh dấu bằng tay không phải là vừa đọc.
pub fn set_done(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "INSERT INTO reading_states (document_id, finished_at) VALUES (?1, {NOW})
             ON CONFLICT (document_id) DO UPDATE SET finished_at = coalesce(finished_at, excluded.finished_at)"
        ),
        [id],
    )?;
    Ok(())
}
