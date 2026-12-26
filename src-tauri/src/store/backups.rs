//! Câu SQL của backup: lịch sử trong bảng `backups`, và nội dung một `library.db` vừa chép ra.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, Row, params};

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
/// Giữ lịch sử bấy nhiêu lần gần nhất, và lần thành công cuối.
const KEEP_ROWS: i64 = 100;

/// Một lần backup.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupRow {
    pub folder: String,
    /// `running`, `ok` hoặc `failed`.
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub files_missing: i64,
    pub error_code: Option<String>,
}

const COLUMNS: &str = "folder, status, started_at, finished_at, files_missing, error_code";

fn row(r: &Row<'_>) -> rusqlite::Result<BackupRow> {
    Ok(BackupRow {
        folder: r.get(0)?,
        status: r.get(1)?,
        started_at: r.get(2)?,
        finished_at: r.get(3)?,
        files_missing: r.get(4)?,
        error_code: r.get(5)?,
    })
}

/// Ghi một lần backup bắt đầu chạy. Trả về `id` và giờ bắt đầu.
pub fn start(c: &Connection, folder: &str) -> rusqlite::Result<(i64, String)> {
    c.query_row(
        &format!("INSERT INTO backups (folder, status, started_at) VALUES (?1, 'running', {NOW}) RETURNING id, started_at"),
        [folder],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

/// Kết quả của một lần backup, để ghi vào dòng của nó.
#[derive(Debug, Default)]
pub struct Outcome<'a> {
    pub files_copied: usize,
    pub bytes_copied: u64,
    pub files_missing: usize,
    /// `None` là thành công.
    pub error_code: Option<&'a str>,
}

/// Ghi kết quả rồi bỏ các dòng quá cũ.
pub fn finish(c: &Connection, id: i64, o: &Outcome<'_>) -> rusqlite::Result<()> {
    c.execute(
        &format!(
            "UPDATE backups SET status = iif(?5 IS NULL, 'ok', 'failed'), finished_at = {NOW},
                    files_copied = ?2, bytes_copied = ?3, files_missing = ?4, error_code = ?5 WHERE id = ?1"
        ),
        params![id, o.files_copied as i64, o.bytes_copied as i64, o.files_missing as i64, o.error_code],
    )?;
    c.execute(
        "DELETE FROM backups WHERE id <= (SELECT max(id) FROM backups) - ?1
         AND id IS NOT (SELECT max(id) FROM backups WHERE status = 'ok')",
        [KEEP_ROWS],
    )?;
    Ok(())
}

/// App tắt giữa lúc backup: lần đó coi như hỏng.
pub fn fail_running(c: &Connection, error_code: &str) -> rusqlite::Result<()> {
    c.execute("UPDATE backups SET status = 'failed', error_code = ?1 WHERE status = 'running'", [error_code])?;
    Ok(())
}

/// `library.db` trong bản backup được chép lúc lần đó còn đang chạy. Khôi phục từ nó tức là lần đó đã thành công.
pub fn settle_restored(c: &Connection) -> rusqlite::Result<()> {
    c.execute("UPDATE backups SET status = 'ok', finished_at = started_at WHERE status = 'running'", [])?;
    Ok(())
}

/// Lần gần nhất, kể cả đang chạy.
pub fn last(c: &Connection) -> rusqlite::Result<Option<BackupRow>> {
    c.query_row(&format!("SELECT {COLUMNS} FROM backups ORDER BY id DESC LIMIT 1"), [], row).optional()
}

pub fn last_ok(c: &Connection) -> rusqlite::Result<Option<BackupRow>> {
    c.query_row(&format!("SELECT {COLUMNS} FROM backups WHERE status = 'ok' ORDER BY id DESC LIMIT 1"), [], row).optional()
}

/// Hôm nay, theo giờ của máy, đã có lần nào thành công chưa.
pub fn done_today(c: &Connection) -> rusqlite::Result<bool> {
    c.query_row(
        "SELECT EXISTS (SELECT 1 FROM backups WHERE status = 'ok' AND date(started_at, 'localtime') = date('now', 'localtime'))",
        [],
        |r| r.get(0),
    )
}

/// Số ngày từ lần thành công cuối, chưa có lần nào thì từ lúc tạo Thư viện.
pub fn days_without(c: &Connection) -> rusqlite::Result<f64> {
    c.query_row(
        "SELECT coalesce(julianday('now') - julianday(coalesce(
                  (SELECT finished_at FROM backups WHERE status = 'ok' ORDER BY id DESC LIMIT 1),
                  (SELECT json_extract(value, '$') FROM settings WHERE key = 'created_at'))), 0.0)",
        [],
        |r| r.get(0),
    )
}

