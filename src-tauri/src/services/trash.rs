//! Thùng rác: xóa, khôi phục, xóa hẳn (US-28, US-29, US-30).
//!
//! Tài liệu đang dùng thì Mục và Sách của nó cũng đang dùng. Mọi việc ở đây giữ đúng điều đó: xóa Mục hay Sách thì mọi
//! Tài liệu đang dùng bên trong đi cùng một lượt, khôi phục Tài liệu thì Mục và Sách trở lại theo.

use serde::Serialize;

use super::books::{BookDetail, live_book};
use super::office_edit;
use super::reader::live_document;
use super::revisions::{self, OldVersion, Restored};
use super::settings::{self, TRASH_DAYS};
use super::{Error, Library};
use crate::files;
use crate::store::trash::{self as sql, Doomed, NewItem, Table};
use crate::store::{Tx, books as books_sql, revisions as revisions_sql};

/// Một dòng của Thùng rác. Bản cũ của cùng một Tài liệu gom thành một dòng.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TrashLine {
    /// Các lượt xóa của dòng này. Chỉ dòng Bản cũ mới có nhiều hơn một.
    pub trash_ids: Vec<i64>,
    /// `book`, `section`, `document` hoặc `revision`.
    pub kind: String,
    /// Tên Sách, Mục hay Tài liệu. Xóa nhiều Tài liệu một lúc thì là tên cái đầu.
    pub label: String,
    /// Chỗ cũ: "Sách › Mục" với Tài liệu, tên Sách với Mục, trống với Sách.
    pub place: String,
    pub document_count: i64,
    /// Sách hay Mục đã trở lại theo một Tài liệu, dòng này là phần còn lại.
    pub partial: bool,
    /// Các Bản cũ, bản vừa bị thay đứng đầu. Trống với loại khác.
    pub versions: Vec<OldVersion>,
    pub deleted_at: String,
    /// Lúc bị xóa hẳn. Dòng Bản cũ thì là của bản sớm nhất.
    pub expires_at: String,
}

/// Sẽ mất gì, hoặc vừa mất gì, khi xóa hẳn.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Purged {
    pub document_count: usize,
    /// Bản cũ xóa riêng, Tài liệu vẫn còn.
    pub old_version_count: usize,
    /// Dung lượng lấy lại được: File gốc không còn ai dùng và Bản đọc của chúng.
    pub size_bytes: u64,
}

