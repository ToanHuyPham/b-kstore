//! Nét bút (US-49, US-53): nét người dùng vẽ lên Tài liệu khi đọc. File gốc không đổi.
//!
//! Đọc theo Trang (PDF, slide, bản Đúng bố cục):
//! Nét bút nằm theo số Trang như Bookmark của PDF. Đổi bản file thì nét vẫn ở Trang đó; Trang không còn, hay Tài liệu
//! thành loại file khác, thì nét không hiện nhưng vẫn còn, về lại bản cũ thì thấy lại.
//!
//! Đọc theo chữ (.md, .txt, .html, .epub, Word ở Dễ đọc): nét bám vào đoạn chữ hay ảnh nằm dưới nó, xem `Anchor`. Giao diện
//! tìm lại đoạn chữ đó để đặt nét. Đổi bản file thì dò lại chỗ của đoạn chữ, chữ không còn thì nét không hiện nhưng vẫn còn.
//!
//! Ảnh dán (US-54) là một nét có `picture`: bám và dò lại y như nét, `points` là hai góc của ảnh.

use serde::{Deserialize, Serialize};

use super::bookmarks::marks;
use super::highlights::{Words, shown_texts};
use super::layout::{ViewMode, view_modes};
use super::reader::live_document;
use super::{Error, Library, text};
use crate::store::{Conn, Tx};
use crate::store::reader::OpenRow;
use crate::store::pictures;
use crate::store::strokes::{self as sql, StrokeRow};

/// Số điểm nhiều nhất của một nét. Giao diện đã bỏ bớt điểm thừa trước khi gửi.
const MAX_POINTS: usize = 2000;
/// Nét đi xa góc Trang, hay xa chỗ bám trong chữ, nhất, tính cả bốn phía. Nét vẽ được ra ngoài lề Trang.
/// Bằng `MAX_AWAY` trong `read/ink.ts`.
const MAX_AWAY: i64 = 100_000;
/// Đoạn chữ, hay địa chỉ ảnh, dài nhất để bám vào.
const MAX_QUOTE: usize = 1000;
const MAX_IMAGE_WIDTH: i64 = 1_000_000;
/// Đoạn chữ ngắn nhất còn dùng để tìm lại chỗ bám. Bằng `SHORTEST` trong `read/textInk.ts`.
const SHORTEST: usize = 8;

/// Màu bút. `Marker` là bút dạ: vàng, to, nhìn xuyên qua được.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Pen {
    Black,
    Red,
    Blue,
    Green,
    Marker,
}

impl Pen {
    const ALL: [(Pen, &str); 5] = [
        (Pen::Black, "black"),
        (Pen::Red, "red"),
        (Pen::Blue, "blue"),
        (Pen::Green, "green"),
        (Pen::Marker, "marker"),
    ];

    fn name(self) -> &'static str {
        Self::ALL.iter().find(|p| p.0 == self).map_or("black", |p| p.1)
    }

    fn of(name: &str) -> Self {
        Self::ALL.iter().find(|p| p.1 == name).map_or(Pen::Black, |p| p.0)
    }
}

/// Chỗ bám của nét trên chữ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Anchor {
    /// Ký tự đầu của đoạn chữ, gần đúng.
    pub char_offset: i64,
    /// Đoạn chữ ngay dưới nét. Khi bám vào ảnh thì là địa chỉ ảnh.
    pub quote: String,
    /// Bề ngang ảnh lúc vẽ, cùng đơn vị với `points`. `None` là bám vào chữ.
    pub image_width: Option<i64>,
}

/// Có đúng một trong hai: Trang, hoặc chỗ bám trong chữ.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct StrokePlace {
    pub page_no: Option<i64>,
    pub anchor: Option<Anchor>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Stroke {
    pub id: i64,
    #[serde(flatten)]
    pub place: StrokePlace,
    pub color: Pen,
    /// `[x, y, x, y, …]`. Trên Trang: đơn vị là một phần mười nghìn bề ngang Trang, ngoài Trang thì âm hay lớn hơn. Trên chữ: tính từ chỗ bám, 220 đơn vị là
    /// một cỡ chữ. Ảnh dán: `[trái, trên, phải, dưới]`.
    pub points: Vec<i64>,
    /// Mã băm của ảnh khi đây là Ảnh dán.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture: Option<String>,
}

