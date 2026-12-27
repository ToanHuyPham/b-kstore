//! Đoạn tô (US-48): đoạn chữ người dùng tô màu, kèm ghi chú nếu muốn. File gốc không đổi.
//!
//! Đoạn tô nhớ chữ được tô và chỗ gần đúng của nó. Giao diện tìm lại đúng chữ đó quanh chỗ này để vẽ. Đổi bản file thì
//! tìm trong bản mới, không còn nguyên đoạn thì mất chỗ.

use serde::{Deserialize, Serialize};

use super::bookmarks::{Flat, marks, only_place};
use super::books::live_book;
use super::reader::{Position, checked, live_document};
use super::{Error, Library, text, view};
use crate::store::books as books_sql;
use crate::store::highlights::{self as sql, HighlightRow};
use crate::store::import::TextPart;
use crate::store::reader::OpenRow;
use crate::store::{Conn, Tx, revisions as revisions_sql};

/// Đoạn dài nhất tô được trong một lần, tính theo ký tự.
pub const MAX_QUOTE: usize = 5000;
/// Ghi chú dài nhất, tính theo ký tự.
pub const MAX_NOTE: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Color {
    Yellow,
    Green,
    Blue,
    Pink,
}

impl Color {
    const ALL: [(Color, &str); 4] =
        [(Color::Yellow, "yellow"), (Color::Green, "green"), (Color::Blue, "blue"), (Color::Pink, "pink")];

    fn name(self) -> &'static str {
        Self::ALL.iter().find(|c| c.0 == self).map_or("yellow", |c| c.1)
    }

    fn of(name: &str) -> Self {
        Self::ALL.iter().find(|c| c.1 == name).map_or(Color::Yellow, |c| c.0)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Highlight {
    pub id: i64,
    /// Trang, hoặc ký tự đầu của đoạn.
    pub position: Position,
    /// Chữ được tô.
    pub quote: String,
    pub color: Color,
    pub note: String,
    /// Bản đang dùng không còn đoạn chữ này: bấm vào thì mở đầu Tài liệu.
    pub is_lost: bool,
}

impl From<HighlightRow> for Highlight {
    fn from(h: HighlightRow) -> Self {
        let p = h.position;
        Highlight {
            id: h.id,
            position: Position { page_no: p.page_no, ratio: p.ratio, time_ms: None, char_offset: p.char_offset },
            quote: h.quote,
            color: Color::of(&h.color),
            note: h.note,
            is_lost: h.is_lost,
        }
    }
}

/// Kết quả `highlight_add`: Đoạn vừa tô, và cả danh sách theo thứ tự mới.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AddedHighlight {
    pub id: i64,
    pub highlights: Vec<Highlight>,
}

/// Các Đoạn tô của một Tài liệu, trong danh sách của cả Sách.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DocumentHighlights {
    pub document_id: i64,
    pub title: String,
    pub section_title: String,
    pub kind: Option<String>,
    pub highlights: Vec<Highlight>,
}

impl Library {
    /// Tô đoạn `quote` ở chỗ `position` của bản `revision_id`. Tô lại đúng đoạn đó thì chỉ đổi màu.
    pub fn add_highlight(
        &mut self,
        document_id: i64,
        revision_id: i64,
        position: Position,
        quote: &str,
        color: Color,
    ) -> Result<AddedHighlight, Error> {
        let place = checked(position)?;
        let quote = quote.split_whitespace().collect::<Vec<_>>().join(" ");
        if quote.is_empty() {
            return Err(Error::PositionInvalid);
        }
        if text::char_count(&quote) > MAX_QUOTE {
            return Err(Error::QuoteTooLong { max: MAX_QUOTE });
        }
        let tx = self.db.transaction()?;
        let doc = live_document(&tx, document_id)?;
        if doc.revision_id != revision_id {
            return Err(Error::RevisionNotFound(revision_id));
        }
        let place = only_place(&doc, place)?;
        if place.time_ms.is_some() {
            return Err(Error::PositionInvalid);
        }
        let same = sql::of_document(&tx, document_id)?
            .into_iter()
            .find(|h| !h.is_lost && h.position == place && h.quote == quote);
        let id = match same {
            Some(h) => {
                sql::update(&tx, h.id, Some(color.name()), None)?;
                h.id
            }
            None => sql::insert(&tx, document_id, &doc.kind, place, &quote, color.name())?,
        };
        let highlights = list(&tx, document_id)?;
        tx.commit()?;
        Ok(AddedHighlight { id, highlights })
    }

