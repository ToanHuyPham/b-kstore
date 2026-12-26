//! Bản cũ: danh sách, dùng lại, và giữ Chỗ đang đọc khi đổi bản (US-27, US-41).
//!
//! Mỗi Tài liệu có đúng một bản đang dùng. Sửa, Thay file hay dùng lại Bản cũ đều cho bản đang dùng vào Thùng rác
//! rồi mới đưa bản khác lên, trong cùng một giao dịch, nên lỗi ở bước nào thì bản đang dùng vẫn như trước.

use serde::Serialize;

use super::layout::{self, ViewMode};
use super::office_edit::editing_app;
use super::reader::live_document;
use super::settings::{self, TRASH_DAYS};
use super::{Error, Library, bookmarks};
use crate::store::import::TextPart;
use crate::store::reader::{self as reader_sql, OpenRow, Position};
use crate::store::revisions::{self as sql, OldRow};
use crate::store::trash::{self, PlaceRow};
use crate::store::{Conn, Tx};

/// Vì sao một bản thành Bản cũ.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Reason {
    /// Bấm Xong sau khi sửa trong app.
    Edited,
    /// Bấm Lưu trong Office.
    Office,
    /// Thay file.
    Replaced,
    /// Dùng lại một Bản cũ khác.
    Restored,
}

impl Reason {
    fn as_str(self) -> &'static str {
        match self {
            Reason::Edited => "edited",
            Reason::Office => "office",
            Reason::Replaced => "replaced",
            Reason::Restored => "restored",
        }
    }
}

/// Một dòng trong danh sách Bản cũ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OldVersion {
    pub revision_id: i64,
    /// Dòng Thùng rác, để dùng lại bằng `trash_restore`.
    pub trash_id: i64,
    pub kind: String,
    pub file_name: String,
    pub size_bytes: u64,
    /// `edited`, `office`, `replaced` hoặc `restored`.
    pub reason: String,
    /// Lúc bị thay.
    pub replaced_at: String,
    /// Lúc bị xóa hẳn.
    pub expires_at: String,
}

impl From<OldRow> for OldVersion {
    fn from(r: OldRow) -> Self {
        OldVersion {
            revision_id: r.revision_id,
            trash_id: r.trash_id,
            kind: r.kind,
            file_name: r.file_name,
            size_bytes: r.size_bytes,
            reason: r.reason,
            replaced_at: r.replaced_at,
            expires_at: r.expires_at,
        }
    }
}

/// Kết quả `trash_restore`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Restored {
    pub book_id: i64,
    /// Trống khi khôi phục cả Sách.
    pub section_id: Option<i64>,
    /// Trống khi khôi phục cả Sách hay cả Mục. Nhiều Tài liệu thì là cái đầu.
    pub document_id: Option<i64>,
    /// "Sách › Mục" với Tài liệu, tên Sách với Mục và Sách.
    pub place: String,
    /// Số Bookmark vừa không còn đúng vị trí, chỉ khi dùng lại Bản cũ.
    pub lost_bookmarks: u32,
}

impl Restored {
    pub(super) fn book(book_id: i64, title: String) -> Self {
        Restored { book_id, section_id: None, document_id: None, place: title, lost_bookmarks: 0 }
    }

    pub(super) fn document(at: PlaceRow, lost_bookmarks: u32) -> Self {
        Restored {
            book_id: at.book_id,
            section_id: Some(at.section_id),
            document_id: Some(at.document_id),
            place: format!("{} › {}", at.book, at.section),
            lost_bookmarks,
        }
    }
}

impl Library {
    /// Các Bản cũ của Tài liệu, bản vừa bị thay đứng đầu.
    pub fn old_versions(&self, document_id: i64) -> Result<Vec<OldVersion>, Error> {
        live_document(self.db.conn(), document_id)?;
        Ok(sql::old_revisions(self.db.conn(), document_id)?.into_iter().map(Into::into).collect())
    }