/// Một nét trên chữ trong bản nháp của màn hình Viết.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DraftStroke {
    pub anchor: Anchor,
    pub color: Pen,
    pub points: Vec<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<String>,
}

impl From<DraftStroke> for Stroke {
    fn from(s: DraftStroke) -> Self {
        let place = StrokePlace { page_no: None, anchor: Some(s.anchor) };
        Stroke { id: 0, place, color: s.color, points: s.points, picture: s.picture }
    }
}

impl From<StrokeRow> for Stroke {
    fn from(s: StrokeRow) -> Self {
        let points = s.points.split(' ').filter_map(|n| n.parse().ok()).collect();
        let p = s.place;
        let anchor = p.char_offset.map(|char_offset| Anchor {
            char_offset,
            quote: p.quote.unwrap_or_default(),
            image_width: p.image_width,
        });
        let place = StrokePlace { page_no: p.page_no, anchor };
        Stroke { id: s.id, place, color: Pen::of(&s.color), points, picture: s.picture }
    }
}

impl Library {
    /// Nét bút của Tài liệu theo thứ tự vẽ, cả trên Trang lẫn trên chữ. Loại không vẽ được thì trống.
    pub fn strokes(&self, document_id: i64) -> Result<Vec<Stroke>, Error> {
        let c = self.db.conn();
        let doc = live_document(c, document_id)?;
        let (pages, words) = (has_pages(&doc), marks(&doc).text);
        let shown = |s: &StrokeRow| match s.place.page_no {
            Some(n) => pages && doc.page_count.is_none_or(|max| n <= max),
            None => words,
        };
        Ok(sql::of_document(c, document_id, &doc.kind)?.into_iter().filter(shown).map(Into::into).collect())
    }

    /// Thêm một nét, hay một Ảnh dán khi có `picture`, lên bản `revision_id`. Trả về mã của nó.
    pub fn add_stroke(
        &mut self,
        document_id: i64,
        revision_id: i64,
        place: StrokePlace,
        color: Pen,
        points: &[i64],
        picture: Option<&str>,
    ) -> Result<i64, Error> {
        let tx = self.db.transaction()?;
        let doc = live_document(&tx, document_id)?;
        if doc.revision_id != revision_id {
            return Err(Error::RevisionNotFound(revision_id));
        }
        let id = insert(&tx, &doc, document_id, place, color, points, picture)?;
        tx.commit()?;
        Ok(id)
    }

    /// Tẩy một nét, không qua Thùng rác. Hoàn tác là giao diện thêm lại nét đó.
    pub fn delete_stroke(&mut self, id: i64) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        let document_id = sql::document_of(&tx, id)?.ok_or(Error::StrokeNotFound(id))?;
        live_document(&tx, document_id)?;
        sql::delete(&tx, id)?;
        tx.commit()?;
        Ok(())
    }
}

/// Kiểm rồi ghi một nét của bản đang dùng `doc`.
fn insert(
    tx: &Tx<'_>,
    doc: &OpenRow,
    document_id: i64,
    place: StrokePlace,
    color: Pen,
    points: &[i64],
    picture: Option<&str>,
) -> Result<i64, Error> {
    check(tx, doc, &place, points, picture)?;
    let points = points.iter().map(i64::to_string).collect::<Vec<_>>().join(" ");
    Ok(sql::insert(tx, document_id, &doc.kind, &place.into(), color.name(), &points, picture)?)
}