    /// Đổi màu, đổi ghi chú. `None` là giữ nguyên. Ghi chú giữ xuống dòng.
    pub fn update_highlight(&mut self, id: i64, color: Option<Color>, note: Option<&str>) -> Result<Vec<Highlight>, Error> {
        let note = note.map(text::clean_text);
        if note.as_deref().is_some_and(|n| text::char_count(n) > MAX_NOTE) {
            return Err(Error::NoteTooLong { max: MAX_NOTE });
        }
        let tx = self.db.transaction()?;
        let h = live_highlight(&tx, id)?;
        sql::update(&tx, id, color.map(Color::name), note.as_deref())?;
        let highlights = list(&tx, h.document_id)?;
        tx.commit()?;
        Ok(highlights)
    }

    /// Bỏ tô, không qua Thùng rác. Đoạn bỏ gần nhất còn nhớ tới khi tắt app, để Hoàn tác.
    pub fn delete_highlight(&mut self, id: i64) -> Result<Vec<Highlight>, Error> {
        let tx = self.db.transaction()?;
        let h = live_highlight(&tx, id)?;
        sql::delete(&tx, id)?;
        let highlights = list(&tx, h.document_id)?;
        tx.commit()?;
        self.deleted_highlight = Some(h);
        Ok(highlights)
    }

    /// Hoàn tác lần bỏ tô gần nhất.
    pub fn restore_highlight(&mut self, id: i64) -> Result<Vec<Highlight>, Error> {
        let h = self.deleted_highlight.clone().filter(|h| h.id == id).ok_or(Error::HighlightNotFound(id))?;
        let tx = self.db.transaction()?;
        live_document(&tx, h.document_id)?;
        sql::put_back(&tx, &h)?;
        // Tài liệu có thể vừa đổi bản file sau lúc xóa.
        refit(&tx, h.document_id)?;
        let highlights = list(&tx, h.document_id)?;
        tx.commit()?;
        self.deleted_highlight = None;
        Ok(highlights)
    }

    /// Mọi Đoạn tô trong Sách theo thứ tự Mục lục, để ôn lại. Tài liệu không có Đoạn tô thì không có mặt.
    pub fn book_highlights(&self, book_id: i64) -> Result<Vec<DocumentHighlights>, Error> {
        let c = self.db.conn();
        live_book(c, book_id)?;
        let sections = books_sql::sections(c, book_id)?;
        let mut all = Vec::new();
        for d in books_sql::documents(c, book_id)? {
            let highlights = list(c, d.id)?;
            if highlights.is_empty() {
                continue;
            }
            let section_title = sections.iter().find(|s| s.id == d.section_id).map(|s| s.title.clone()).unwrap_or_default();
            all.push(DocumentHighlights { document_id: d.id, title: d.title, section_title, kind: d.kind, highlights });
        }
        Ok(all)
    }
}

pub(super) fn list(c: &Conn, document_id: i64) -> Result<Vec<Highlight>, Error> {
    Ok(sql::of_document(c, document_id)?.into_iter().map(Into::into).collect())
}

fn live_highlight(c: &Conn, id: i64) -> Result<HighlightRow, Error> {
    let h = sql::find(c, id)?.ok_or(Error::HighlightNotFound(id))?;
    live_document(c, h.document_id)?;
    Ok(h)
}

