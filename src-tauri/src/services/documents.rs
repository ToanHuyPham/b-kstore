//! Đổi tên, xếp thứ tự và chuyển Tài liệu (US-25, US-26). Chỉ đổi Mục lục: File gốc, Bookmark, Chỗ đang đọc và
//! Trạng thái đọc gắn với Tài liệu nên tự đi theo.

use super::books::{BookDetail, clean_title};
use super::import::live_section;
use super::reader::live_document;
use super::{Error, Library, text};
use crate::store::{books as sql, edit as edit_sql};

impl Library {
    pub fn rename_document(&mut self, id: i64, title: &str) -> Result<BookDetail, Error> {
        let title = clean_title(title)?;
        let tx = self.db.transaction()?;
        let doc = live_document(&tx, id)?;
        // Bản nháp đang mở giữ tên riêng, bấm Xong thì tên đó thành tên Tài liệu.
        edit_sql::rename_draft(&tx, id, &doc.title, &title)?;
        edit_sql::set_title(&tx, id, &title, &text::fold(&title))?;
        tx.commit()?;
        self.book(doc.book_id)
    }

    /// Đưa các Tài liệu `ids`, theo đúng thứ tự đó, vào Mục `section_id`: đứng trước Tài liệu `before`, hoặc ở cuối Mục.
    pub fn move_documents(&mut self, ids: &[i64], section_id: i64, before: Option<i64>) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        live_section(&tx, section_id)?;
        let mut moved: Vec<i64> = Vec::with_capacity(ids.len());
        for id in ids {
            live_document(&tx, *id)?;
            if !moved.contains(id) {
                moved.push(*id);
            }
        }
        // Có cả Tài liệu trong Thùng rác, để khôi phục thì vẫn về giữa hai Tài liệu cũ.
        let all = sql::section_document_ids(&tx, section_id)?;
        let at = match before {
            Some(b) => all.iter().position(|id| *id == b).ok_or(Error::DocumentNotFound(b))?,
            None => all.len(),
        };
        let stays = |list: &[i64]| list.iter().copied().filter(|id| !moved.contains(id)).collect::<Vec<_>>();
        let order = [stays(&all[..at]), moved.clone(), stays(&all[at..])].concat();
        sql::place_documents(&tx, section_id, &order)?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
