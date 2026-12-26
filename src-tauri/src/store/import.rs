//! Câu SQL của Thêm file: Tài liệu mới, bản file của nó, chữ bên trong, và tìm file trùng.

use rusqlite::{Connection, OptionalExtension, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Một bản file mới, gắn với một Tài liệu.
#[derive(Debug, Clone)]
pub struct NewRevision<'a> {
    pub document_id: i64,
    pub blob_hash: &'a str,
    pub file_name: &'a str,
    pub kind: &'a str,
    /// Sơ đồ, lưu là `image` kèm cột `is_diagram`.
    pub is_diagram: bool,
    /// `import`, `written`, `edited` hoặc `office`.
    pub origin: &'a str,
    /// Thêm bằng .zip.
    pub is_zip: bool,
    pub page_count: Option<u32>,
    pub has_text: bool,
    /// Có bản PDF do Office tạo.
    pub has_layout: bool,
    pub had_script: bool,
    /// File có dấu "tải từ mạng" của hệ điều hành.
    pub from_web: bool,
    /// JSON, danh sách ảnh thiếu.
    pub missing_images: &'a str,
}

/// Một đoạn chữ của Tài liệu: một Trang PDF, một đoạn văn, hoặc 200 dòng của một sheet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextPart {
    pub page_no: Option<u32>,
    /// Vị trí ký tự đầu của đoạn trong Tài liệu. Với bảng tính là số thứ tự dòng đầu của đoạn trong sheet, đếm từ 0.
    pub char_start: u64,
    pub body: String,
}

/// Chỗ của một Tài liệu đang dùng có cùng File gốc.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundIn {
    pub book: String,
    pub section: String,
}

/// File gốc của một bản, để đọc qua `bookdoc://original/`.
#[derive(Debug, Clone)]
pub struct RevisionFile {
    pub blob_hash: String,
    pub kind: String,
    pub is_zip: bool,
}

/// Thêm Tài liệu vào cuối Mục. Trả về `id` và vị trí.
pub fn insert_document(c: &Connection, section_id: i64, title: &str, title_norm: &str) -> rusqlite::Result<(i64, i64)> {
    let position: i64 = c.query_row(
        "SELECT coalesce(max(position), 0) + 1 FROM documents WHERE section_id = ?1",
        [section_id],
        |r| r.get(0),
    )?;
    c.execute(
        &format!(
            "INSERT INTO documents (section_id, title, title_norm, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, {NOW}, {NOW})"
        ),
        params![section_id, title, title_norm, position],
    )?;
    Ok((c.last_insert_rowid(), position))
}

pub fn insert_revision(c: &Connection, r: &NewRevision<'_>) -> rusqlite::Result<i64> {
    c.execute(
        &format!(
            "INSERT INTO revisions (document_id, blob_hash, file_name, kind, origin, page_count, has_text, is_zip,
                                    had_script, missing_images, has_layout, from_web, is_diagram, created_at)
             VALUES (?1, ?2, ?3, ?4, ?11, ?5, ?6, ?7, ?8, ?9, ?10, ?12, ?13, {NOW})"
        ),
        params![
            r.document_id, r.blob_hash, r.file_name, r.kind, r.page_count, r.has_text, r.is_zip, r.had_script, r.missing_images,
            r.has_layout, r.origin, r.from_web, r.is_diagram
        ],
    )?;
    Ok(c.last_insert_rowid())
}

pub fn insert_texts(c: &Connection, revision_id: i64, parts: &[TextPart]) -> rusqlite::Result<()> {
    let mut stmt = c.prepare(
        "INSERT INTO doc_texts (revision_id, seq, page_no, char_start, body) VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (seq, p) in parts.iter().enumerate() {
        stmt.execute(params![revision_id, seq as i64 + 1, p.page_no, p.char_start as i64, p.body])?;
    }
    Ok(())
}

/// Tài liệu đang dùng đầu tiên có File gốc `hash`: cả bản, Tài liệu, Mục và Sách đều không nằm trong Thùng rác.
pub fn live_copy(c: &Connection, hash: &str) -> rusqlite::Result<Option<FoundIn>> {
    c.query_row(
        "SELECT b.title, s.title FROM revisions r
         JOIN documents d ON d.id = r.document_id
         JOIN sections s ON s.id = d.section_id
         JOIN books b ON b.id = s.book_id
         WHERE r.blob_hash = ?1 AND r.trash_id IS NULL AND d.trash_id IS NULL
           AND s.trash_id IS NULL AND b.trash_id IS NULL
         ORDER BY d.id LIMIT 1",
        [hash],
        |r| Ok(FoundIn { book: r.get(0)?, section: r.get(1)? }),
    )
    .optional()
}

/// Có bản nào dùng File gốc `hash` không, kể cả bản nằm trong Thùng rác.
pub fn any_revision(c: &Connection, hash: &str) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM revisions WHERE blob_hash = ?1)", [hash], |r| r.get(0))
}

/// Mục `section_id` có nằm trong Thùng rác không, tính cả khi cả Sách vào Thùng rác.
/// `None` khi không có Mục này.
pub fn section_in_trash(c: &Connection, section_id: i64) -> rusqlite::Result<Option<bool>> {
    c.query_row(
        "SELECT s.trash_id IS NOT NULL OR b.trash_id IS NOT NULL FROM sections s JOIN books b ON b.id = s.book_id
         WHERE s.id = ?1",
        [section_id],
        |r| r.get(0),
    )
    .optional()
}

/// File gốc và loại của bản `revision_id`, kể cả Bản cũ trong Thùng rác.
pub fn revision_file(c: &Connection, revision_id: i64) -> rusqlite::Result<Option<RevisionFile>> {
    c.query_row("SELECT blob_hash, iif(is_diagram, 'diagram', kind), is_zip FROM revisions WHERE id = ?1", [revision_id], |r| {
        Ok(RevisionFile { blob_hash: r.get(0)?, kind: r.get(1)?, is_zip: r.get(2)? })
    })
    .optional()
}

/// `id` của mọi bản, kể cả Bản cũ trong Thùng rác.
pub fn all_revision_ids(c: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = c.prepare("SELECT id FROM revisions")?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

/// Mã băm của mọi File gốc có dòng `blobs`.
pub fn all_blob_hashes(c: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = c.prepare("SELECT hash FROM blobs")?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

pub fn blob_exists(c: &Connection, hash: &str) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM blobs WHERE hash = ?1)", [hash], |r| r.get(0))
}
