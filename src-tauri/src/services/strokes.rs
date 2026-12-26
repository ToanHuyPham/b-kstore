//! Nét bút (US-49): nét người dùng vẽ lên Trang khi đọc PDF, slide và bản Đúng bố cục. File gốc không đổi.
//!
//! Nét bút nằm theo số Trang như Bookmark của PDF. Đổi bản file thì nét vẫn ở Trang đó; Trang không còn, hay Tài liệu
//! thành loại file khác, thì nét không hiện nhưng vẫn còn, về lại bản cũ thì thấy lại.

use serde::{Deserialize, Serialize};

use super::layout::{ViewMode, view_modes};
use super::reader::live_document;
use super::{Error, Library};
use crate::store::reader::OpenRow;
use crate::store::strokes::{self as sql, StrokeRow};

/// Số điểm nhiều nhất của một nét. Giao diện đã bỏ bớt điểm thừa trước khi gửi.
const MAX_POINTS: usize = 2000;
/// Bề ngang Trang, theo đơn vị của `points`.
const PAGE_WIDTH: i64 = 10_000;
/// Trang cao nhất, gấp mười bề ngang.
const MAX_HEIGHT: i64 = 100_000;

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

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Stroke {
    pub id: i64,
    pub page_no: i64,
    pub color: Pen,
    /// `[x, y, x, y, …]`, đơn vị là một phần mười nghìn bề ngang Trang.
    pub points: Vec<i64>,
}

impl From<StrokeRow> for Stroke {
    fn from(s: StrokeRow) -> Self {
        let points = s.points.split(' ').filter_map(|n| n.parse().ok()).collect();
        Stroke { id: s.id, page_no: s.page_no, color: Pen::of(&s.color), points }
    }
}

impl Library {
    /// Nét bút của Tài liệu theo thứ tự vẽ. Loại không đọc theo Trang thì trống.
    pub fn strokes(&self, document_id: i64) -> Result<Vec<Stroke>, Error> {
        let c = self.db.conn();
        let doc = live_document(c, document_id)?;
        if !has_pages(&doc) {
            return Ok(Vec::new());
        }
        let all = sql::of_document(c, document_id, &doc.kind)?;
        Ok(all.into_iter().filter(|s| doc.page_count.is_none_or(|max| s.page_no <= max)).map(Into::into).collect())
    }

    /// Thêm một nét lên Trang `page_no` của bản `revision_id`. Trả về mã của nét.
    pub fn add_stroke(
        &mut self,
        document_id: i64,
        revision_id: i64,
        page_no: i64,
        color: Pen,
        points: &[i64],
    ) -> Result<i64, Error> {
        let inside = |p: &[i64]| p.len() == 2 && (0..=PAGE_WIDTH).contains(&p[0]) && (0..=MAX_HEIGHT).contains(&p[1]);
        if points.is_empty() || points.len() > MAX_POINTS * 2 || !points.chunks(2).all(inside) {
            return Err(Error::PositionInvalid);
        }
        let tx = self.db.transaction()?;
        let doc = live_document(&tx, document_id)?;
        if doc.revision_id != revision_id {
            return Err(Error::RevisionNotFound(revision_id));
        }
        if !has_pages(&doc) || page_no < 1 || doc.page_count.is_some_and(|max| page_no > max) {
            return Err(Error::PositionInvalid);
        }
        let points = points.iter().map(i64::to_string).collect::<Vec<_>>().join(" ");
        let id = sql::insert(&tx, document_id, &doc.kind, page_no, color.name(), &points)?;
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

/// Có chế độ xem theo Trang: PDF, và file Office có bản Đúng bố cục.
fn has_pages(doc: &OpenRow) -> bool {
    doc.kind == "pdf" || view_modes(&doc.kind, &doc.file_name, doc.has_layout).contains(&ViewMode::Layout)
}

#[cfg(test)]
mod tests;