/// Những gì một `library.db` cần có trên đĩa, và vài số để hiện trong danh sách bản backup.
#[derive(Debug)]
pub struct Contents {
    /// Mã băm và cỡ của mọi File gốc, kể cả của Bản cũ và Thùng rác.
    pub originals: Vec<(String, u64)>,
    pub revisions: HashSet<i64>,
    /// Không tính Thùng rác.
    pub book_count: i64,
    pub document_count: i64,
}

pub fn contents(c: &Connection) -> rusqlite::Result<Contents> {
    let originals = c
        .prepare("SELECT hash, size_bytes FROM blobs ORDER BY hash")?
        .query_map([], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64)))?
        .collect::<rusqlite::Result<_>>()?;
    let revisions = c.prepare("SELECT id FROM revisions")?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
    let count = |sql: &str| c.query_row(sql, [], |r| r.get(0));
    Ok(Contents {
        originals,
        revisions,
        book_count: count("SELECT count(*) FROM books WHERE trash_id IS NULL")?,
        document_count: count(
            "SELECT count(*) FROM documents d JOIN sections s ON s.id = d.section_id JOIN books b ON b.id = s.book_id
             WHERE d.trash_id IS NULL AND s.trash_id IS NULL AND b.trash_id IS NULL",
        )?,
    })
}

/// Tài liệu có một bản bị mất file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LostRow {
    pub document_id: i64,
    pub title: String,
    pub in_trash: bool,
    /// Chỉ mất một Bản cũ, bản đang dùng còn nguyên.
    pub old_version: bool,
}

/// `filter` là phần sau của câu, nhận một tham số.
fn lost(c: &Connection, filter: &str, value: impl rusqlite::ToSql) -> rusqlite::Result<Vec<LostRow>> {
    let sql = format!(
        "SELECT d.id, d.title, d.trash_id IS NOT NULL OR s.trash_id IS NOT NULL OR b.trash_id IS NOT NULL, v.trash_id IS NOT NULL
         FROM revisions v JOIN documents d ON d.id = v.document_id JOIN sections s ON s.id = d.section_id
         JOIN books b ON b.id = s.book_id {filter}"
    );
    let mut stmt = c.prepare(&sql)?;
    stmt.query_map([value], |r| {
        Ok(LostRow { document_id: r.get(0)?, title: r.get(1)?, in_trash: r.get(2)?, old_version: r.get(3)? })
    })?
    .collect()
}

pub fn lost_by_hash(c: &Connection, hash: &str) -> rusqlite::Result<Vec<LostRow>> {
    lost(c, "WHERE v.blob_hash = ?1", hash)
}

pub fn lost_by_revision(c: &Connection, id: i64) -> rusqlite::Result<Vec<LostRow>> {
    lost(c, "WHERE v.id = ?1", id)
}

/// Tài liệu đang sửa dở trong lần sửa `session_id`.
pub fn lost_by_session(c: &Connection, session_id: &str) -> rusqlite::Result<Vec<LostRow>> {
    lost(c, "JOIN edit_sessions e ON e.document_id = d.id AND e.base_revision_id = v.id WHERE e.id = ?1", session_id)
}

/// Tên các Sách dùng ảnh bìa này.
pub fn books_with_cover(c: &Connection, hash: &str) -> rusqlite::Result<Vec<String>> {
    c.prepare("SELECT title FROM books WHERE cover_hash = ?1")?.query_map([hash], |r| r.get(0))?.collect()
}
