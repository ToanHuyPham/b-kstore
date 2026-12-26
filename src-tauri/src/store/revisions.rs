//! Câu SQL của Bản cũ: đổi bản đang dùng, danh sách Bản cũ, chữ để dò lại Chỗ đang đọc.

use rusqlite::{Connection, OptionalExtension, params};

use super::import::TextPart;

/// Giờ hiện tại theo UTC, dạng ISO 8601 có mili giây.
const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Một Bản cũ của Tài liệu, cùng dòng Thùng rác của nó.
#[derive(Debug, Clone)]
pub struct OldRow {
    pub revision_id: i64,
    pub trash_id: i64,
    pub document_id: i64,
    pub kind: String,
    pub file_name: String,
    pub size_bytes: u64,
    /// `edited`, `office`, `replaced` hoặc `restored`.
    pub reason: String,
    pub replaced_at: String,
    pub expires_at: String,
}

/// Bản đang dùng thành Bản cũ, nằm trong Thùng rác `days` ngày. `place` là "Sách › Mục". Trả về ngày hết hạn.
pub fn retire(c: &Connection, id: i64, label: &str, place: &str, reason: &str, days: u32) -> rusqlite::Result<String> {
    let (trash_id, expires_at): (i64, String) = c.query_row(
        &format!(
            "INSERT INTO trash_items (kind, label, place, document_count, reason, deleted_at, expires_at)
             VALUES ('revision', ?1, ?2, 1, ?4, {NOW}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ?3 || ' days'))
             RETURNING id, expires_at"
        ),
        params![label, place, days, reason],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    c.execute("UPDATE revisions SET trash_id = ?2 WHERE id = ?1", [id, trash_id])?;
    c.execute(
        &format!("UPDATE documents SET updated_at = {NOW} WHERE id = (SELECT document_id FROM revisions WHERE id = ?1)"),
        [id],
    )?;
    Ok(expires_at)
}

/// Bản cũ thành bản đang dùng. Bản đang dùng trước đó phải `retire` rồi.
pub fn bring_back(c: &Connection, old: &OldRow) -> rusqlite::Result<()> {
    c.execute("UPDATE revisions SET trash_id = NULL WHERE id = ?1", [old.revision_id])?;
    c.execute("DELETE FROM trash_items WHERE id = ?1", [old.trash_id])?;
    Ok(())
}

/// Xóa hẳn một Bản cũ cùng dòng Thùng rác của nó.
pub fn delete_old(c: &Connection, revision_id: i64) -> rusqlite::Result<()> {
    let trash_id: Option<i64> =
        c.query_row("DELETE FROM revisions WHERE id = ?1 AND trash_id IS NOT NULL RETURNING trash_id", [revision_id], |r| r.get(0))
            .optional()?;
    if let Some(trash_id) = trash_id {
        c.execute("DELETE FROM trash_items WHERE id = ?1", [trash_id])?;
    }
    Ok(())
}

const OLD: &str = "SELECT v.id, t.id, v.document_id, v.kind, v.file_name, f.size_bytes, t.reason, t.deleted_at, t.expires_at
     FROM revisions v JOIN trash_items t ON t.id = v.trash_id JOIN blobs f ON f.hash = v.blob_hash";

fn old_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<OldRow> {
    Ok(OldRow {
        revision_id: r.get(0)?,
        trash_id: r.get(1)?,
        document_id: r.get(2)?,
        kind: r.get(3)?,
        file_name: r.get(4)?,
        size_bytes: r.get::<_, i64>(5)? as u64,
        reason: r.get(6)?,
        replaced_at: r.get(7)?,
        expires_at: r.get(8)?,
    })
}

/// Các Bản cũ của Tài liệu, bản vừa bị thay đứng đầu.
pub fn old_revisions(c: &Connection, document_id: i64) -> rusqlite::Result<Vec<OldRow>> {
    let mut stmt = c.prepare(&format!("{OLD} WHERE v.document_id = ?1 ORDER BY t.deleted_at DESC, t.id DESC"))?;
    stmt.query_map([document_id], old_row)?.collect()
}

/// Bản cũ `revision_id`. `None` khi không có, hoặc nó là bản đang dùng.
pub fn old_revision(c: &Connection, revision_id: i64) -> rusqlite::Result<Option<OldRow>> {
    c.query_row(&format!("{OLD} WHERE v.id = ?1"), [revision_id], old_row).optional()
}

/// Bản cũ nằm ở dòng Thùng rác `trash_id`.
pub fn old_revision_in(c: &Connection, trash_id: i64) -> rusqlite::Result<Option<OldRow>> {
    c.query_row(&format!("{OLD} WHERE t.id = ?1 AND t.kind = 'revision'"), [trash_id], old_row).optional()
}

/// Tài liệu có đang được sửa không, trong app hay bằng Office.
pub fn is_editing(c: &Connection, document_id: i64) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS (SELECT 1 FROM edit_sessions WHERE document_id = ?1)", [document_id], |r| r.get(0))
}

/// Chữ của một bản, theo thứ tự.
pub fn texts(c: &Connection, revision_id: i64) -> rusqlite::Result<Vec<TextPart>> {
    let mut stmt = c.prepare("SELECT page_no, char_start, body FROM doc_texts WHERE revision_id = ?1 ORDER BY seq")?;
    stmt.query_map([revision_id], |r| {
        Ok(TextPart { page_no: r.get(0)?, char_start: r.get::<_, i64>(1)? as u64, body: r.get(2)? })
    })?
    .collect()
}
