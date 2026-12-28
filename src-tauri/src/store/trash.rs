//! Câu SQL của Thùng rác: mỗi lượt xóa một dòng `trash_items`, mọi thứ xóa trong lượt đó mang cùng `trash_id`.

use rusqlite::{Connection, OptionalExtension, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Một lượt xóa sắp ghi. `place` là chỗ cũ, ví dụ "Sách › Mục"; `reason` chỉ có với Bản cũ.
#[derive(Debug)]
pub struct NewItem<'a> {
    pub kind: &'a str,
    pub label: &'a str,
    pub place: &'a str,
    pub document_count: usize,
    pub reason: Option<&'a str>,
    pub days: u32,
}

/// Một dòng của Thùng rác.
#[derive(Debug, Clone)]
pub struct ItemRow {
    pub id: i64,
    /// `book`, `section`, `document` hoặc `revision`.
    pub kind: String,
    pub label: String,
    pub place: String,
    pub document_count: i64,
    /// Sách hay Mục của dòng này đã trở lại theo một Tài liệu, ở đây là phần còn lại.
    pub partial: bool,
    pub deleted_at: String,
    pub expires_at: String,
}

/// Tài liệu đang dùng có Bản cũ trong Thùng rác.
#[derive(Debug, Clone)]
pub struct OldVersionsOf {
    pub document_id: i64,
    pub title: String,
    pub section: String,
    pub book: String,
}

/// Chỗ của một Tài liệu, dù đang dùng hay trong Thùng rác.
#[derive(Debug, Clone)]
pub struct PlaceRow {
    pub document_id: i64,
    pub title: String,
    pub section_id: i64,
    pub section: String,
    pub book_id: i64,
    pub book: String,
}

/// File gốc `hash` chỉ còn trong Thùng rác, ở dòng `trash_id`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashedCopy {
    pub trash_id: i64,
    /// Tài liệu đang nằm trong Thùng rác dùng file này. `None` là file này là Bản cũ của Tài liệu `title` đang dùng.
    pub document_id: Option<i64>,
    pub title: String,
}

/// Mở một lượt xóa. Trả về `trash_id` và ngày hết hạn.
pub fn insert(c: &Connection, item: &NewItem<'_>) -> rusqlite::Result<(i64, String)> {
    c.query_row(
        &format!(
            "INSERT INTO trash_items (kind, label, place, document_count, reason, deleted_at, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, {NOW}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ?6 || ' days'))
             RETURNING id, expires_at"
        ),
        params![item.kind, item.label, item.place, item.document_count as i64, item.reason, item.days],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

/// Cho các dòng `ids` của bảng `table` vào lượt xóa `trash_id`.
pub fn put(c: &Connection, table: Table, ids: &[i64], trash_id: i64) -> rusqlite::Result<()> {
    set(c, table, ids, Some(trash_id))
}

/// Lấy các dòng `ids` của bảng `table` ra khỏi Thùng rác.
pub fn take_out(c: &Connection, table: Table, ids: &[i64]) -> rusqlite::Result<()> {
    set(c, table, ids, None)
}

#[derive(Debug, Clone, Copy)]
pub enum Table {
    Books,
    Sections,
    Documents,
}

impl Table {
    fn name(self) -> &'static str {
        match self {
            Table::Books => "books",
            Table::Sections => "sections",
            Table::Documents => "documents",
        }
    }
}

fn set(c: &Connection, table: Table, ids: &[i64], trash_id: Option<i64>) -> rusqlite::Result<()> {
    let mut stmt = c.prepare_cached(&format!("UPDATE {} SET trash_id = ?2 WHERE id = ?1", table.name()))?;
    for id in ids {
        stmt.execute(params![id, trash_id])?;
    }
    Ok(())
}

/// `id` các dòng của bảng `table` nằm trong lượt xóa `trash_id`.
pub fn members(c: &Connection, table: Table, trash_id: i64) -> rusqlite::Result<Vec<i64>> {
    let order = if matches!(table, Table::Documents) { "position, id" } else { "id" };
    let mut stmt = c.prepare(&format!("SELECT id FROM {} WHERE trash_id = ?1 ORDER BY {order}", table.name()))?;
    stmt.query_map([trash_id], |r| r.get(0))?.collect()
}

/// Các Tài liệu đang dùng của một Mục, theo thứ tự.
pub fn live_documents_of_section(c: &Connection, section_id: i64) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = c.prepare("SELECT id FROM documents WHERE section_id = ?1 AND trash_id IS NULL ORDER BY position, id")?;
    stmt.query_map([section_id], |r| r.get(0))?.collect()
}

/// Loại của dòng `trash_id`. `None` khi không có dòng này.
pub fn kind(c: &Connection, trash_id: i64) -> rusqlite::Result<Option<String>> {
    c.query_row("SELECT kind FROM trash_items WHERE id = ?1", [trash_id], |r| r.get(0)).optional()
}