/// Dò lại mọi Đoạn tô theo bản đang dùng, gọi trong giao dịch vừa đổi bản. Đoạn tô phải còn nguyên chữ, có nhiều chỗ
/// giống nhau thì lấy chỗ gần nhất. Với Trang thì tìm ở Trang gần nhất còn đoạn đó, để chèn thêm Trang không làm mất.
pub(super) fn refit(tx: &Tx<'_>, document_id: i64) -> Result<(), Error> {
    let all = sql::of_document(tx, document_id)?;
    if all.is_empty() {
        return Ok(());
    }
    let doc = live_document(tx, document_id)?;
    let can = marks(&doc);
    let texts = shown_texts(tx, &doc)?;
    let words = Words::new(&doc, &texts);
    let pages: Vec<(i64, String)> =
        texts.iter().filter_map(|t| Some((i64::from(t.page_no?), squeeze(&t.body, is_ink)))).collect();
    for h in all {
        let mut place = h.position;
        let found = if h.kind != doc.kind {
            false
        } else if let Some(was) = place.char_offset {
            let at = can.text.then(|| words.find(&h.quote, was)).flatten();
            place.char_offset = at.or(place.char_offset);
            at.is_some()
        } else if let Some(was) = place.page_no {
            let quote = squeeze(&h.quote, is_ink);
            if !can.pages {
                false
            } else if pages.is_empty() {
                // Chữ của Word lấy từ chế độ Dễ đọc, không biết nằm ở Trang nào.
                doc.page_count.is_none_or(|max| was <= max)
            } else {
                let near = pages.iter().filter(|(_, body)| body.contains(&quote)).min_by_key(|(n, _)| n.abs_diff(was));
                place.page_no = near.map(|(n, _)| *n).or(place.page_no);
                near.is_some()
            }
        } else {
            false
        };
        if (place, !found) != (h.position, h.is_lost) {
            sql::set_place(tx, h.id, place, !found)?;
        }
    }
    Ok(())
}

/// Chữ của bản đang dùng như người đọc thấy. `doc_texts` của .md là chữ trong file, nên phải bỏ dấu Markdown.
pub(super) fn shown_texts(c: &Conn, doc: &OpenRow) -> Result<Vec<TextPart>, Error> {
    let mut texts = revisions_sql::texts(c, doc.revision_id)?;
    if doc.kind == "md" {
        texts.iter_mut().for_each(|t| t.body = view::markdown_text(&t.body));
    }
    Ok(texts)
}

/// Tìm lại một đoạn chữ người dùng đã chọn trên màn hình.
pub(super) struct Words {
    flat: Flat,
    is_md: bool,
}

impl Words {
    pub(super) fn new(doc: &OpenRow, texts: &[TextPart]) -> Self {
        Words { flat: Flat::new(texts), is_md: doc.kind == "md" }
    }

    /// Chỗ gần `near` nhất trong file còn nguyên đoạn `quote`.
    pub(super) fn find(&self, quote: &str, near: i64) -> Option<i64> {
        // Khối code có dòng trống bị chia ra nhiều đoạn, dấu trong đó có thể bị hiểu nhầm là dấu Markdown.
        let has_letters = quote.chars().any(char::is_alphanumeric);
        let keep = if self.is_md && has_letters { char::is_alphanumeric } else { is_ink };
        self.flat.find_whole(quote, near as u64, keep).map(|n| n as i64)
    }
}

/// Không phải khoảng trắng. So như vậy thì chữ xuống dòng khác nhau vẫn khớp, như giao diện làm (`read/passages.ts`).
fn is_ink(c: char) -> bool {
    !c.is_whitespace()
}

/// Chỉ giữ các ký tự cần so.
pub(super) fn squeeze(s: &str, keep: fn(char) -> bool) -> String {
    use unicode_normalization::UnicodeNormalization;
    s.nfc().filter(|c| keep(*c)).collect()
}

#[cfg(test)]
mod tests;
