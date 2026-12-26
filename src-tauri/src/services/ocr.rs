//! Đọc chữ trong ảnh của PDF scan (US-50), để tìm được bên trong. Hệ điều hành đọc chữ, không cần mạng.
//!
//! Giao diện vẽ từng Trang rồi gửi điểm ảnh sang, vì pdf.js nằm ở đó. Xong Trang nào ghi Trang đó, nên dừng lúc nào
//! cũng được. Windows không có bộ đọc tiếng Việt: chữ cái đúng gần hết nhưng dấu thì sai, nên bỏ dấu luôn cho dễ đọc.
//! Tìm kiếm không kể dấu nên vẫn ra.

use super::reader::live_document;
use super::{Error, Library};
use crate::store::reader::OpenRow;
use crate::store::{Conn, ocr as sql};

impl Library {
    /// Các Trang chỉ có ảnh mà chưa đọc chữ của bản đang dùng. Chỉ PDF mới có.
    pub fn ocr_pending(&self, document_id: i64, revision_id: i64) -> Result<Vec<i64>, Error> {
        let c = self.db.conn();
        pending(c, &current(c, document_id, revision_id)?)
    }

    /// Ghi chữ vừa đọc được ở một Trang. Trang đã đọc rồi thì bỏ qua.
    pub fn add_ocr_text(&mut self, document_id: i64, revision_id: i64, page_no: i64, text: &str) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        let doc = current(&tx, document_id, revision_id)?;
        if !pending(&tx, &doc)?.contains(&page_no) {
            return Ok(());
        }
        let body = tidy(text);
        sql::mark(&tx, revision_id, page_no)?;
        if !body.is_empty() {
            sql::add_text(&tx, revision_id, page_no, &body)?;
        }
        tx.commit()?;
        Ok(())
    }
}

/// Số Trang chỉ có ảnh mà chưa đọc chữ.
pub(super) fn count(c: &Conn, doc: &OpenRow) -> Result<usize, Error> {
    Ok(pending(c, doc)?.len())
}

fn pending(c: &Conn, doc: &OpenRow) -> Result<Vec<i64>, Error> {
    if doc.kind != "pdf" {
        return Ok(Vec::new());
    }
    Ok(sql::pending(c, doc.revision_id, doc.page_count.unwrap_or(0))?)
}

/// Bản đang dùng của Tài liệu, phải đúng là `revision_id`.
fn current(c: &Conn, document_id: i64, revision_id: i64) -> Result<OpenRow, Error> {
    let doc = live_document(c, document_id)?;
    if doc.revision_id == revision_id { Ok(doc) } else { Err(Error::RevisionNotFound(revision_id)) }
}

/// Bỏ dấu, và sửa số bị đọc nhầm từ chữ: `6` là ơ hay ó, `0` là o, khi hai bên đều là chữ cái ("Tru6c", "h6a").
fn tidy(text: &str) -> String {
    use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};
    let plain: Vec<char> = text.trim().nfd().filter(|c| !is_combining_mark(*c)).collect();
    let letter = |i: Option<usize>| i.and_then(|i| plain.get(i)).is_some_and(|c| c.is_alphabetic());
    let fix = |(i, &c): (usize, &char)| match c {
        '6' | '0' if letter(i.checked_sub(1)) && letter(Some(i + 1)) => 'o',
        'đ' => 'd',
        'Đ' => 'D',
        _ => c,
    };
    plain.iter().enumerate().map(fix).collect()
}

#[cfg(test)]
mod tests;