impl Library {
    /// Sách và mọi thứ đang dùng bên trong vào Thùng rác. Trả về `trash_id`.
    pub fn delete_book(&mut self, id: i64) -> Result<i64, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let tx = self.db.transaction()?;
        let book = live_book(&tx, id)?;
        let sections: Vec<i64> = books_sql::sections(&tx, id)?.iter().map(|s| s.id).collect();
        let documents = documents_in(&tx, &sections)?;
        let trash_id = trash(&tx, &NewItem { kind: "book", ..item(&book.title, "", days) }, &[id], &sections, &documents)?;
        tx.commit()?;
        Ok(trash_id)
    }

    /// Đưa Mục và các Tài liệu trong đó vào Thùng rác. Sách luôn còn ít nhất một Mục.
    pub fn delete_section(&mut self, id: i64) -> Result<BookDetail, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let tx = self.db.transaction()?;
        let section = books_sql::section(&tx, id)?.ok_or(Error::SectionNotFound(id))?;
        if books_sql::sections(&tx, section.book_id)?.len() <= 1 {
            return Err(Error::LastSection);
        }
        let book = live_book(&tx, section.book_id)?;
        let documents = documents_in(&tx, &[id])?;
        trash(&tx, &NewItem { kind: "section", ..item(&section.title, &book.title, days) }, &[], &[id], &documents)?;
        tx.commit()?;
        self.book(section.book_id)
    }

    /// Các Tài liệu `ids` vào Thùng rác trong một lượt. Một cái không xóa được thì không xóa cái nào. Trả về `trash_id`.
    pub fn delete_documents(&mut self, ids: &[i64]) -> Result<i64, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let tx = self.db.transaction()?;
        let mut documents: Vec<i64> = Vec::with_capacity(ids.len());
        for id in ids {
            live_document(&tx, *id)?;
            if !documents.contains(id) {
                documents.push(*id);
            }
        }
        let first = sql::place(&tx, *documents.first().ok_or(Error::DocumentNotFound(0))?)?;
        let place = format!("{} › {}", first.book, first.section);
        let trash_id = trash(&tx, &NewItem { kind: "document", ..item(&first.title, &place, days) }, &[], &[], &documents)?;
        tx.commit()?;
        Ok(trash_id)
    }

    /// Các dòng của Thùng rác, lượt xóa mới nhất đứng đầu.
    pub fn trash_lines(&self) -> Result<Vec<TrashLine>, Error> {
        let c = self.db.conn();
        let mut lines: Vec<TrashLine> = sql::items(c)?
            .into_iter()
            .map(|t| TrashLine {
                trash_ids: vec![t.id],
                kind: t.kind,
                label: t.label,
                place: t.place,
                document_count: t.document_count,
                partial: t.partial,
                versions: Vec::new(),
                deleted_at: t.deleted_at,
                expires_at: t.expires_at,
            })
            .collect();
        for d in sql::with_old_versions(c)? {
            let versions: Vec<OldVersion> =
                revisions_sql::old_revisions(c, d.document_id)?.into_iter().map(Into::into).collect();
            let expires_at = versions.iter().map(|v| v.expires_at.clone()).min().unwrap_or_default();
            lines.push(TrashLine {
                trash_ids: versions.iter().map(|v| v.trash_id).collect(),
                kind: "revision".into(),
                label: d.title,
                place: format!("{} › {}", d.book, d.section),
                document_count: 1,
                partial: false,
                deleted_at: versions[0].replaced_at.clone(),
                expires_at,
                versions,
            });
        }
        lines.sort_by(|a, b| (&b.deleted_at, &b.trash_ids).cmp(&(&a.deleted_at, &a.trash_ids)));
        Ok(lines)
    }

    /// Khôi phục dòng Thùng rác `trash_id`. Có `document_id` thì chỉ lấy Tài liệu đó ra, phần còn lại của dòng vẫn nằm
    /// trong Thùng rác. Dòng Bản cũ thì bản đó lên thay, bản đang dùng thành Bản cũ (US-41).
    pub fn restore_trash(&mut self, trash_id: i64, document_id: Option<i64>) -> Result<Restored, Error> {
        let gone = || Error::TrashItemNotFound(trash_id);
        if sql::kind(self.db.conn(), trash_id)?.ok_or_else(gone)? == "revision" {
            return self.restore_old_version(trash_id);
        }
        let tx = self.db.transaction()?;
        let mut documents = sql::members(&tx, Table::Documents, trash_id)?;
        let (mut sections, mut books) = (Vec::new(), Vec::new());
        match document_id {
            Some(id) => {
                documents.retain(|d| *d == id);
                if documents.is_empty() {
                    return Err(gone());
                }
            }
            None => {
                sections = sql::members(&tx, Table::Sections, trash_id)?;
                books = sql::members(&tx, Table::Books, trash_id)?;
            }
        }
        // Chỗ để báo và để mở: Sách, Mục hay Tài liệu đầu tiên của dòng này.
        let whole = (books.first().copied(), sections.first().copied());
        // Mục và Sách chứa chúng cũng trở lại, dù bị xóa ở lượt khác. Phần còn lại của lượt đó vẫn nằm trong Thùng rác.
        for id in &documents {
            sections.push(sql::place(&tx, *id)?.section_id);
        }
        for id in &sections {
            books.push(sql::book_of_section(&tx, *id)?);
        }
        sql::take_out(&tx, Table::Documents, &documents)?;
        sql::take_out(&tx, Table::Sections, &sections)?;
        sql::take_out(&tx, Table::Books, &books)?;
        sql::tidy(&tx)?;
        let restored = match whole {
            (Some(book_id), _) => Restored::book(book_id, sql::book_title(&tx, book_id)?),
            (None, Some(section_id)) => {
                let book_id = sql::book_of_section(&tx, section_id)?;
                Restored { section_id: Some(section_id), ..Restored::book(book_id, sql::book_title(&tx, book_id)?) }
            }
            (None, None) => Restored::document(sql::place(&tx, *documents.first().ok_or_else(gone)?)?, 0),
        };
        tx.commit()?;
        Ok(restored)
    }

    /// Xóa hẳn các dòng này thì mất gì. Không đổi gì.
    pub fn purge_preview(&self, trash_ids: &[i64]) -> Result<Purged, Error> {
        Ok(self.purged(&self.doomed(trash_ids)?))
    }

    /// Xóa hẳn các dòng này, không lấy lại được trong app. Dòng không còn thì bỏ qua. File gốc chỉ bị xóa khỏi đĩa khi
    /// không còn Tài liệu hay ảnh bìa nào dùng nó, kể cả trong Thùng rác.
    pub fn purge(&mut self, trash_ids: &[i64]) -> Result<Purged, Error> {
        let doomed = self.doomed(trash_ids)?;
        let purged = self.purged(&doomed);
        let tx = self.db.transaction()?;
        sql::delete(&tx, &doomed)?;
        tx.commit()?;
        // Dòng đã mất rồi mới xóa file. Xóa file không được thì lần mở app sau dọn.
        for (hash, _) in &doomed.blobs {
            report(files::remove_original(&self.path, hash));
        }
        for id in &doomed.revisions {
            report(files::remove_dir(&files::view_dir(&self.path, *id)));
        }
        for id in &doomed.sessions {
            report(files::remove_dir(&files::draft_dir(&self.path, id)));
        }
        Ok(purged)
    }

    /// Xóa hẳn mọi thứ đã quá hạn. Chạy lúc mở Thư viện.
    pub(super) fn purge_expired(&mut self) -> Result<(), Error> {
        let ids = sql::expired(self.db.conn())?;
        if !ids.is_empty() {
            self.purge(&ids)?;
        }
        Ok(())
    }

    /// Bản cũ mà lần sửa đang mở còn cần thì được chừa lại. Chỉ chọn đúng những bản đó thì báo đang được sửa.
    fn doomed(&self, trash_ids: &[i64]) -> Result<Doomed, Error> {
        let c = self.db.conn();
        let doomed = sql::doomed(c, trash_ids)?;
        if doomed == Doomed::default() {
            for id in trash_ids {
                if let Some(old) = revisions_sql::old_revision_in(c, *id)? {
                    revisions::replaceable(c, old.document_id)?;
                }
            }
        }
        Ok(doomed)
    }

    fn purged(&self, doomed: &Doomed) -> Purged {
        let originals: u64 = doomed.blobs.iter().map(|(_, size)| size).sum();
        let views: u64 = doomed.revisions.iter().map(|id| files::dir_size(&files::view_dir(&self.path, *id))).sum();
        Purged {
            document_count: doomed.documents.len(),
            old_version_count: doomed.old_versions,
            size_bytes: originals + views,
        }
    }
}

