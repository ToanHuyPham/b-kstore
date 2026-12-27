//! Bookmark (US-21), và dò lại Bookmark khi Tài liệu đổi bản file (US-27, US-38, US-40, US-41).
//!
//! PDF, slide và bản Đúng bố cục đánh dấu theo Trang, âm thanh và video theo giây, loại khác theo ký tự. Bookmark theo
//! ký tự giữ thêm một đoạn chữ từ chỗ đó trở đi. Đổi bản file thì tìm lại đoạn này trong bản mới, nên chèn hay bớt chữ
//! ở phía trước không làm lệch.

use serde::Serialize;

use super::layout::{ViewMode, view_modes};
use super::reader::{Position, checked, live_document};
use super::{Error, Library, highlights, strokes, text};
use crate::store::bookmarks::{self as sql, BookmarkRow};
use crate::store::import::TextPart;
use crate::store::reader::{OpenRow, Position as Place};
use crate::store::{Conn, Tx, revisions as revisions_sql};

/// Ghi chú dài nhất, tính theo ký tự.
pub const MAX_NOTE: usize = 200;
/// Đoạn chữ giữ lại của một Bookmark, tính theo ký tự.
const QUOTE: usize = 120;
/// Khúc ngắn nhất còn dùng để dò. Ngắn hơn thì dễ trúng chỗ khác.
const SHORTEST: usize = 24;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Bookmark {
    pub id: i64,
    pub position: Position,
    /// Đoạn chữ ở chỗ đánh dấu. Trống với Trang, giây, hay chỗ không có chữ.
    pub quote: String,
    pub note: String,
    /// Không còn đúng vị trí: bấm vào thì mở đầu Tài liệu.
    pub is_lost: bool,
}

impl From<BookmarkRow> for Bookmark {
    fn from(b: BookmarkRow) -> Self {
        let p = b.position;
        Bookmark {
            id: b.id,
            position: Position { page_no: p.page_no, ratio: p.ratio, time_ms: p.time_ms, char_offset: p.char_offset },
            quote: b.quote,
            note: b.note,
            is_lost: b.is_lost,
        }
    }
}

/// Kết quả `bookmark_add`: Bookmark vừa đánh dấu, và cả danh sách theo thứ tự mới.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Added {
    pub id: i64,
    pub bookmarks: Vec<Bookmark>,
}

impl Library {
    /// Đánh dấu chỗ `position` của bản `revision_id`. Chỗ đó có Bookmark rồi thì trả Bookmark đó.
    pub fn add_bookmark(&mut self, document_id: i64, revision_id: i64, position: Position) -> Result<Added, Error> {
        let place = checked(position)?;
        let tx = self.db.transaction()?;
        let doc = live_document(&tx, document_id)?;
        // Bản khác vừa lên thay trong lúc màn hình Đọc còn mở bản này: vị trí không còn đúng với bản đang dùng.
        if doc.revision_id != revision_id {
            return Err(Error::RevisionNotFound(revision_id));
        }
        let place = only_place(&doc, place)?;
        let same = sql::of_document(&tx, document_id)?.into_iter().find(|b| !b.is_lost && b.position == place);
        let id = match same {
            Some(b) => b.id,
            None => {
                let quote = match place.char_offset {
                    Some(at) => Flat::new(&revisions_sql::texts(&tx, revision_id)?).quote(at as u64),
                    None => String::new(),
                };
                sql::insert(&tx, document_id, &doc.kind, place, &quote)?
            }
        };
        let bookmarks = list(&tx, document_id)?;
        tx.commit()?;
        Ok(Added { id, bookmarks })
    }

    /// Sửa ghi chú. Xuống dòng và khoảng trắng thừa được gộp thành một dấu cách.
    pub fn set_bookmark_note(&mut self, id: i64, note: &str) -> Result<Vec<Bookmark>, Error> {
        let note = text::clean_name(note);
        if text::char_count(&note) > MAX_NOTE {
            return Err(Error::NoteTooLong { max: MAX_NOTE });
        }
        let tx = self.db.transaction()?;
        let b = live_bookmark(&tx, id)?;
        sql::set_note(&tx, id, &note)?;
        let bookmarks = list(&tx, b.document_id)?;
        tx.commit()?;
        Ok(bookmarks)
    }

    /// Xóa hẳn, không qua Thùng rác. Bookmark xóa gần nhất còn nhớ tới khi tắt app, để Hoàn tác.
    pub fn delete_bookmark(&mut self, id: i64) -> Result<Vec<Bookmark>, Error> {
        let tx = self.db.transaction()?;
        let b = live_bookmark(&tx, id)?;
        sql::delete(&tx, id)?;
        let bookmarks = list(&tx, b.document_id)?;
        tx.commit()?;
        self.deleted_bookmark = Some(b);
        Ok(bookmarks)
    }

