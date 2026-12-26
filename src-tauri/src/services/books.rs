//! Sách, Mục, Nhãn và ảnh bìa (US-04 tới US-08).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::edit::Draft;
use super::settings::{self, BooksSort, MAX_COVER_MB, TRASH_DAYS};
use super::{Error, Library, office_edit, text};
use crate::files;
use crate::store::books::{self as sql, BookRow, BooksOrder};
use crate::store::{Conn, Tx};

pub const MAX_TITLE: usize = 200;
pub const MAX_DESCRIPTION: usize = 500;
pub const MAX_TAG_NAME: usize = 30;
pub const MAX_TAGS_PER_BOOK: usize = 10;
/// Tên Mục có sẵn trong Sách mới, để thêm file được ngay.
pub const FIRST_SECTION: &str = "Nội dung";

/// Màu nền của bìa tự vẽ. Sách mới lấy màu ít Sách dùng nhất, để các bìa cạnh nhau khác màu.
pub const COVER_COLORS: [&str; 8] =
    ["#1F4E79", "#B5372E", "#1F5C4A", "#E79AA0", "#F3F1EA", "#1C1B1A", "#8CC0D6", "#22303C"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tag {
    pub id: i64,
    pub name: String,
}

/// Một Sách trong danh sách Sách.
#[derive(Debug, Clone, Serialize)]
pub struct BookSummary {
    pub id: i64,
    pub title: String,
    pub description: String,
    /// Có giá trị là có ảnh bìa, giao diện nạp qua `bookdoc://cover/{id}`.
    pub cover_hash: Option<String>,
    /// Màu của bìa tự vẽ, dùng khi không có ảnh bìa.
    pub cover_color: String,
    pub tags: Vec<Tag>,
    pub document_count: i64,
    pub done_count: i64,
    pub created_at: String,
    pub last_read_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReadStatus {
    Unread,
    Reading,
    Done,
}

impl ReadStatus {
    /// Trạng thái đọc không có cột riêng: suy ra từ lần đọc gần nhất và lúc đọc xong.
    pub(super) fn of(last_read_at: Option<&str>, finished_at: Option<&str>) -> Self {
        match (finished_at, last_read_at) {
            (Some(_), _) => ReadStatus::Done,
            (None, Some(_)) => ReadStatus::Reading,
            (None, None) => ReadStatus::Unread,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DocumentItem {
    pub id: i64,
    pub title: String,
    pub status: ReadStatus,
    /// Loại file: `pdf`, `md`, `txt`, `image`… như cột `revisions.kind`.
    pub kind: Option<String>,
    /// Số Trang của PDF.
    pub page_count: Option<i64>,
    /// Có chữ để tìm bên trong. PDF scan thì không.
    pub has_text: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Section {
    pub id: i64,
    pub title: String,
    pub documents: Vec<DocumentItem>,
}

/// Thông tin Sách và Mục lục.
#[derive(Debug, Clone, Serialize)]
pub struct BookDetail {
    #[serde(flatten)]
    pub book: BookSummary,
    pub sections: Vec<Section>,
    /// Tài liệu đọc gần nhất trong Sách, cho nút Đọc tiếp ở màn hình Sách.
    pub last_document_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TagSummary {
    pub id: i64,
    pub name: String,
    /// Số Sách đang dùng Nhãn này, không tính Sách trong Thùng rác.
    pub book_count: i64,
}

/// Tài liệu cho nút Đọc tiếp.
#[derive(Debug, Clone, Serialize)]
pub struct ContinueReading {
    pub document_id: i64,
    pub document_title: String,
    pub book_id: i64,
    pub book_title: String,
    pub kind: Option<String>,
    /// Trang đang đọc của PDF, slide, hay thứ tự sheet. Bảng tính ở Đúng bố cục thì không có.
    pub page_no: Option<i64>,
    pub page_count: Option<i64>,
    /// Mili giây đang dở của âm thanh, video.
    pub time_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Home {
    /// `None` khi chưa từng đọc Tài liệu nào.
    pub continue_reading: Option<ContinueReading>,
    /// Bài viết dở từ lần tắt app giữa chừng (US-39).
    pub drafts: Vec<Draft>,
}

/// Tên, mô tả và Nhãn của Sách, như người dùng gõ trong hộp Tạo Sách hay Sửa Sách.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct BookInput {
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

impl Library {
    /// Màn hình chính: Tài liệu để Đọc tiếp.
    pub fn home(&self) -> Result<Home, Error> {
        let last = sql::last_read(self.db.conn(), None)?;
        Ok(Home {
            continue_reading: last.map(|r| ContinueReading {
                document_id: r.document_id,
                document_title: r.document_title,
                book_id: r.book_id,
                book_title: r.book_title,
                kind: r.kind,
                page_no: r.page_no,
                page_count: r.page_count,
                time_ms: r.time_ms,
            }),
            drafts: self.drafts()?,
        })
    }

    /// Danh sách Sách theo cách xếp đã lưu, lọc theo Nhãn nếu có.
    pub fn books(&self, tag_id: Option<i64>) -> Result<Vec<BookSummary>, Error> {
        let c = self.db.conn();
        let order = match self.settings()?.books_sort {
            BooksSort::Recent => BooksOrder::Recent,
            BooksSort::Title => BooksOrder::Title,
        };
        let rows = sql::list_books(c, tag_id, order)?;
        let mut tags: HashMap<i64, Vec<Tag>> = HashMap::new();
        for (book_id, t) in sql::book_tags(c, None)? {
            tags.entry(book_id).or_default().push(Tag { id: t.id, name: t.name });
        }
        Ok(rows
            .into_iter()
            .map(|row| {
                let book_tags = tags.remove(&row.id).unwrap_or_default();
                summary(row, book_tags)
            })
            .collect())
    }

    /// Thông tin Sách và Mục lục.
    pub fn book(&self, id: i64) -> Result<BookDetail, Error> {
        book_detail(self.db.conn(), id)
    }

    /// Tạo Sách kèm Mục "Nội dung". Gọi lại cùng `request_id` thì nhận lại Sách đã tạo, không tạo thêm.
    pub fn create_book(&mut self, request_id: &str, input: &BookInput) -> Result<BookDetail, Error> {
        if let Some(&id) = self.created_books.get(request_id) {
            return self.book(id);
        }
        let (title, description) = clean_book_fields(input)?;
        let tx = self.db.transaction()?;
        let color = pick_cover_color(&sql::cover_colors(&tx)?);
        let id = sql::insert_book(&tx, &title, &text::fold(&title), &description, color)?;
        let tag_ids = resolve_tags(&tx, &input.tags)?;
        sql::set_book_tags(&tx, id, &tag_ids)?;
        sql::insert_section(&tx, id, FIRST_SECTION, &text::fold(FIRST_SECTION))?;
        tx.commit()?;
        self.created_books.insert(request_id.to_owned(), id);
        self.book(id)
    }

    /// Đổi tên, mô tả và toàn bộ Nhãn của Sách. Nhãn không còn Sách nào dùng thì xóa luôn.
    pub fn update_book(&mut self, id: i64, input: &BookInput) -> Result<BookDetail, Error> {
        let (title, description) = clean_book_fields(input)?;
        let tx = self.db.transaction()?;
        live_book(&tx, id)?;
        sql::update_book(&tx, id, &title, &text::fold(&title), &description)?;
        let tag_ids = resolve_tags(&tx, &input.tags)?;
        sql::set_book_tags(&tx, id, &tag_ids)?;
        sql::delete_unused_tags(&tx)?;
        tx.commit()?;
        self.book(id)
    }

    /// Đặt ảnh bìa từ file `source`, hoặc bỏ ảnh bìa khi `source` là `None`.
    /// Ảnh được chép vào `originals/`; file ban đầu của người dùng giữ nguyên.
    pub fn set_cover(&mut self, id: i64, source: Option<&Path>) -> Result<BookDetail, Error> {
        live_book(self.db.conn(), id)?;
        let new = match source {
            None => None,
            Some(path) => {
                let max_mb = settings::read(self.db.conn(), MAX_COVER_MB)?;
                let bytes = read_cover(path, max_mb)?;
                let hash = files::sha256_hex(&bytes);
                files::store_original(&self.path, &hash, &bytes)?;
                Some((hash, bytes.len() as u64))
            }
        };
        let new_hash = new.as_ref().map(|(h, _)| h.as_str());
        let tx = self.db.transaction()?;
        let old = sql::cover_hash(&tx, id)?;
        if let Some((hash, size)) = &new {
            sql::insert_blob(&tx, hash, *size)?;
        }
        sql::set_cover(&tx, id, new_hash)?;
        let unused = match old {
            Some(old) if Some(old.as_str()) != new_hash => sql::delete_blob_if_unused(&tx, &old)?.then_some(old),
            _ => None,
        };
        tx.commit()?;
        if let Some(old) = unused {
            // Database đã không còn trỏ tới file này. Xóa không được thì chỉ dư một file, không hỏng gì.
            let _ = files::remove_original(&self.path, &old);
        }
        self.book(id)
    }

    /// File ảnh bìa của Sách và kiểu MIME của nó, để protocol `bookdoc://cover/` trả về.
    pub fn cover_file(&self, book_id: i64) -> Result<Option<(PathBuf, &'static str)>, Error> {
        let Some(hash) = sql::cover_hash(self.db.conn(), book_id)? else {
            return Ok(None);
        };
        let path = files::original_path(&self.path, &hash);
        let head = files::read_range(&path, 0, 16).unwrap_or_default();
        Ok(Some((path, image_mime(&head).unwrap_or("application/octet-stream"))))
    }

    /// Mọi Nhãn kèm số Sách.
    pub fn tags(&self) -> Result<Vec<TagSummary>, Error> {
        Ok(sql::list_tags(self.db.conn())?
            .into_iter()
            .map(|t| TagSummary { id: t.id, name: t.name, book_count: t.book_count })
            .collect())
    }

    /// Đổi tên Nhãn: mọi Sách có Nhãn này đổi theo. Chỉ đổi hoa thường thì vẫn là Nhãn đó.
    pub fn rename_tag(&mut self, id: i64, name: &str) -> Result<Tag, Error> {
        let name = clean_tag_name(name)?;
        let key = text::tag_key(&name);
        let tx = self.db.transaction()?;
        sql::tag(&tx, id)?.ok_or(Error::TagNotFound(id))?;
        if let Some(other) = sql::tag_by_key(&tx, &key)?
            && other.id != id
        {
            return Err(Error::TagExists(other.name));
        }
        sql::rename_tag(&tx, id, &name, &key)?;
        tx.commit()?;
        Ok(Tag { id, name })
    }

    /// Xóa Nhãn: chỉ gỡ Nhãn khỏi các Sách, Sách giữ nguyên. Không qua Thùng rác.
    pub fn delete_tag(&mut self, id: i64) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        if sql::delete_tag(&tx, id)? == 0 {
            return Err(Error::TagNotFound(id));
        }
        tx.commit()?;
        Ok(())
    }

    /// Thêm Mục vào cuối Sách.
    pub fn create_section(&mut self, book_id: i64, title: &str) -> Result<BookDetail, Error> {
        let title = clean_title(title)?;
        let tx = self.db.transaction()?;
        live_book(&tx, book_id)?;
        sql::insert_section(&tx, book_id, &title, &text::fold(&title))?;
        tx.commit()?;
        self.book(book_id)
    }

    pub fn rename_section(&mut self, id: i64, title: &str) -> Result<BookDetail, Error> {
        let title = clean_title(title)?;
        let tx = self.db.transaction()?;
        let section = sql::section(&tx, id)?.ok_or(Error::SectionNotFound(id))?;
        sql::rename_section(&tx, id, &title, &text::fold(&title))?;
        tx.commit()?;
        self.book(section.book_id)
    }

    /// Lưu thứ tự Mục. `ids` phải là đúng các Mục đang có của Sách, mỗi Mục một lần.
    pub fn reorder_sections(&mut self, book_id: i64, ids: &[i64]) -> Result<BookDetail, Error> {
        let tx = self.db.transaction()?;
        live_book(&tx, book_id)?;
        let mut current: Vec<i64> = sql::sections(&tx, book_id)?.iter().map(|s| s.id).collect();
        let mut wanted = ids.to_vec();
        current.sort_unstable();
        wanted.sort_unstable();
        if current != wanted {
            return Err(Error::SectionsMismatch);
        }
        sql::set_section_positions(&tx, ids)?;
        tx.commit()?;
        self.book(book_id)
    }

    /// Đưa Mục và các Tài liệu trong đó vào Thùng rác. Sách luôn còn ít nhất một Mục.
    pub fn delete_section(&mut self, id: i64) -> Result<BookDetail, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let tx = self.db.transaction()?;
        let section = sql::section(&tx, id)?.ok_or(Error::SectionNotFound(id))?;
        if sql::sections(&tx, section.book_id)?.len() <= 1 {
            return Err(Error::LastSection);
        }
        if let Some(app) = office_edit::editing_in_section(&tx, id)? {
            return Err(Error::DocumentEditing(Some(app)));
        }
        let book = live_book(&tx, section.book_id)?;
        sql::trash_section(&tx, &section, &book.title, days)?;
        tx.commit()?;
        self.book(section.book_id)
    }
}

fn summary(row: BookRow, tags: Vec<Tag>) -> BookSummary {
    BookSummary {
        id: row.id,
        title: row.title,
        description: row.description,
        cover_hash: row.cover_hash,
        cover_color: row.cover_color,
        tags,
        document_count: row.document_count,
        done_count: row.done_count,
        created_at: row.created_at,
        last_read_at: row.last_read_at,
    }
}

/// Sách đang dùng, không có hoặc đang trong Thùng rác thì báo `BookNotFound`.
fn live_book(c: &Conn, id: i64) -> Result<BookRow, Error> {
    sql::book(c, id)?.ok_or(Error::BookNotFound(id))
}

fn book_detail(c: &Conn, id: i64) -> Result<BookDetail, Error> {
    let row = live_book(c, id)?;
    let tags = sql::book_tags(c, Some(id))?.into_iter().map(|(_, t)| Tag { id: t.id, name: t.name }).collect();
    let mut sections: Vec<Section> = sql::sections(c, id)?
        .into_iter()
        .map(|s| Section { id: s.id, title: s.title, documents: Vec::new() })
        .collect();
    for d in sql::documents(c, id)? {
        let status = ReadStatus::of(d.last_read_at.as_deref(), d.finished_at.as_deref());
        if let Some(s) = sections.iter_mut().find(|s| s.id == d.section_id) {
            s.documents.push(DocumentItem {
                id: d.id,
                title: d.title,
                status,
                kind: d.kind,
                page_count: d.page_count,
                has_text: d.has_text,
            });
        }
    }
    let last_document_id = sql::last_read(c, Some(id))?.map(|r| r.document_id);
    Ok(BookDetail { book: summary(row, tags), sections, last_document_id })
}

/// Tên Sách, tên Mục hay tên Tài liệu: 1 đến 200 ký tự sau khi bỏ khoảng trắng thừa.
pub(super) fn clean_title(title: &str) -> Result<String, Error> {
    let title = text::clean_name(title);
    match text::char_count(&title) {
        1..=MAX_TITLE => Ok(title),
        _ => Err(Error::TitleInvalid { max: MAX_TITLE }),
    }
}

fn clean_book_fields(input: &BookInput) -> Result<(String, String), Error> {
    let title = clean_title(&input.title)?;
    let description = text::clean_text(&input.description);
    if text::char_count(&description) > MAX_DESCRIPTION {
        return Err(Error::DescriptionTooLong { max: MAX_DESCRIPTION });
    }
    Ok((title, description))
}

fn clean_tag_name(name: &str) -> Result<String, Error> {
    let name = text::clean_name(name);
    match text::char_count(&name) {
        1..=MAX_TAG_NAME => Ok(name),
        _ => Err(Error::TagNameInvalid { max: MAX_TAG_NAME }),
    }
}

/// Từ tên Nhãn ra `id` của Nhãn. Không phân biệt hoa thường: đã có "Học" thì "học" dùng lại Nhãn cũ.
/// Nhãn chưa có thì tạo. Trùng nhau trong danh sách thì tính một.
fn resolve_tags(tx: &Tx<'_>, names: &[String]) -> Result<Vec<i64>, Error> {
    let mut wanted: Vec<(String, String)> = Vec::new();
    for name in names {
        let name = clean_tag_name(name)?;
        let key = text::tag_key(&name);
        if !wanted.iter().any(|(k, _)| *k == key) {
            wanted.push((key, name));
        }
    }
    if wanted.len() > MAX_TAGS_PER_BOOK {
        return Err(Error::TooManyTags { max: MAX_TAGS_PER_BOOK });
    }
    wanted
        .iter()
        .map(|(key, name)| match sql::tag_by_key(tx, key)? {
            Some(tag) => Ok(tag.id),
            None => Ok(sql::insert_tag(tx, name, key)?),
        })
        .collect()
}

/// Màu ít Sách dùng nhất; bằng nhau thì lấy màu đứng trước trong bảng màu.
fn pick_cover_color(used: &[String]) -> &'static str {
    COVER_COLORS
        .iter()
        .min_by_key(|c| used.iter().filter(|u| u.eq_ignore_ascii_case(c)).count())
        .expect("bảng màu không trống")
}

/// Đọc ảnh bìa: đuôi .png, .jpg, .jpeg, .webp, nội dung đúng là ảnh PNG, JPG hay WEBP, không trống,
/// không lớn hơn `max_mb` MB. Không mở được file thì báo lỗi đọc ghi.
fn read_cover(path: &Path, max_mb: u64) -> Result<Vec<u8>, Error> {
    let invalid = || Error::CoverInvalid { max_mb };
    let ext = path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !matches!(ext.as_deref(), Some("png" | "jpg" | "jpeg" | "webp")) {
        return Err(invalid());
    }
    let bytes = files::read_at_most(path, max_mb * 1024 * 1024)?.ok_or_else(invalid)?;
    if image_mime(&bytes).is_none() {
        return Err(invalid());
    }
    Ok(bytes)
}

/// Kiểu ảnh nhận ra từ vài byte đầu: PNG, JPG hoặc WEBP.
fn image_mime(head: &[u8]) -> Option<&'static str> {
    if head.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if head.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if head.len() >= 12 && head.starts_with(b"RIFF") && &head[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::settings::SettingsChange;
    use tempfile::TempDir;

    /// Thư viện mẫu trong %TEMP%, ngoài OneDrive.
    struct Fixture {
        dir: TempDir,
        lib: Library,
        next_request: u32,
    }

    impl Fixture {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("BookStore");
            std::fs::create_dir(&path).unwrap();
            let lib = Library::create_for_test(&path);
            Fixture { dir, lib, next_request: 0 }
        }

        fn create(&mut self, title: &str, tags: &[&str]) -> BookDetail {
            self.try_create(title, "", tags).unwrap()
        }

        fn try_create(&mut self, title: &str, description: &str, tags: &[&str]) -> Result<BookDetail, Error> {
            self.next_request += 1;
            let input = input(title, description, tags);
            self.lib.create_book(&format!("req-{}", self.next_request), &input)
        }

        /// Tắt app rồi mở lại.
        fn reopen(&mut self) {
            self.lib = Library::reopen_for_test(&self.lib.path.clone());
        }

        fn titles(&self, tag_id: Option<i64>) -> Vec<String> {
            self.lib.books(tag_id).unwrap().into_iter().map(|b| b.title).collect()
        }

        fn sql(&mut self, sql: &str) {
            self.lib.db.conn().execute_batch(sql).unwrap();
        }

        /// Thêm `n` Tài liệu vào Mục, trả về `id` theo thứ tự.
        fn add_documents(&mut self, section_id: i64, n: usize) -> Vec<i64> {
            (0..n)
                .map(|i| {
                    let c = self.lib.db.conn();
                    c.execute(
                        "INSERT INTO documents (section_id, title, title_norm, position, created_at, updated_at)
                         VALUES (?1, ?2, ?2, ?3, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z')",
                        rusqlite::params![section_id, format!("Tài liệu {i}"), i as i64 + 1],
                    )
                    .unwrap();
                    c.last_insert_rowid()
                })
                .collect()
        }

        /// Ghi Chỗ đang đọc: `finished` là Đã đọc.
        fn read(&mut self, document_id: i64, at: &str, finished: bool) {
            self.lib
                .db
                .conn()
                .execute(
                    "INSERT INTO reading_states (document_id, last_read_at, finished_at) VALUES (?1, ?2, ?3)",
                    rusqlite::params![document_id, at, finished.then_some(at)],
                )
                .unwrap();
        }

        fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
            let path = self.dir.path().join(name);
            std::fs::write(&path, bytes).unwrap();
            path
        }
    }

    fn input(title: &str, description: &str, tags: &[&str]) -> BookInput {
        BookInput { title: title.into(), description: description.into(), tags: tags.iter().map(|t| t.to_string()).collect() }
    }

    fn tag_names(book: &BookSummary) -> Vec<&str> {
        book.tags.iter().map(|t| t.name.as_str()).collect()
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
    const JPG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10, b'J', b'F', b'I', b'F'];
    const WEBP: &[u8] = b"RIFF\x1a\0\0\0WEBPVP8 ";
    const GIF: &[u8] = b"GIF89a\x01\0\x01\0";

    // US-04: xem danh sách Sách

    #[test]
    fn moi_sach_co_so_tai_lieu_va_so_da_doc() {
        let mut f = Fixture::new();
        let book = f.create("Học Docker", &[]);
        let docs = f.add_documents(book.sections[0].id, 12);
        for (i, id) in docs.iter().enumerate() {
            match i {
                0..5 => f.read(*id, "2026-12-25T01:00:00.000Z", true),
                5 => f.read(*id, "2026-12-25T02:00:00.000Z", false),
                _ => {}
            }
        }
        let listed = &f.lib.books(None).unwrap()[0];
        assert_eq!((listed.document_count, listed.done_count), (12, 5));
        assert_eq!(listed.last_read_at.as_deref(), Some("2026-12-25T02:00:00.000Z"));

        let detail = f.lib.book(book.book.id).unwrap();
        let statuses: Vec<_> = detail.sections[0].documents.iter().map(|d| d.status).collect();
        assert_eq!(&statuses[4..7], [ReadStatus::Done, ReadStatus::Reading, ReadStatus::Unread]);
    }

    #[test]
    fn tai_lieu_trong_thung_rac_khong_tinh() {
        let mut f = Fixture::new();
        let book = f.create("Học Docker", &[]);
        let docs = f.add_documents(book.sections[0].id, 3);
        f.read(docs[0], "2026-12-25T01:00:00.000Z", true);
        f.sql(&format!(
            "INSERT INTO trash_items (id, kind, label, place, document_count, deleted_at, expires_at)
               VALUES (9, 'document', 'x', 'y', 1, '2026-12-25T00:00:00Z', '2027-01-24T00:00:00Z');
             UPDATE documents SET trash_id = 9 WHERE id = {};",
            docs[0]
        ));
        let listed = &f.lib.books(None).unwrap()[0];
        assert_eq!((listed.document_count, listed.done_count, listed.last_read_at.as_deref()), (2, 0, None));
        assert_eq!(f.lib.book(book.book.id).unwrap().sections[0].documents.len(), 2);
        assert!(f.lib.home().unwrap().continue_reading.is_none());
    }

    #[test]
    fn xep_moi_doc_gan_day_sach_chua_doc_sau_theo_ngay_tao() {
        let mut f = Fixture::new();
        let ids: Vec<i64> = ["Cũ chưa đọc", "Đọc hôm qua", "Đọc hôm nay", "Mới chưa đọc"]
            .iter()
            .map(|t| f.create(t, &[]).book.id)
            .collect();
        f.sql(&format!("UPDATE books SET created_at = '2026-12-01T00:00:00.000Z' WHERE id = {}", ids[0]));
        let yesterday = f.lib.book(ids[1]).unwrap().sections[0].id;
        let today = f.lib.book(ids[2]).unwrap().sections[0].id;
        let d1 = f.add_documents(yesterday, 1)[0];
        let d2 = f.add_documents(today, 1)[0];
        f.read(d1, "2026-12-24T09:00:00.000Z", false);
        f.read(d2, "2026-12-25T09:00:00.000Z", false);

        assert_eq!(f.titles(None), ["Đọc hôm nay", "Đọc hôm qua", "Mới chưa đọc", "Cũ chưa đọc"]);
    }

    #[test]
    fn xep_theo_ten_a_z_khong_xet_dau_va_nho_cho_lan_sau() {
        let mut f = Fixture::new();
        for t in ["Nấu ăn", "an toàn", "Đàn guitar", "Bếp", "Ăn uống"] {
            f.create(t, &[]);
        }
        f.lib.update_settings(SettingsChange { books_sort: Some(BooksSort::Title), ..Default::default() }).unwrap();
        let expected = ["an toàn", "Ăn uống", "Bếp", "Đàn guitar", "Nấu ăn"];
        assert_eq!(f.titles(None), expected);

        f.reopen();
        assert_eq!(f.titles(None), expected);
    }

    #[test]
    fn chua_co_sach_thi_danh_sach_trong_va_chua_co_doc_tiep() {
        let f = Fixture::new();
        assert!(f.lib.books(None).unwrap().is_empty());
        assert!(f.lib.home().unwrap().continue_reading.is_none());
    }

    #[test]
    fn doc_tiep_la_tai_lieu_doc_gan_nhat() {
        let mut f = Fixture::new();
        let a = f.create("Học Docker", &[]);
        let b = f.create("Ghi chú", &[]);
        let da = f.add_documents(a.sections[0].id, 2);
        let db = f.add_documents(b.sections[0].id, 1);
        f.read(da[1], "2026-12-25T08:00:00.000Z", false);
        f.read(db[0], "2026-12-24T08:00:00.000Z", false);

        let next = f.lib.home().unwrap().continue_reading.unwrap();
        assert_eq!((next.document_id, next.book_id), (da[1], a.book.id));
        assert_eq!((next.document_title.as_str(), next.book_title.as_str()), ("Tài liệu 1", "Học Docker"));
    }

    // US-05: tạo Sách

    #[test]
    fn sach_moi_co_san_muc_noi_dung() {
        let mut f = Fixture::new();
        let book = f.try_create("  Học   Docker ", " Ghi chép khi học.\n", &[]).unwrap();
        assert_eq!(book.book.title, "Học Docker");
        assert_eq!(book.book.description, "Ghi chép khi học.");
        let sections: Vec<_> = book.sections.iter().map(|s| (s.title.as_str(), s.documents.len())).collect();
        assert_eq!(sections, [("Nội dung", 0)]);
        assert_eq!(f.titles(None), ["Học Docker"]);
    }

    #[test]
    fn ten_bat_buoc_tu_1_den_200_ky_tu() {
        let mut f = Fixture::new();
        for bad in ["", "   ", "\t\n", &"ă".repeat(201)] {
            assert!(matches!(f.try_create(bad, "", &[]), Err(Error::TitleInvalid { max: 200 })), "{bad:?}");
        }
        assert!(f.titles(None).is_empty());
        assert_eq!(f.try_create(&"ă".repeat(200), "", &[]).unwrap().book.title.chars().count(), 200);
        f.try_create("A", "", &[]).unwrap();
    }

    #[test]
    fn mo_ta_khong_bat_buoc_toi_da_500_ky_tu() {
        let mut f = Fixture::new();
        assert!(matches!(f.try_create("Sách", &"đ".repeat(501), &[]), Err(Error::DescriptionTooLong { max: 500 })));
        assert_eq!(f.try_create("Sách", &"đ".repeat(500), &[]).unwrap().book.description.chars().count(), 500);
        assert_eq!(f.try_create("Sách", "", &[]).unwrap().book.description, "");
    }

    #[test]
    fn ten_trung_van_tao_duoc() {
        let mut f = Fixture::new();
        f.create("Học Docker", &[]);
        f.create("Học Docker", &[]);
        assert_eq!(f.titles(None), ["Học Docker", "Học Docker"]);
    }

    #[test]
    fn bam_tao_hai_lan_van_chi_co_mot_sach() {
        let mut f = Fixture::new();
        let input = input("Học Docker", "", &["Học"]);
        let first = f.lib.create_book("cung-mot-lan-bam", &input).unwrap();
        let second = f.lib.create_book("cung-mot-lan-bam", &input).unwrap();
        assert_eq!(first.book.id, second.book.id);
        assert_eq!(f.lib.books(None).unwrap().len(), 1);
        assert_eq!(f.lib.book(first.book.id).unwrap().sections.len(), 1);
    }

    // US-06: sửa thông tin và bìa

    #[test]
    fn sua_ten_mo_ta_theo_quy_tac_cua_tao_sach() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        assert!(matches!(f.lib.update_book(id, &input(" ", "", &[])), Err(Error::TitleInvalid { .. })));
        assert!(matches!(
            f.lib.update_book(id, &input("Docker", &"x".repeat(501), &[])),
            Err(Error::DescriptionTooLong { .. })
        ));
        let book = f.lib.update_book(id, &input("Docker nâng cao", "Phần 2", &[])).unwrap();
        assert_eq!((book.book.title.as_str(), book.book.description.as_str()), ("Docker nâng cao", "Phần 2"));
        assert!(matches!(f.lib.update_book(999, &input("X", "", &[])), Err(Error::BookNotFound(999))));
    }

    #[test]
    fn bia_tu_ve_giu_mau_co_dinh_moi_sach_mot_mau_khac() {
        let mut f = Fixture::new();
        let colors: Vec<String> = (0..8).map(|i| f.create(&format!("Sách {i}"), &[]).book.cover_color).collect();
        let mut distinct = colors.clone();
        distinct.sort();
        distinct.dedup();
        assert_eq!(distinct.len(), 8, "8 Sách đầu có 8 màu khác nhau");
        assert!(colors.iter().all(|c| COVER_COLORS.contains(&c.as_str())));

        let id = f.lib.books(None).unwrap().iter().find(|b| b.title == "Sách 3").unwrap().id;
        let renamed = f.lib.update_book(id, &input("Tên khác hẳn", "", &["Học"])).unwrap();
        assert_eq!(renamed.book.cover_color, colors[3], "đổi tên không đổi màu");
    }

    #[test]
    fn anh_bia_png_jpg_webp_duoc_chep_vao_thu_vien_file_ban_dau_giu_nguyen() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        for (name, bytes, mime) in [("bia.png", PNG, "image/png"), ("bia.JPG", JPG, "image/jpeg"), ("bia.jpeg", JPG, "image/jpeg"), ("bia.webp", WEBP, "image/webp")] {
            let source = f.file(name, bytes);
            let book = f.lib.set_cover(id, Some(&source)).unwrap();
            let hash = book.book.cover_hash.clone().unwrap();
            assert_eq!(hash, files::sha256_hex(bytes), "{name}");

            let (stored, served_as) = f.lib.cover_file(id).unwrap().unwrap();
            assert_eq!(stored, f.lib.path.join("originals").join(&hash[..2]).join(&hash));
            assert_eq!(std::fs::read(&stored).unwrap(), bytes);
            assert!(std::fs::metadata(&stored).unwrap().permissions().readonly(), "File gốc đặt chỉ đọc");
            assert_eq!(served_as, mime);
            assert_eq!(std::fs::read(&source).unwrap(), bytes, "file của người dùng không đổi");
        }
    }

    #[test]
    fn anh_bia_sai_loai_trong_hoac_qua_10_mb_thi_khong_nhan() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        let too_big = [PNG, &vec![0u8; 10 * 1024 * 1024 + 1 - PNG.len()]].concat();
        for (name, bytes) in [
            ("bia.gif", GIF),
            ("bia.png", GIF),
            ("bia.exe", PNG),
            ("bia", PNG),
            ("bia.png", &[][..]),
            ("bia.webp", b"RIFF\0\0\0\0WAVE"),
            ("lon.png", &too_big[..]),
        ] {
            let source = f.file(name, bytes);
            assert!(matches!(f.lib.set_cover(id, Some(&source)), Err(Error::CoverInvalid { max_mb: 10 })), "{name}");
        }
        let exactly_10mb = [PNG, &vec![0u8; 10 * 1024 * 1024 - PNG.len()]].concat();
        f.lib.set_cover(id, Some(&f.file("vua.png", &exactly_10mb))).unwrap();

        assert!(f.lib.set_cover(id, Some(&f.dir.path().join("khong-co.png"))).is_err());
    }

    #[test]
    fn bo_anh_bia_thi_ve_bia_tu_ve_va_xoa_file_khong_ai_dung() {
        let mut f = Fixture::new();
        let a = f.create("Một", &[]).book.id;
        let b = f.create("Hai", &[]).book.id;
        let png = f.file("bia.png", PNG);
        let hash = f.lib.set_cover(a, Some(&png)).unwrap().book.cover_hash.unwrap();
        f.lib.set_cover(b, Some(&png)).unwrap();
        let stored = files::original_path(&f.lib.path, &hash);

        let a_book = f.lib.set_cover(a, None).unwrap();
        assert_eq!(a_book.book.cover_hash, None);
        assert!(f.lib.cover_file(a).unwrap().is_none());
        assert!(stored.is_file(), "Sách Hai còn dùng ảnh này");

        // Đổi sang ảnh khác cũng là bỏ ảnh cũ.
        f.lib.set_cover(b, Some(&f.file("moi.jpg", JPG))).unwrap();
        assert!(!stored.exists());
        let blobs: i64 = f.lib.db.conn().query_row("SELECT count(*) FROM blobs", [], |r| r.get(0)).unwrap();
        assert_eq!(blobs, 1);
    }

    // US-07: Nhãn

    #[test]
    fn nhan_khong_phan_biet_hoa_thuong_dung_lai_nhan_cu() {
        let mut f = Fixture::new();
        let a = f.create("Một", &["Học", "Công việc"]);
        let b = f.create("Hai", &["học", "HỌC", " công  VIỆC "]);
        assert_eq!(tag_names(&a.book), ["Công việc", "Học"]);
        assert_eq!(tag_names(&b.book), ["Công việc", "Học"], "dùng lại tên đã có");
        let tags = f.lib.tags().unwrap();
        let counts: Vec<_> = tags.iter().map(|t| (t.name.as_str(), t.book_count)).collect();
        assert_eq!(counts, [("Công việc", 2), ("Học", 2)]);

        f.create("Ba", &["Hoc"]);
        assert_eq!(f.lib.tags().unwrap().len(), 3, "\"Hoc\" không dấu là Nhãn khác");
    }

    #[test]
    fn nhan_tu_1_den_30_ky_tu_moi_sach_toi_da_10_nhan() {
        let mut f = Fixture::new();
        let ten: Vec<String> = (0..10).map(|i| format!("Nhãn {i}")).collect();
        let ten: Vec<&str> = ten.iter().map(String::as_str).collect();
        let book = f.try_create("Sách", "", &ten).unwrap();
        assert_eq!(book.book.tags.len(), 10);

        let eleven = [ten.as_slice(), &["Nhãn 10"]].concat();
        assert!(matches!(f.try_create("Sách", "", &eleven), Err(Error::TooManyTags { max: 10 })));
        assert!(matches!(
            f.lib.update_book(book.book.id, &input("Sách", "", &eleven)),
            Err(Error::TooManyTags { max: 10 })
        ));
        let thirty = "đ".repeat(30);
        f.try_create("Sách", "", &[&thirty]).unwrap();
        for bad in ["", "  ", &"đ".repeat(31)] {
            assert!(matches!(f.try_create("Sách", "", &[bad]), Err(Error::TagNameInvalid { max: 30 })), "{bad:?}");
        }
    }

    #[test]
    fn loc_theo_nhan() {
        let mut f = Fixture::new();
        f.create("Học Docker", &["Học"]);
        f.create("Hợp đồng", &["Công việc"]);
        f.create("IELTS", &["Học", "Công việc"]);
        let hoc = f.lib.tags().unwrap().into_iter().find(|t| t.name == "Học").unwrap().id;
        let mut titles = f.titles(Some(hoc));
        titles.sort();
        assert_eq!(titles, ["Học Docker", "IELTS"]);
        assert_eq!(f.titles(None).len(), 3, "bỏ lọc thì hiện tất cả");
    }

    #[test]
    fn doi_ten_nhan_thi_moi_sach_doi_theo() {
        let mut f = Fixture::new();
        f.create("Một", &["Hoc"]);
        f.create("Hai", &["Hoc", "Công việc"]);
        let id = f.lib.tags().unwrap().into_iter().find(|t| t.name == "Hoc").unwrap().id;
        assert_eq!(f.lib.rename_tag(id, " Học ").unwrap(), Tag { id, name: "Học".into() });
        assert!(f.lib.books(None).unwrap().iter().all(|b| tag_names(b).contains(&"Học")));
        // Chỉ đổi hoa thường thì vẫn là Nhãn đó.
        assert_eq!(f.lib.rename_tag(id, "HỌC").unwrap().name, "HỌC");
    }

    #[test]
    fn doi_ten_nhan_thanh_ten_da_co_thi_bao() {
        let mut f = Fixture::new();
        f.create("Một", &["Học", "Công việc"]);
        let id = f.lib.tags().unwrap().into_iter().find(|t| t.name == "Học").unwrap().id;
        assert!(matches!(f.lib.rename_tag(id, "công việc"), Err(Error::TagExists(name)) if name == "Công việc"));
        assert!(matches!(f.lib.rename_tag(id, ""), Err(Error::TagNameInvalid { .. })));
        assert!(matches!(f.lib.rename_tag(999, "X"), Err(Error::TagNotFound(999))));
        assert_eq!(f.lib.tags().unwrap().len(), 2);
    }

    #[test]
    fn xoa_nhan_chi_go_nhan_sach_giu_nguyen() {
        let mut f = Fixture::new();
        f.create("Một", &["Học"]);
        f.create("Hai", &["Học", "Nhà"]);
        let id = f.lib.tags().unwrap().into_iter().find(|t| t.name == "Học").unwrap().id;
        f.lib.delete_tag(id).unwrap();
        let books = f.lib.books(None).unwrap();
        assert_eq!(books.len(), 2);
        assert!(books.iter().all(|b| !tag_names(b).contains(&"Học")));
        assert_eq!(f.lib.tags().unwrap().len(), 1);
        let trash: i64 = f.lib.db.conn().query_row("SELECT count(*) FROM trash_items", [], |r| r.get(0)).unwrap();
        assert_eq!(trash, 0, "không qua Thùng rác");
        assert!(matches!(f.lib.delete_tag(id), Err(Error::TagNotFound(_))));
    }

    #[test]
    fn go_nhan_khoi_sach_cuoi_cung_thi_nhan_mat_khoi_goi_y() {
        let mut f = Fixture::new();
        let id = f.create("Một", &["Hoc", "Học"]).book.id;
        f.lib.update_book(id, &input("Một", "", &["Học"])).unwrap();
        let names: Vec<_> = f.lib.tags().unwrap().into_iter().map(|t| t.name).collect();
        assert_eq!(names, ["Học"]);
    }

    // US-08: Mục

    #[test]
    fn muc_moi_nam_cuoi_sach_ten_tu_1_den_200_ky_tu() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        let book = f.lib.create_section(id, "Nâng cao").unwrap();
        let book = f.lib.create_section(book.book.id, " Phụ lục ").unwrap();
        let titles: Vec<_> = book.sections.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Nội dung", "Nâng cao", "Phụ lục"]);
        for bad in ["", "   ", &"m".repeat(201)] {
            assert!(matches!(f.lib.create_section(id, bad), Err(Error::TitleInvalid { max: 200 })), "{bad:?}");
        }
        assert!(matches!(f.lib.create_section(999, "X"), Err(Error::BookNotFound(999))));
    }

    #[test]
    fn doi_ten_muc() {
        let mut f = Fixture::new();
        let book = f.create("Học Docker", &[]);
        let s = book.sections[0].id;
        let book = f.lib.rename_section(s, "Cơ bản").unwrap();
        assert_eq!(book.sections[0].title, "Cơ bản");
        assert!(matches!(f.lib.rename_section(s, " "), Err(Error::TitleInvalid { .. })));
        assert!(matches!(f.lib.rename_section(999, "X"), Err(Error::SectionNotFound(999))));
    }

    #[test]
    fn doi_thu_tu_muc_va_giu_qua_lan_mo_sau() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        f.lib.create_section(id, "Nâng cao").unwrap();
        let book = f.lib.create_section(id, "Phụ lục").unwrap();
        let ids: Vec<i64> = book.sections.iter().map(|s| s.id).collect();

        let book = f.lib.reorder_sections(id, &[ids[2], ids[0], ids[1]]).unwrap();
        let titles: Vec<_> = book.sections.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Phụ lục", "Nội dung", "Nâng cao"]);

        f.reopen();
        let titles: Vec<_> = f.lib.book(id).unwrap().sections.into_iter().map(|s| s.title).collect();
        assert_eq!(titles, ["Phụ lục", "Nội dung", "Nâng cao"]);
        // Mục mới vẫn nằm cuối, sau khi đã đổi thứ tự.
        let last = f.lib.create_section(id, "Mới").unwrap().sections.pop().unwrap();
        assert_eq!(last.title, "Mới");
    }

    #[test]
    fn thu_tu_muc_phai_du_dung_cac_muc_cua_sach() {
        let mut f = Fixture::new();
        let a = f.create("Một", &[]);
        let b = f.create("Hai", &[]);
        let a_id = a.book.id;
        let a2 = f.lib.create_section(a_id, "Hai").unwrap().sections[1].id;
        let a1 = a.sections[0].id;
        for bad in [vec![a1], vec![a1, a2, a2], vec![a1, a2, b.sections[0].id], vec![a1, b.sections[0].id]] {
            assert!(matches!(f.lib.reorder_sections(a_id, &bad), Err(Error::SectionsMismatch)), "{bad:?}");
        }
        let titles: Vec<_> = f.lib.book(a_id).unwrap().sections.into_iter().map(|s| s.title).collect();
        assert_eq!(titles, ["Nội dung", "Hai"]);
    }

    #[test]
    fn muc_trong_van_hien_trong_muc_luc() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        let book = f.lib.create_section(id, "Nâng cao").unwrap();
        f.add_documents(book.sections[0].id, 2);
        let book = f.lib.book(id).unwrap();
        let shape: Vec<_> = book.sections.iter().map(|s| (s.title.as_str(), s.documents.len())).collect();
        assert_eq!(shape, [("Nội dung", 2), ("Nâng cao", 0)]);
    }

    #[test]
    fn sach_luon_con_it_nhat_mot_muc() {
        let mut f = Fixture::new();
        let book = f.create("Học Docker", &[]);
        assert!(matches!(f.lib.delete_section(book.sections[0].id), Err(Error::LastSection)));
        assert_eq!(f.lib.book(book.book.id).unwrap().sections.len(), 1);
    }

    #[test]
    fn xoa_muc_dua_muc_va_tai_lieu_vao_thung_rac_trong_mot_luot() {
        let mut f = Fixture::new();
        let id = f.create("Học Docker", &[]).book.id;
        let book = f.lib.create_section(id, "Nâng cao").unwrap();
        let target = book.sections[1].id;
        f.add_documents(target, 3);

        let book = f.lib.delete_section(target).unwrap();
        assert_eq!(book.sections.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), ["Nội dung"]);
        assert_eq!(book.book.document_count, 0);

        let c = f.lib.db.conn();
        let (kind, label, place, count, days): (String, String, String, i64, f64) = c
            .query_row(
                "SELECT kind, label, place, document_count, julianday(expires_at) - julianday(deleted_at) FROM trash_items",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!((kind.as_str(), label.as_str(), place.as_str(), count), ("section", "Nâng cao", "Học Docker", 3));
        assert!((days - 30.0).abs() < 1e-6, "{days}");
        let same_turn: i64 = c
            .query_row(
                "SELECT count(*) FROM documents d JOIN sections s ON s.id = d.section_id WHERE d.trash_id = s.trash_id",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(same_turn, 3, "Mục và Tài liệu mang cùng trash_id");
        assert!(matches!(f.lib.rename_section(target, "X"), Err(Error::SectionNotFound(_))));
    }
}