fn item<'a>(label: &'a str, place: &'a str, days: u32) -> NewItem<'a> {
    NewItem { kind: "", label, place, document_count: 0, reason: None, days }
}

fn documents_in(tx: &Tx<'_>, sections: &[i64]) -> Result<Vec<i64>, Error> {
    let mut all = Vec::new();
    for id in sections {
        all.extend(sql::live_documents_of_section(tx, *id)?);
    }
    Ok(all)
}

/// Mở một lượt xóa gồm các Sách, Mục, Tài liệu này. Tài liệu đang được sửa bằng Office thì chưa xóa được (US-40).
fn trash(tx: &Tx<'_>, item: &NewItem<'_>, books: &[i64], sections: &[i64], documents: &[i64]) -> Result<i64, Error> {
    if let Some(app) = office_edit::editing_among(tx, documents)? {
        return Err(Error::DocumentEditing(Some(app)));
    }
    let (trash_id, _) = sql::insert(tx, &NewItem { document_count: documents.len(), ..*item })?;
    sql::put(tx, Table::Books, books, trash_id)?;
    sql::put(tx, Table::Sections, sections, trash_id)?;
    sql::put(tx, Table::Documents, documents, trash_id)?;
    Ok(trash_id)
}

fn report(done: Result<(), files::FileError>) {
    if let Err(e) = done {
        eprintln!("Chưa xóa được file của thứ đã xóa hẳn: {e}");
    }
}

#[cfg(test)]
mod tests;
