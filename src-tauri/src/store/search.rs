//! Câu SQL của tìm kiếm.

use rusqlite::{Connection, params};

/// Một Tài liệu đang dùng: cả nó, Mục và Sách đều không nằm trong Thùng rác.
#[derive(Debug, Clone)]
pub struct LiveDocument {
    pub id: i64,
    pub title: String,
    pub title_norm: String,
    pub section_id: i64,
    pub revision_id: i64,
    pub kind: String,
    pub blob_hash: String,
}

#[derive(Debug, Clone)]
pub struct LiveSection {
    pub id: i64,
    pub title: String,
    pub title_norm: String,
    pub book_id: i64,
}

#[derive(Debug, Clone)]
pub struct LiveBook {
    pub id: i64,
    pub title: String,
    pub title_norm: String,
}

/// Một đoạn chữ khớp. `rank` càng nhỏ càng khớp.
#[derive(Debug, Clone, Copy)]
pub struct TextHit {
    pub text_id: i64,
    pub revision_id: i64,
    pub rank: f64,
}

/// Một đoạn của `doc_texts`.
#[derive(Debug, Clone)]
pub struct TextRow {
    pub page_no: Option<u32>,
    pub char_start: i64,
    pub body: String,
}

pub fn live_books(c: &Connection) -> rusqlite::Result<Vec<LiveBook>> {
    let mut stmt = c.prepare("SELECT id, title, title_norm FROM books WHERE trash_id IS NULL")?;
    stmt.query_map([], |r| Ok(LiveBook { id: r.get(0)?, title: r.get(1)?, title_norm: r.get(2)? }))?.collect()
}

pub fn live_sections(c: &Connection) -> rusqlite::Result<Vec<LiveSection>> {
    let mut stmt = c.prepare(
        "SELECT s.id, s.title, s.title_norm, s.book_id FROM sections s JOIN books b ON b.id = s.book_id
         WHERE s.trash_id IS NULL AND b.trash_id IS NULL",
    )?;
    stmt.query_map([], |r| Ok(LiveSection { id: r.get(0)?, title: r.get(1)?, title_norm: r.get(2)?, book_id: r.get(3)? }))?
        .collect()
}

pub fn live_documents(c: &Connection) -> rusqlite::Result<Vec<LiveDocument>> {
    let mut stmt = c.prepare(
        "SELECT d.id, d.title, d.title_norm, d.section_id, v.id, iif(v.is_diagram, 'diagram', v.kind), v.blob_hash
         FROM documents d JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
         JOIN revisions v ON v.document_id = d.id AND v.trash_id IS NULL
         WHERE d.trash_id IS NULL AND s.trash_id IS NULL AND b.trash_id IS NULL",
    )?;
    stmt.query_map([], |r| {
        Ok(LiveDocument {
            id: r.get(0)?,
            title: r.get(1)?,
            title_norm: r.get(2)?,
            section_id: r.get(3)?,
            revision_id: r.get(4)?,
            kind: r.get(5)?,
            blob_hash: r.get(6)?,
        })
    })?
    .collect()
}

/// Mọi đoạn khớp câu FTS5 `query`, khớp nhất đứng trước. Có cả chữ của Bản cũ và của thứ trong Thùng rác.
pub fn matches(c: &Connection, query: &str) -> rusqlite::Result<Vec<TextHit>> {
    let mut stmt = c.prepare_cached(
        "SELECT t.id, t.revision_id, f.score FROM (SELECT rowid AS id, bm25(search_fts) AS score FROM search_fts WHERE search_fts MATCH ?1) f
         JOIN doc_texts t ON t.id = f.id ORDER BY f.score, t.id",
    )?;
    stmt.query_map(params![query], |r| Ok(TextHit { text_id: r.get(0)?, revision_id: r.get(1)?, rank: r.get(2)? }))?.collect()
}

pub fn text(c: &Connection, id: i64) -> rusqlite::Result<TextRow> {
    let mut stmt = c.prepare_cached("SELECT page_no, char_start, body FROM doc_texts WHERE id = ?1")?;
    stmt.query_row([id], |r| Ok(TextRow { page_no: r.get(0)?, char_start: r.get(1)?, body: r.get(2)? }))
}