/// Tên Sách `id`, dù đang dùng hay trong Thùng rác.
pub fn book_title(c: &Connection, id: i64) -> rusqlite::Result<String> {
    c.query_row("SELECT title FROM books WHERE id = ?1", [id], |r| r.get(0))
}

/// Sách chứa Mục `id`, dù đang dùng hay trong Thùng rác.
pub fn book_of_section(c: &Connection, id: i64) -> rusqlite::Result<i64> {
    c.query_row("SELECT book_id FROM sections WHERE id = ?1", [id], |r| r.get(0))
}

pub fn place(c: &Connection, document_id: i64) -> rusqlite::Result<PlaceRow> {
    c.query_row(
        "SELECT d.title, s.id, s.title, b.id, b.title FROM documents d
         JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id WHERE d.id = ?1",
        [document_id],
        |r| {
            Ok(PlaceRow {
                document_id,
                title: r.get(0)?,
                section_id: r.get(1)?,
                section: r.get(2)?,
                book_id: r.get(3)?,
                book: r.get(4)?,
            })
        },
    )
}

/// Sau khi khôi phục hay xóa hẳn: bỏ dòng không còn chứa gì, đếm lại số Tài liệu của dòng còn lại.
pub fn tidy(c: &Connection) -> rusqlite::Result<()> {
    c.execute(
        "DELETE FROM trash_items WHERE id NOT IN (
           SELECT trash_id FROM books WHERE trash_id IS NOT NULL
           UNION SELECT trash_id FROM sections WHERE trash_id IS NOT NULL
           UNION SELECT trash_id FROM documents WHERE trash_id IS NOT NULL
           UNION SELECT trash_id FROM revisions WHERE trash_id IS NOT NULL)",
        [],
    )?;
    c.execute(
        "UPDATE trash_items SET document_count = (SELECT count(*) FROM documents d WHERE d.trash_id = trash_items.id)
         WHERE kind <> 'revision'",
        [],
    )?;
    Ok(())
}

/// Các dòng Sách, Mục, Tài liệu. Bản cũ xem `with_old_versions`.
pub fn items(c: &Connection) -> rusqlite::Result<Vec<ItemRow>> {
    let mut stmt = c.prepare(
        "SELECT t.id, t.kind, t.label, t.place, t.document_count,
                t.kind = 'book' AND t.id NOT IN (SELECT trash_id FROM books WHERE trash_id IS NOT NULL)
                OR t.kind = 'section' AND t.id NOT IN (SELECT trash_id FROM sections WHERE trash_id IS NOT NULL),
                t.deleted_at, t.expires_at
         FROM trash_items t WHERE t.kind <> 'revision'",
    )?;
    stmt.query_map([], |r| {
        Ok(ItemRow {
            id: r.get(0)?,
            kind: r.get(1)?,
            label: r.get(2)?,
            place: r.get(3)?,
            document_count: r.get(4)?,
            partial: r.get(5)?,
            deleted_at: r.get(6)?,
            expires_at: r.get(7)?,
        })
    })?
    .collect()
}

/// Các Tài liệu đang dùng có Bản cũ. Bản cũ của Tài liệu nằm trong Thùng rác đi theo Tài liệu đó, không tính ở đây.
pub fn with_old_versions(c: &Connection) -> rusqlite::Result<Vec<OldVersionsOf>> {
    let mut stmt = c.prepare(
        "SELECT d.id, d.title, s.title, b.title FROM documents d
         JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
         WHERE d.trash_id IS NULL AND d.id IN (SELECT document_id FROM revisions WHERE trash_id IS NOT NULL)",
    )?;
    stmt.query_map([], |r| {
        Ok(OldVersionsOf { document_id: r.get(0)?, title: r.get(1)?, section: r.get(2)?, book: r.get(3)? })
    })?
    .collect()
}

/// Các dòng đã quá hạn.
pub fn expired(c: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut stmt = c.prepare(&format!("SELECT id FROM trash_items WHERE expires_at <= {NOW}"))?;
    stmt.query_map([], |r| r.get(0))?.collect()
}

/// File gốc `hash` nằm ở đâu trong Thùng rác. Ưu tiên Tài liệu đã xóa, rồi tới Bản cũ của Tài liệu đang dùng.
/// Bản cũ của một Tài liệu đã xóa thì `None`, vì phải khôi phục Tài liệu đó trước.
pub fn trashed_copy(c: &Connection, hash: &str) -> rusqlite::Result<Option<TrashedCopy>> {
    c.query_row(
        "SELECT coalesce(d.trash_id, r.trash_id), iif(d.trash_id IS NULL, NULL, d.id), d.title
         FROM revisions r JOIN documents d ON d.id = r.document_id
         WHERE r.blob_hash = ?1 AND (r.trash_id IS NULL) <> (d.trash_id IS NULL)
         ORDER BY d.trash_id IS NULL, coalesce(d.trash_id, r.trash_id) DESC LIMIT 1",
        [hash],
        |r| Ok(TrashedCopy { trash_id: r.get(0)?, document_id: r.get(1)?, title: r.get(2)? }),
    )
    .optional()
}

