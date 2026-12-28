//! Câu SQL của Nét bút.

use rusqlite::{Connection, OptionalExtension, params};

/// Chỗ của nét: Trang, hoặc chỗ bám trong chữ.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct StrokePlace {
    pub page_no: Option<i64>,
    pub char_offset: Option<i64>,
    /// Đoạn chữ, hoặc địa chỉ ảnh khi có `image_width`.
    pub quote: Option<String>,
    pub image_width: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StrokeRow {
    pub id: i64,
    pub place: StrokePlace,
    pub color: String,
    /// "x y x y …". Ảnh dán: "trái trên phải dưới".
    pub points: String,
    /// Mã băm của ảnh khi đây là Ảnh dán.
    pub picture: Option<String>,
}

/// Các Nét bút vẽ lúc Tài liệu là loại file `kind`, theo thứ tự vẽ.
pub fn of_document(c: &Connection, document_id: i64, kind: &str) -> rusqlite::Result<Vec<StrokeRow>> {
    let mut stmt = c.prepare(
        "SELECT id, page_no, char_offset, quote, image_width, color, points, picture FROM strokes
         WHERE document_id = ?1 AND kind = ?2 ORDER BY id",
    )?;
    stmt.query_map(params![document_id, kind], |r| {
        let place =
            StrokePlace { page_no: r.get(1)?, char_offset: r.get(2)?, quote: r.get(3)?, image_width: r.get(4)? };
        Ok(StrokeRow { id: r.get(0)?, place, color: r.get(5)?, points: r.get(6)?, picture: r.get(7)? })
    })?
    .collect()
}

/// Thêm Nét bút mới. Trả về `id`.
pub fn insert(
    c: &Connection,
    document_id: i64,
    kind: &str,
    place: &StrokePlace,
    color: &str,
    points: &str,
    picture: Option<&str>,
) -> rusqlite::Result<i64> {
    let StrokePlace { page_no, char_offset, quote, image_width } = place;
    c.query_row(
        "INSERT INTO strokes (document_id, kind, page_no, char_offset, quote, image_width, color, points, picture, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) RETURNING id",
        params![document_id, kind, page_no, char_offset, quote, image_width, color, points, picture],
        |r| r.get(0),
    )
}

/// Tài liệu có Nét bút này.
pub fn document_of(c: &Connection, id: i64) -> rusqlite::Result<Option<i64>> {
    c.query_row("SELECT document_id FROM strokes WHERE id = ?1", [id], |r| r.get(0)).optional()
}

/// Chỗ mới sau khi đổi bản file.
pub fn set_offset(c: &Connection, id: i64, char_offset: i64) -> rusqlite::Result<()> {
    c.execute("UPDATE strokes SET char_offset = ?2 WHERE id = ?1", params![id, char_offset])?;
    Ok(())
}

/// Xóa mọi nét trên chữ, vẽ lúc Tài liệu là loại file `kind`. Nét trên Trang thì giữ.
pub fn delete_on_text(c: &Connection, document_id: i64, kind: &str) -> rusqlite::Result<()> {
    c.execute("DELETE FROM strokes WHERE document_id = ?1 AND kind = ?2 AND char_offset IS NOT NULL", params![document_id, kind])?;
    Ok(())
}

pub fn delete(c: &Connection, id: i64) -> rusqlite::Result<()> {
    c.execute("DELETE FROM strokes WHERE id = ?1", [id])?;
    Ok(())
}