    /// Hoàn tác lần xóa gần nhất.
    pub fn restore_bookmark(&mut self, id: i64) -> Result<Vec<Bookmark>, Error> {
        let b = self.deleted_bookmark.clone().filter(|b| b.id == id).ok_or(Error::BookmarkNotFound(id))?;
        let tx = self.db.transaction()?;
        live_document(&tx, b.document_id)?;
        sql::put_back(&tx, &b)?;
        // Tài liệu có thể vừa đổi bản file sau lúc xóa.
        refit(&tx, b.document_id)?;
        let bookmarks = list(&tx, b.document_id)?;
        tx.commit()?;
        self.deleted_bookmark = None;
        Ok(bookmarks)
    }
}

pub(super) fn list(c: &Conn, document_id: i64) -> Result<Vec<Bookmark>, Error> {
    Ok(sql::of_document(c, document_id)?.into_iter().map(Into::into).collect())
}

fn live_bookmark(c: &Conn, id: i64) -> Result<BookmarkRow, Error> {
    let b = sql::find(c, id)?.ok_or(Error::BookmarkNotFound(id))?;
    live_document(c, b.document_id)?;
    Ok(b)
}

/// Tài liệu đọc theo gì: chữ, Trang, giây. Word có thể vừa theo chữ vừa theo Trang. Ảnh và bảng tính thì không có gì.
pub(super) struct Marks {
    pub(super) text: bool,
    pub(super) pages: bool,
    time: bool,
}

pub(super) fn marks(doc: &OpenRow) -> Marks {
    let modes = view_modes(&doc.kind, &doc.file_name, doc.has_layout);
    let (mut text, mut pages, mut time) = (false, false, false);
    match doc.kind.as_str() {
        "word" | "slide" => (text, pages) = (modes.contains(&ViewMode::Flow), modes.contains(&ViewMode::Layout)),
        "pdf" => pages = true,
        "audio" | "video" => time = true,
        "sheet" | "image" | "diagram" => {}
        _ => text = true,
    }
    Marks { text, pages, time }
}

/// Chỉ giữ cột hợp với loại Tài liệu.
pub(super) fn only_place(doc: &OpenRow, p: Place) -> Result<Place, Error> {
    let can = marks(doc);
    if !can.text && !can.pages && !can.time {
        return Err(Error::NotBookmarkable);
    }
    match p {
        Place { char_offset: Some(_), .. } if can.text => Ok(Place { char_offset: p.char_offset, ..Default::default() }),
        Place { page_no: Some(n), .. } if can.pages && doc.page_count.is_none_or(|max| n <= max) => {
            Ok(Place { page_no: p.page_no, ratio: Some(p.ratio.unwrap_or(0.0)), ..Default::default() })
        }
        Place { time_ms: Some(_), .. } if can.time => Ok(Place { time_ms: p.time_ms, ..Default::default() }),
        _ => Err(Error::PositionInvalid),
    }
}

/// Dò lại mọi Bookmark theo bản đang dùng, gọi trong giao dịch vừa đổi bản. Trang thì theo số Trang, giây thì giữ nguyên,
/// chữ thì theo đoạn chữ xung quanh. Bookmark đã mất chỗ từ trước cũng được dò, nên dùng lại Bản cũ thì nó đúng trở lại.
/// Đoạn tô và Nét bút trên chữ cũng được dò lại ở đây. Trả về số Bookmark vừa mất chỗ.
pub(super) fn refit(tx: &Tx<'_>, document_id: i64) -> Result<u32, Error> {
    highlights::refit(tx, document_id)?;
    strokes::refit(tx, document_id)?;
    let all = sql::of_document(tx, document_id)?;
    if all.is_empty() {
        return Ok(0);
    }
    let doc = live_document(tx, document_id)?;
    let can = marks(&doc);
    let mut words = None;
    let mut newly_lost = 0;
    for b in all {
        let mut at = b.position.char_offset;
        let found = if b.kind != doc.kind {
            false
        } else if let Some(was) = at {
            if can.text && words.is_none() {
                words = Some(Flat::new(&revisions_sql::texts(tx, doc.revision_id)?));
            }
            let place = words.as_ref().filter(|_| can.text).and_then(|w| w.find(&b.quote, was as u64));
            at = place.map(|n| n as i64).or(at);
            // Đầu một Tài liệu không có chữ thì vẫn là đầu Tài liệu.
            place.is_some() || (can.text && was == 0 && b.quote.is_empty())
        } else if let Some(page) = b.position.page_no {
            can.pages && doc.page_count.is_none_or(|max| page <= max)
        } else {
            can.time
        };
        if (at, !found) != (b.position.char_offset, b.is_lost) {
            sql::set_place(tx, b.id, at, !found)?;
        }
        newly_lost += u32::from(!found && !b.is_lost);
    }
    Ok(newly_lost)
}

/// Chữ của một bản file nối thành một dòng, khoảng trắng liền nhau gộp thành một dấu cách, kèm đường về vị trí trong file.
pub(super) struct Flat {
    text: String,
    parts: Vec<Part>,
}