    /// Bản cũ ở dòng Thùng rác `trash_id` lên thay, bản đang dùng thành Bản cũ.
    pub(super) fn restore_old_version(&mut self, trash_id: i64) -> Result<Restored, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let tx = self.db.transaction()?;
        let old = sql::old_revision_in(&tx, trash_id)?.ok_or(Error::TrashItemNotFound(trash_id))?;
        let current = replaceable(&tx, old.document_id)?;
        retire(&tx, &current, Reason::Restored, days)?;
        sql::bring_back(&tx, &old)?;
        keep_place(&tx, old.document_id, &current)?;
        let lost_bookmarks = bookmarks::refit(&tx, old.document_id)?;
        let at = trash::place(&tx, old.document_id)?;
        tx.commit()?;
        Ok(Restored::document(at, lost_bookmarks))
    }
}

/// Tài liệu đổi bản đang dùng được: không nằm trong Thùng rác và không đang được sửa.
pub(super) fn replaceable(c: &Conn, document_id: i64) -> Result<OpenRow, Error> {
    let row = live_document(c, document_id)?;
    if sql::is_editing(c, document_id)? {
        return Err(Error::DocumentEditing(editing_app(c, &row, document_id)?));
    }
    Ok(row)
}

/// Bản đang dùng `row` vào Thùng rác `days` ngày. Trả về ngày hết hạn.
pub(super) fn retire(tx: &Tx<'_>, row: &OpenRow, reason: Reason, days: u32) -> Result<String, Error> {
    let place = format!("{} › {}", row.book_title, row.section_title);
    Ok(sql::retire(tx, row.revision_id, &row.title, &place, reason.as_str(), days)?)
}

/// Sau khi đổi bản: Chỗ đang đọc nào còn đúng trong bản mới thì giữ, không còn thì về đầu Tài liệu.
/// `old` là Tài liệu lúc bản trước còn được dùng. Trạng thái đọc và chế độ xem không đổi.
pub(super) fn keep_place(tx: &Tx<'_>, document_id: i64, old: &OpenRow) -> Result<(), Error> {
    let new = live_document(tx, document_id)?;
    let was = old.position;
    if was == Position::default() {
        return Ok(());
    }
    let mut place = Position::default();
    if new.kind == old.kind {
        place = was;
        // Trong bảng tính, `page_no` là số sheet ở Dễ đọc nhưng là số Trang ở Đúng bố cục.
        let paged = mode(old) == mode(&new) || new.kind != "sheet";
        let known = mode(&new) != Some(ViewMode::Layout) || new.kind == "slide";
        let inside = was.page_no.is_none_or(|n| !known || new.page_count.is_none_or(|max| n <= max));
        if !paged || !inside {
            (place.page_no, place.ratio) = (None, None);
        }
        if let Some(at) = was.char_offset.filter(|_| old.revision_id != new.revision_id) {
            place.char_offset = relocate(&sql::texts(tx, old.revision_id)?, at as u64, &sql::texts(tx, new.revision_id)?)
                .map(|n| n as i64);
        }
    }
    Ok(reader_sql::set_place(tx, document_id, place)?)
}

fn mode(row: &OpenRow) -> Option<ViewMode> {
    layout::current_mode(&layout::view_modes(&row.kind, &row.file_name, row.has_layout), row.view_mode.as_deref())
}

/// Chỗ `at` của bản trước nằm ở đâu trong bản mới: tìm đoạn đang đọc, không còn thì đoạn gần nhất phía trước còn giữ
/// nguyên chữ. Nhiều đoạn giống nhau thì lấy đoạn có thứ tự gần nhất. `None` khi không còn đoạn nào.
fn relocate(old: &[TextPart], at: u64, new: &[TextPart]) -> Option<u64> {
    let reading = old.iter().rposition(|p| p.char_start <= at)?;
    (0..=reading).rev().find_map(|i| {
        let body = old[i].body.trim();
        if body.is_empty() {
            return None;
        }
        let (_, found) = new.iter().enumerate().filter(|(_, p)| p.body.trim() == body).min_by_key(|(j, _)| j.abs_diff(i))?;
        let inside = if i == reading { (at - old[i].char_start).min(found.body.chars().count() as u64) } else { 0 };
        Some(found.char_start + inside)
    })
}

#[cfg(test)]
mod tests;