/// Mọi thứ mất khi xóa hẳn các dòng `t` (mảng JSON ở `?1`): Sách kéo theo Mục, Mục kéo theo Tài liệu, kể cả Tài liệu
/// đang nằm riêng ở dòng khác. Bản cũ mà một lần sửa đang mở còn trỏ tới thì chưa xóa.
/// Ảnh dán thì để `clean_pictures` dọn.
const DOOMED: &str = "WITH
  t (id) AS (SELECT value FROM json_each(?1)),
  b (id) AS (SELECT id FROM books WHERE trash_id IN (SELECT id FROM t)),
  s (id) AS (SELECT id FROM sections WHERE trash_id IN (SELECT id FROM t) OR book_id IN (SELECT id FROM b)),
  d (id) AS (SELECT id FROM documents WHERE trash_id IN (SELECT id FROM t) OR section_id IN (SELECT id FROM s)),
  r (id, own) AS (
    SELECT id, 0 FROM revisions WHERE document_id IN (SELECT id FROM d)
    UNION ALL
    SELECT id, 1 FROM revisions WHERE trash_id IN (SELECT id FROM t) AND document_id NOT IN (SELECT id FROM d)
      AND id NOT IN (SELECT base_revision_id FROM edit_sessions)),
  f (hash, size_bytes) AS (
    SELECT hash, size_bytes FROM blobs
    WHERE (hash IN (SELECT blob_hash FROM revisions WHERE id IN (SELECT id FROM r))
           OR hash IN (SELECT cover_hash FROM books WHERE id IN (SELECT id FROM b)))
      AND NOT EXISTS (SELECT 1 FROM revisions v WHERE v.blob_hash = hash AND v.id NOT IN (SELECT id FROM r))
      AND NOT EXISTS (SELECT 1 FROM books k WHERE k.cover_hash = hash AND k.id NOT IN (SELECT id FROM b))
      AND hash NOT IN (SELECT hash FROM pictures))";

/// Những gì mất khi xóa hẳn.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Doomed {
    pub books: Vec<i64>,
    pub sections: Vec<i64>,
    pub documents: Vec<i64>,
    /// Mọi bản file, của Tài liệu bị xóa lẫn Bản cũ xóa riêng.
    pub revisions: Vec<i64>,
    /// Số Bản cũ xóa riêng, Tài liệu vẫn còn.
    pub old_versions: usize,
    /// File gốc không còn ai dùng, kèm dung lượng.
    pub blobs: Vec<(String, u64)>,
    /// Lần sửa đang mở của Tài liệu bị xóa, cũng là tên thư mục trong `drafts/`.
    pub sessions: Vec<String>,
}

pub fn doomed(c: &Connection, trash_ids: &[i64]) -> rusqlite::Result<Doomed> {
    let list = format!("[{}]", trash_ids.iter().map(i64::to_string).collect::<Vec<_>>().join(","));
    let ids = |from: &str| -> rusqlite::Result<Vec<i64>> {
        c.prepare(&format!("{DOOMED} SELECT id FROM {from}"))?.query_map([&list], |r| r.get(0))?.collect()
    };
    Ok(Doomed {
        books: ids("b")?,
        sections: ids("s")?,
        documents: ids("d")?,
        revisions: ids("r")?,
        old_versions: ids("r WHERE own")?.len(),
        blobs: c
            .prepare(&format!("{DOOMED} SELECT hash, size_bytes FROM f"))?
            .query_map([&list], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64)))?
            .collect::<rusqlite::Result<_>>()?,
        sessions: c
            .prepare(&format!("{DOOMED} SELECT id FROM edit_sessions WHERE document_id IN (SELECT id FROM d)"))?
            .query_map([&list], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?,
    })
}

/// Xóa thật mọi dòng trong `doomed`. Chữ, Bookmark, Chỗ đang đọc, bản nháp đi theo Tài liệu.
pub fn delete(c: &Connection, doomed: &Doomed) -> rusqlite::Result<()> {
    let remove = |table: &str, ids: &[i64]| -> rusqlite::Result<()> {
        let mut stmt = c.prepare(&format!("DELETE FROM {table} WHERE id = ?1"))?;
        ids.iter().try_for_each(|id| stmt.execute([id]).map(drop))
    };
    // Lần sửa trỏ tới bản file mà không kéo theo khi xóa, nên phải bỏ trước.
    for id in &doomed.sessions {
        c.execute("DELETE FROM edit_sessions WHERE id = ?1", [id])?;
    }
    remove("revisions", &doomed.revisions)?;
    remove("documents", &doomed.documents)?;
    remove("sections", &doomed.sections)?;
    remove("books", &doomed.books)?;
    for (hash, _) in &doomed.blobs {
        c.execute("DELETE FROM blobs WHERE hash = ?1", [hash])?;
    }
    tidy(c)
}