struct Part {
    /// Byte đầu trong `text`.
    from: usize,
    /// Số ký tự trong `text`.
    chars: u64,
    /// Ký tự đầu trong file, và số ký tự tới đoạn sau. Trong file còn có dấu Markdown nên thường dài hơn `chars`.
    start: u64,
    span: u64,
}

impl Flat {
    pub(super) fn new(texts: &[TextPart]) -> Self {
        let mut sorted: Vec<&TextPart> = texts.iter().collect();
        sorted.sort_by_key(|p| p.char_start);
        let (mut text, mut parts) = (String::new(), Vec::<Part>::new());
        for p in sorted {
            let body = p.body.split_whitespace().collect::<Vec<_>>().join(" ");
            if body.is_empty() {
                continue;
            }
            if let Some(last) = parts.last_mut() {
                last.span = (p.char_start - last.start).max(1);
                text.push(' ');
            }
            let chars = body.chars().count() as u64;
            parts.push(Part { from: text.len(), chars, start: p.char_start, span: chars });
            text.push_str(&body);
        }
        Flat { text, parts }
    }

    /// `QUOTE` ký tự từ chỗ `at` của file, bắt đầu ở đầu một từ. Trống khi bản này không có chữ.
    fn quote(&self, at: u64) -> String {
        let Some((p, byte)) = self.byte_of(at) else { return String::new() };
        self.text[self.word_start(p, byte)..].chars().take(QUOTE).collect::<String>().trim_end().to_owned()
    }

    /// Byte trong `text` của chỗ `at` trong file, và đoạn chứa nó.
    fn byte_of(&self, at: u64) -> Option<(&Part, usize)> {
        let p = self.parts.iter().rfind(|p| p.start <= at).or(self.parts.first())?;
        let inside = (at.saturating_sub(p.start) * p.chars / p.span).min(p.chars - 1);
        let byte = self.text[p.from..].char_indices().nth(inside as usize).map_or(p.from, |(i, _)| p.from + i);
        Some((p, byte))
    }

    /// Đoạn `quote` nay nằm ở đâu trong file. Tìm nguyên đoạn trước, không có thì từng nửa, rồi từng phần tư, để chữ sửa
    /// ngay tại chỗ đánh dấu vẫn tìm ra. Có nhiều chỗ giống nhau thì lấy chỗ gần `near` nhất.
    fn find(&self, quote: &str, near: u64) -> Option<u64> {
        let chars: Vec<char> = quote.chars().collect();
        let (_, near) = self.byte_of(near)?;
        [1, 2, 4].into_iter().filter(|n| *n == 1 || chars.len() / n >= SHORTEST).find_map(|n| {
            let size = chars.len().div_ceil(n);
            chars.chunks(size).enumerate().filter(|(_, c)| n == 1 || c.len() >= SHORTEST).find_map(|(i, chunk)| {
                let piece: String = chunk.iter().collect();
                if piece.trim().is_empty() {
                    return None;
                }
                let before: usize = chars[..i * size].iter().map(|c| c.len_utf8()).sum();
                let (byte, _) = self.text.match_indices(&piece).min_by_key(|(byte, _)| byte.abs_diff(near + before))?;
                Some(self.place(byte, before))
            })
        })
    }

    /// Chỗ gần `near` nhất trong file còn nguyên đoạn `quote`, chỉ so các ký tự mà `keep` giữ lại.
    pub(super) fn find_whole(&self, quote: &str, near: u64, keep: fn(char) -> bool) -> Option<u64> {
        let (_, near) = self.byte_of(near)?;
        let (all, quote) = (highlights::squeeze(&self.text, keep), highlights::squeeze(quote, keep));
        let near = highlights::squeeze(&self.text[..near], keep).len();
        let (byte, _) = all.match_indices(&quote).min_by_key(|(byte, _)| byte.abs_diff(near))?;
        let before = all[..byte].chars().count();
        let (byte, _) = self.text.char_indices().filter(|(_, c)| keep(*c)).nth(before)?;
        Some(self.place(byte, 0))
    }

    /// Vị trí trong file của chỗ đứng trước `byte` chừng `back` byte.
    fn place(&self, byte: usize, back: usize) -> u64 {
        let mut byte = byte.saturating_sub(back);
        while !self.text.is_char_boundary(byte) {
            byte -= 1;
        }
        // Dấu cách giữa hai đoạn tính vào đoạn trước.
        let p = &self.parts[self.parts.partition_point(|p| p.from <= byte).saturating_sub(1)];
        let byte = if back > 0 { self.word_start(p, byte) } else { byte };
        let inside = self.text[p.from..byte].chars().count() as u64;
        p.start + (inside * p.span).div_ceil(p.chars).min(p.span)
    }

    fn word_start(&self, p: &Part, byte: usize) -> usize {
        self.text[p.from..byte].rfind(' ').map_or(p.from, |i| p.from + i + 1)
    }
}

#[cfg(test)]
mod tests;
