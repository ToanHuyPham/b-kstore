//! Câu SQL của Sách, Mục, Nhãn và ảnh bìa. Mọi câu chỉ thấy thứ không nằm trong Thùng rác.

use rusqlite::{Connection, OptionalExtension, Row, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây. Trong một câu SQL, 'now' không đổi.
macro_rules! now {
    () => {
        "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    };
}

/// Một Sách kèm số Tài liệu, số đã đọc và lần đọc gần nhất.
#[derive(Debug, Clone)]
pub struct BookRow {
    pub id: i64,
    pub title: String,
    pub description: String,
    pub cover_hash: Option<String>,
    pub cover_color: String,
    pub created_at: String,
    pub document_count: i64,
    pub done_count: i64,
    pub last_read_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BooksOrder {
    /// Mới đọc gần đây; Sách chưa đọc lần nào xếp sau, Sách tạo sau đứng trước.
    Recent,
    /// Theo tên đã bỏ dấu.
    Title,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TagRow {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct TagCount {
    pub id: i64,
    pub name: String,
    pub book_count: i64,
}

#[derive(Debug, Clone)]
pub struct SectionRow {
    pub id: i64,
    pub book_id: i64,
    pub title: String,
}

#[derive(Debug, Clone)]
pub struct DocumentRow {
    pub id: i64,
    pub section_id: i64,
    pub title: String,
    /// Loại file của bản đang dùng. `None` khi Tài liệu chưa có bản nào.
    pub kind: Option<String>,
    pub page_count: Option<i64>,
    /// Bản đang dùng có chữ để tìm. PDF scan, ảnh thì không.
    pub has_text: bool,
    pub last_read_at: Option<String>,
    pub finished_at: Option<String>,
}

/// Tài liệu đọc gần nhất, cho nút Đọc tiếp.
#[derive(Debug, Clone)]
pub struct LastReadRow {
    pub document_id: i64,
    pub document_title: String,
    pub book_id: i64,
    pub book_title: String,
    pub kind: Option<String>,
    pub page_no: Option<i64>,
    pub page_count: Option<i64>,
    pub time_ms: Option<i64>,
}

/// Tài liệu đang dùng của một Sách: cả Mục và Tài liệu đều không nằm trong Thùng rác.
const LIVE_DOCS: &str = "documents d JOIN sections s ON s.id = d.section_id
  WHERE s.book_id = b.id AND s.trash_id IS NULL AND d.trash_id IS NULL";

fn book_columns() -> String {
    format!(
        "b.id, b.title, b.description, b.cover_hash, b.cover_color, b.created_at,
         (SELECT count(*) FROM {LIVE_DOCS}) AS document_count,
         (SELECT count(*) FROM {LIVE_DOCS}
            AND EXISTS (SELECT 1 FROM reading_states r WHERE r.document_id = d.id AND r.finished_at IS NOT NULL))
           AS done_count,
         (SELECT max(r.last_read_at) FROM reading_states r WHERE r.document_id IN (SELECT d.id FROM {LIVE_DOCS}))
           AS last_read_at"
    )
}

fn book_row(r: &Row<'_>) -> rusqlite::Result<BookRow> {
    Ok(BookRow {
        id: r.get(0)?,
        title: r.get(1)?,
        description: r.get(2)?,
        cover_hash: r.get(3)?,
        cover_color: r.get(4)?,
        created_at: r.get(5)?,
        document_count: r.get(6)?,
        done_count: r.get(7)?,
        last_read_at: r.get(8)?,
    })
}

/// Sách đang dùng, lọc theo Nhãn nếu có.
pub fn list_books(c: &Connection, tag_id: Option<i64>, order: BooksOrder) -> rusqlite::Result<Vec<BookRow>> {
    let order_by = match order {
        BooksOrder::Recent => "last_read_at IS NULL, last_read_at DESC, b.created_at DESC, b.id DESC",
        BooksOrder::Title => "b.title_norm, b.title, b.id",
    };
    let sql = format!(
        "SELECT {} FROM books b
         WHERE b.trash_id IS NULL
           AND (?1 IS NULL OR EXISTS (SELECT 1 FROM book_tags bt WHERE bt.book_id = b.id AND bt.tag_id = ?1))
         ORDER BY {order_by}",
        book_columns()
    );
    let mut stmt = c.prepare(&sql)?;
    stmt.query_map([tag_id], book_row)?.collect()
}

/// Một Sách đang dùng. `None` khi không có hoặc đang trong Thùng rác.
pub fn book(c: &Connection, id: i64) -> rusqlite::Result<Option<BookRow>> {
    let sql = format!("SELECT {} FROM books b WHERE b.id = ?1 AND b.trash_id IS NULL", book_columns());
    c.query_row(&sql, [id], book_row).optional()
}

pub fn insert_book(
    c: &Connection,
    title: &str,
    title_norm: &str,
    description: &str,
    cover_color: &str,
) -> rusqlite::Result<i64> {
    c.execute(
        concat!(
            "INSERT INTO books (title, title_norm, description, cover_color, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ",
            now!(),
            ", ",
            now!(),
            ")"
        ),
        params![title, title_norm, description, cover_color],
    )?;
    Ok(c.last_insert_rowid())
}

pub fn update_book(c: &Connection, id: i64, title: &str, title_norm: &str, description: &str) -> rusqlite::Result<()> {
    c.execute(
        concat!(
            "UPDATE books SET title = ?2, title_norm = ?3, description = ?4, updated_at = ",
            now!(),
            " WHERE id = ?1"
        ),
        params![id, title, title_norm, description],
    )?;
    Ok(())
}

pub fn set_cover(c: &Connection, id: i64, hash: Option<&str>) -> rusqlite::Result<()> {
    c.execute(concat!("UPDATE books SET cover_hash = ?2, updated_at = ", now!(), " WHERE id = ?1"), params![id, hash])?;
    Ok(())
}

/// Màu bìa tự vẽ của mọi Sách, kể cả Sách trong Thùng rác, vì Sách đó còn khôi phục được.
pub fn cover_colors(c: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = c.prepare("SELECT cover_color FROM books")?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

/// Nhãn của mọi Sách (hoặc của một Sách), xếp theo tên.
pub fn book_tags(c: &Connection, book_id: Option<i64>) -> rusqlite::Result<Vec<(i64, TagRow)>> {
    let mut stmt = c.prepare(
        "SELECT bt.book_id, t.id, t.name FROM book_tags bt JOIN tags t ON t.id = bt.tag_id
         WHERE ?1 IS NULL OR bt.book_id = ?1 ORDER BY t.name_key",
    )?;
    stmt.query_map([book_id], |r| Ok((r.get(0)?, TagRow { id: r.get(1)?, name: r.get(2)? })))?.collect()
}

pub fn tag_by_key(c: &Connection, key: &str) -> rusqlite::Result<Option<TagRow>> {
    c.query_row("SELECT id, name FROM tags WHERE name_key = ?1", [key], |r| Ok(TagRow { id: r.get(0)?, name: r.get(1)? }))
        .optional()
}

pub fn tag(c: &Connection, id: i64) -> rusqlite::Result<Option<TagRow>> {
    c.query_row("SELECT id, name FROM tags WHERE id = ?1", [id], |r| Ok(TagRow { id: r.get(0)?, name: r.get(1)? }))
        .optional()
}

pub fn insert_tag(c: &Connection, name: &str, key: &str) -> rusqlite::Result<i64> {
    c.execute("INSERT INTO tags (name, name_key) VALUES (?1, ?2)", [name, key])?;
    Ok(c.last_insert_rowid())
}

pub fn rename_tag(c: &Connection, id: i64, name: &str, key: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE tags SET name = ?2, name_key = ?3 WHERE id = ?1", params![id, name, key])?;
    Ok(())
}

/// Xóa hẳn một Nhãn; `book_tags` tự xóa theo. Trả về số dòng đã xóa.
pub fn delete_tag(c: &Connection, id: i64) -> rusqlite::Result<usize> {
    c.execute("DELETE FROM tags WHERE id = ?1", [id])
}

/// Thay toàn bộ Nhãn của một Sách.
pub fn set_book_tags(c: &Connection, book_id: i64, tag_ids: &[i64]) -> rusqlite::Result<()> {
    c.execute("DELETE FROM book_tags WHERE book_id = ?1", [book_id])?;
    let mut stmt = c.prepare("INSERT OR IGNORE INTO book_tags (book_id, tag_id) VALUES (?1, ?2)")?;
    for tag_id in tag_ids {
        stmt.execute([book_id, *tag_id])?;
    }
    Ok(())
}

/// Xóa các Nhãn không còn Sách nào dùng, kể cả Sách trong Thùng rác.
pub fn delete_unused_tags(c: &Connection) -> rusqlite::Result<usize> {
    c.execute("DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM book_tags)", [])
}

/// Mọi Nhãn kèm số Sách đang dùng (không tính Sách trong Thùng rác), xếp theo tên.
pub fn list_tags(c: &Connection) -> rusqlite::Result<Vec<TagCount>> {
    let mut stmt = c.prepare(
        "SELECT t.id, t.name,
           (SELECT count(*) FROM book_tags bt JOIN books b ON b.id = bt.book_id
             WHERE bt.tag_id = t.id AND b.trash_id IS NULL)
         FROM tags t ORDER BY t.name_key",
    )?;
    stmt.query_map([], |r| Ok(TagCount { id: r.get(0)?, name: r.get(1)?, book_count: r.get(2)? }))?.collect()
}

/// Các Mục đang dùng của một Sách, theo thứ tự.
pub fn sections(c: &Connection, book_id: i64) -> rusqlite::Result<Vec<SectionRow>> {
    let mut stmt = c.prepare(
        "SELECT id, book_id, title FROM sections WHERE book_id = ?1 AND trash_id IS NULL ORDER BY position, id",
    )?;
    stmt.query_map([book_id], |r| Ok(SectionRow { id: r.get(0)?, book_id: r.get(1)?, title: r.get(2)? }))?.collect()
}

/// Một Mục đang dùng, thuộc một Sách đang dùng.
pub fn section(c: &Connection, id: i64) -> rusqlite::Result<Option<SectionRow>> {
    c.query_row(
        "SELECT s.id, s.book_id, s.title FROM sections s JOIN books b ON b.id = s.book_id
         WHERE s.id = ?1 AND s.trash_id IS NULL AND b.trash_id IS NULL",
        [id],
        |r| Ok(SectionRow { id: r.get(0)?, book_id: r.get(1)?, title: r.get(2)? }),
    )
    .optional()
}

/// Thêm Mục vào cuối Sách.
pub fn insert_section(c: &Connection, book_id: i64, title: &str, title_norm: &str) -> rusqlite::Result<i64> {
    c.execute(
        concat!(
            "INSERT INTO sections (book_id, title, title_norm, position, created_at)
             VALUES (?1, ?2, ?3, (SELECT coalesce(max(position), 0) + 1 FROM sections WHERE book_id = ?1), ",
            now!(),
            ")"
        ),
        params![book_id, title, title_norm],
    )?;
    Ok(c.last_insert_rowid())
}

pub fn rename_section(c: &Connection, id: i64, title: &str, title_norm: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE sections SET title = ?2, title_norm = ?3 WHERE id = ?1", params![id, title, title_norm])?;
    Ok(())
}

/// Đánh số lại các Mục theo đúng thứ tự `ids`, từ 1.
pub fn set_section_positions(c: &Connection, ids: &[i64]) -> rusqlite::Result<()> {
    let mut stmt = c.prepare("UPDATE sections SET position = ?2 WHERE id = ?1")?;
    for (i, id) in ids.iter().enumerate() {
        stmt.execute([*id, i as i64 + 1])?;
    }
    Ok(())
}

/// Tài liệu đang dùng của một Sách, theo thứ tự Mục rồi thứ tự trong Mục.
pub fn documents(c: &Connection, book_id: i64) -> rusqlite::Result<Vec<DocumentRow>> {
    let mut stmt = c.prepare(
        "SELECT d.id, d.section_id, d.title, v.kind, v.page_count, coalesce(v.has_text, 0), r.last_read_at, r.finished_at
         FROM documents d JOIN sections s ON s.id = d.section_id
         LEFT JOIN revisions v ON v.document_id = d.id AND v.trash_id IS NULL
         LEFT JOIN reading_states r ON r.document_id = d.id
         WHERE s.book_id = ?1 AND s.trash_id IS NULL AND d.trash_id IS NULL
         ORDER BY s.position, s.id, d.position, d.id",
    )?;
    stmt.query_map([book_id], |r| {
        Ok(DocumentRow {
            id: r.get(0)?,
            section_id: r.get(1)?,
            title: r.get(2)?,
            kind: r.get(3)?,
            page_count: r.get(4)?,
            has_text: r.get(5)?,
            last_read_at: r.get(6)?,
            finished_at: r.get(7)?,
        })
    })?
    .collect()
}

/// `id` mọi Tài liệu của một Mục theo thứ tự, kể cả trong Thùng rác.
pub fn section_document_ids(c: &Connection, section_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = c.prepare("SELECT id FROM documents WHERE section_id = ?1 ORDER BY position, id")?;
    stmt.query_map([section_id], |r| r.get(0))?.collect()
}

/// Đặt các Tài liệu vào Mục theo đúng thứ tự `ids`, đánh số từ 1.
pub fn place_documents(c: &Connection, section_id: i64, ids: &[i64]) -> rusqlite::Result<()> {
    let mut stmt = c.prepare("UPDATE documents SET section_id = ?2, position = ?3 WHERE id = ?1")?;
    for (i, id) in ids.iter().enumerate() {
        stmt.execute([*id, section_id, i as i64 + 1])?;
    }
    Ok(())
}

/// Số Tài liệu đang dùng trong một Mục.
pub fn section_document_count(c: &Connection, section_id: i64) -> rusqlite::Result<i64> {
    c.query_row("SELECT count(*) FROM documents WHERE section_id = ?1 AND trash_id IS NULL", [section_id], |r| r.get(0))
}

/// Đưa một Mục và mọi Tài liệu đang dùng của nó vào Thùng rác trong một lượt xóa.
/// Trả về `id` của dòng `trash_items`.
pub fn trash_section(c: &Connection, section: &SectionRow, place: &str, days: u32) -> rusqlite::Result<i64> {
    let count = section_document_count(c, section.id)?;
    c.execute(
        concat!(
            "INSERT INTO trash_items (kind, label, place, document_count, deleted_at, expires_at)
             VALUES ('section', ?1, ?2, ?3, ",
            now!(),
            ", strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ?4 || ' days'))"
        ),
        params![section.title, place, count, days],
    )?;
    let trash_id = c.last_insert_rowid();
    c.execute("UPDATE documents SET trash_id = ?2 WHERE section_id = ?1 AND trash_id IS NULL", [section.id, trash_id])?;
    c.execute("UPDATE sections SET trash_id = ?2 WHERE id = ?1", [section.id, trash_id])?;
    Ok(trash_id)
}

/// Tài liệu đang dùng có `last_read_at` mới nhất, nếu đã từng đọc.
pub fn last_read(c: &Connection, book_id: Option<i64>) -> rusqlite::Result<Option<LastReadRow>> {
    c.query_row(
        // Bảng tính ở Đúng bố cục thì `page_no` là Trang của bản PDF, còn `page_count` vẫn là số sheet: bỏ cả hai.
        "SELECT d.id, d.title, b.id, b.title, v.kind,
                iif(v.kind = 'sheet' AND r.view_mode = 'layout', NULL, r.page_no),
                iif(v.kind = 'sheet' AND r.view_mode = 'layout', NULL, v.page_count), r.time_ms
         FROM reading_states r JOIN documents d ON d.id = r.document_id
         JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
         LEFT JOIN revisions v ON v.document_id = d.id AND v.trash_id IS NULL
         WHERE (?1 IS NULL OR b.id = ?1) AND r.last_read_at IS NOT NULL AND d.trash_id IS NULL AND s.trash_id IS NULL AND b.trash_id IS NULL
         ORDER BY r.last_read_at DESC, d.id DESC LIMIT 1",
        [book_id],
        |r| {
            Ok(LastReadRow {
                document_id: r.get(0)?,
                document_title: r.get(1)?,
                book_id: r.get(2)?,
                book_title: r.get(3)?,
                kind: r.get(4)?,
                page_no: r.get(5)?,
                page_count: r.get(6)?,
                time_ms: r.get(7)?,
            })
        },
    )
    .optional()
}

/// Ghi nhận một file trong `originals/`. Đã có thì thôi.
pub fn insert_blob(c: &Connection, hash: &str, size_bytes: u64) -> rusqlite::Result<()> {
    c.execute(
        concat!("INSERT OR IGNORE INTO blobs (hash, size_bytes, created_at) VALUES (?1, ?2, ", now!(), ")"),
        params![hash, size_bytes as i64],
    )?;
    Ok(())
}

/// Xóa dòng `blobs` nếu không còn Sách hay bản file nào trỏ tới, kể cả thứ nằm trong Thùng rác.
/// Trả về `true` khi đã xóa, lúc đó bên gọi xóa file sau khi COMMIT.
pub fn delete_blob_if_unused(c: &Connection, hash: &str) -> rusqlite::Result<bool> {
    let n = c.execute(
        "DELETE FROM blobs WHERE hash = ?1
           AND NOT EXISTS (SELECT 1 FROM books WHERE cover_hash = ?1)
           AND NOT EXISTS (SELECT 1 FROM revisions WHERE blob_hash = ?1)",
        [hash],
    )?;
    Ok(n > 0)
}

/// `cover_hash` của một Sách đang dùng.
pub fn cover_hash(c: &Connection, book_id: i64) -> rusqlite::Result<Option<String>> {
    c.query_row("SELECT cover_hash FROM books WHERE id = ?1 AND trash_id IS NULL", [book_id], |r| r.get(0))
        .optional()
        .map(Option::flatten)
}