/// Nét có vẽ được, ảnh có dán được lên Tài liệu này không.
fn check(c: &Conn, doc: &OpenRow, place: &StrokePlace, points: &[i64], picture: Option<&str>) -> Result<(), Error> {
    let inside = |p: &[i64]| p.len() == 2 && p.iter().all(|v| (-MAX_AWAY..=MAX_AWAY).contains(v));
    let drawn = !points.is_empty() && points.len() <= MAX_POINTS * 2 && points.chunks(2).all(inside);
    let fits = match (place.page_no, &place.anchor) {
        (Some(n), None) => has_pages(doc) && n >= 1 && doc.page_count.is_none_or(|max| n <= max),
        (None, Some(a)) => {
            marks(doc).text
                && a.char_offset >= 0
                && text::char_count(&a.quote) <= MAX_QUOTE
                && a.image_width.is_none_or(|w| (1..=MAX_IMAGE_WIDTH).contains(&w))
        }
        _ => false,
    };
    let framed = match (picture, points) {
        (None, _) => true,
        (Some(hash), &[left, top, right, bottom]) => left < right && top < bottom && pictures::exists(c, hash)?,
        _ => false,
    };
    if drawn && fits && framed { Ok(()) } else { Err(Error::PositionInvalid) }
}

/// Kiểm các nét của bản nháp trước khi cất.
pub(super) fn check_draft(c: &Conn, doc: &OpenRow, strokes: &[DraftStroke]) -> Result<(), Error> {
    strokes.iter().try_for_each(|s| {
        let place = StrokePlace { page_no: None, anchor: Some(s.anchor.clone()) };
        check(c, doc, &place, &s.points, s.picture.as_deref())
    })
}

/// Thay mọi nét trên chữ của Tài liệu bằng các nét của bản nháp vừa Xong.
pub(super) fn replace_on_text(tx: &Tx<'_>, document_id: i64, strokes: Vec<DraftStroke>) -> Result<(), Error> {
    let doc = live_document(tx, document_id)?;
    sql::delete_on_text(tx, document_id, &doc.kind)?;
    for s in strokes {
        let place = StrokePlace { page_no: None, anchor: Some(s.anchor) };
        insert(tx, &doc, document_id, place, s.color, &s.points, s.picture.as_deref())?;
    }
    Ok(())
}

impl From<StrokePlace> for sql::StrokePlace {
    fn from(p: StrokePlace) -> Self {
        let (char_offset, quote, image_width) = match p.anchor {
            Some(a) => (Some(a.char_offset), Some(a.quote), a.image_width),
            None => (None, None, None),
        };
        sql::StrokePlace { page_no: p.page_no, char_offset, quote, image_width }
    }
}

/// Dò lại chỗ bám của nét trên chữ theo bản đang dùng, gọi trong giao dịch vừa đổi bản. Chữ ở cuối đoạn bị sửa thì tìm
/// theo nửa đầu, rồi một phần tư đầu, giống giao diện (`read/textInk.ts`). Không thấy thì giữ chỗ cũ.
pub(super) fn refit(tx: &Tx<'_>, document_id: i64) -> Result<(), Error> {
    let doc = live_document(tx, document_id)?;
    if !marks(&doc).text {
        return Ok(());
    }
    let mut words = None;
    for s in sql::of_document(tx, document_id, &doc.kind)? {
        let (Some(was), Some(quote), None) = (s.place.char_offset, s.place.quote, s.place.image_width) else { continue };
        if words.is_none() {
            words = Some(Words::new(&doc, &shown_texts(tx, &doc)?));
        }
        let Some(words) = &words else { continue };
        if let Some(at) = starts(&quote).iter().find_map(|q| words.find(q, was)).filter(|at| *at != was) {
            sql::set_offset(tx, s.id, at)?;
        }
    }
    Ok(())
}

/// Cả đoạn, nửa đầu, một phần tư đầu, bỏ khoảng trắng.
fn starts(quote: &str) -> Vec<String> {
    let chars: Vec<char> = quote.chars().filter(|c| !c.is_whitespace()).collect();
    [1, 2, 4]
        .into_iter()
        .map(|n| chars.len().div_ceil(n))
        .enumerate()
        .filter(|(i, size)| *size >= if *i == 0 { 1 } else { SHORTEST })
        .map(|(_, size)| chars[..size].iter().collect())
        .collect()
}

/// Có chế độ xem theo Trang: PDF, và file Office có bản Đúng bố cục.
fn has_pages(doc: &OpenRow) -> bool {
    doc.kind == "pdf" || view_modes(&doc.kind, &doc.file_name, doc.has_layout).contains(&ViewMode::Layout)
}

#[cfg(test)]
mod tests;
