//! Đọc Tài liệu: mở, Bản đọc, Chỗ đang đọc, Trạng thái đọc, link (US-14, US-12, US-16, US-17, US-18, US-19, US-20, US-23). Bookmark nằm ở `bookmarks`.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::books::ReadStatus;
use super::archive::Archive;
use super::bookmarks::{self, Bookmark};
use super::highlights::{self, Highlight};
use super::bundle::Bundle;
use super::import::{self, Kind};
use super::layout::{self, ViewMode};
use super::revisions::OldVersion;
use super::settings::{self, MAX_SHEET_ROWS};
use super::sheet::{self, Cell, SheetInfo};
use super::{Error, Library, ocr, office_edit, view};
use crate::files;
use crate::platform::OfficeApp;
use crate::store::reader::{self as sql, OpenRow};
use crate::store::{Conn, books as books_sql, edit as edit_sql, import as import_sql, revisions as revisions_sql};

/// Chỗ đang đọc. PDF, slide, bảng tính dùng `page_no` và `ratio` (độ cao trong Trang hay trong sheet); âm thanh, video dùng `time_ms`; loại khác dùng `char_offset`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Position {
    pub page_no: Option<i64>,
    /// Độ cao trong Trang hay trong sheet, từ 0 tới 1.
    pub ratio: Option<f64>,
    pub time_ms: Option<i64>,
    /// Vị trí ký tự trong chữ của file, cùng cách đếm với `data-sourcepos` của Bản đọc.
    pub char_offset: Option<i64>,
}

/// Tài liệu đứng trước hay sau trong Mục lục, cho nút Trước và Tiếp.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Neighbor {
    pub id: i64,
    pub title: String,
}

/// Một ảnh đi kèm trong .zip, .docx, .epub. Đọc khi đã nhả khóa Thư viện.
pub struct AttachedImage {
    archive: PathBuf,
    is_zip: bool,
    path: String,
}

impl AttachedImage {
    /// Kiểu MIME và nội dung. `None` khi trong gói không có ảnh này, hoặc đó không phải ảnh.
    pub fn read(&self) -> Result<Option<(&'static str, Vec<u8>)>, Error> {
        // Trong .zip, đường dẫn còn được dọn gọn lại, xem `Bundle`.
        let bytes = if self.is_zip {
            Bundle::open(&self.archive, None)?.read(&self.path)?
        } else {
            Archive::open(&self.archive, None)?.read(&self.path)?
        };
        Ok(bytes.and_then(|b| import::attached_image_mime(&b).map(|mime| (mime, b))))
    }
}

/// Tài liệu vừa mở.
#[derive(Debug, Clone, Serialize)]
pub struct OpenedDocument {
    pub id: i64,
    pub title: String,
    pub book_id: i64,
    pub book_title: String,
    pub section_title: String,
    pub revision_id: i64,
    pub kind: String,
    pub file_name: String,
    pub page_count: Option<i64>,
    pub size_bytes: u64,
    pub added_at: String,
    pub status: ReadStatus,
    pub position: Position,
    /// File có script, đã bị tắt (US-17).
    pub had_script: bool,
    /// Theo thứ tự Mục lục, qua cả ranh giới Mục.
    pub previous: Option<Neighbor>,
    pub next: Option<Neighbor>,
    /// File gốc không còn trên đĩa hoặc sai cỡ: không đọc được, và chưa tính là đã mở.
    pub damaged: bool,
    /// Các sheet của bảng tính. Loại khác thì trống.
    pub sheets: Vec<SheetInfo>,
    /// Các chế độ xem của Word, Excel, PowerPoint. Loại khác thì trống.
    pub modes: Vec<ViewMode>,
    /// Chế độ đang dùng.
    pub view_mode: Option<ViewMode>,
    /// App Office sửa được Tài liệu này. `None` với loại khác.
    pub office_app: Option<OfficeApp>,
    /// Mã lần sửa bằng `office_app` đang mở.
    pub office_session: Option<String>,
    /// Có khi đang đọc thử một Bản cũ.
    pub old_version: Option<OldVersion>,
    /// Từ đầu tới cuối Tài liệu, bản không còn đúng vị trí nằm cuối. Đọc thử Bản cũ thì trống.
    pub bookmarks: Vec<Bookmark>,
    /// Như `bookmarks`.
    pub highlights: Vec<Highlight>,
    /// Số Trang của PDF chỉ có ảnh, chưa đọc chữ bên trong (US-50).
    pub image_pages: usize,
}

impl Library {
    /// Mở Tài liệu: thành Đang đọc, trừ khi đã là Đã đọc.
    pub fn open_document(&mut self, id: i64) -> Result<OpenedDocument, Error> {
        let tx = self.db.transaction()?;
        let row = live_document(&tx, id)?;
        // Chỉ so cỡ file, vì băm cả file 300 MB mỗi lần mở thì chậm. File chữ được băm lúc tạo Bản đọc.
        let damaged = files::len(&files::original_path(&self.path, &row.blob_hash)).ok() != Some(row.size_bytes);
        if !damaged {
            sql::mark_opened(&tx, id)?;
        }
        let docs = books_sql::documents(&tx, row.book_id)?;
        tx.commit()?;
        self.opened(id, row, damaged, &docs, None)
    }

    /// Mở Bản cũ để đọc thử (US-41): Trạng thái đọc và Chỗ đang đọc không đổi, mở ra ở đầu.
    pub fn open_old_version(&self, id: i64, revision_id: i64) -> Result<OpenedDocument, Error> {
        let c = self.db.conn();
        live_document(c, id)?;
        let old = revisions_sql::old_revision(c, revision_id)?.filter(|r| r.document_id == id);
        let old = old.ok_or(Error::RevisionNotFound(revision_id))?;
        let row = sql::open_row(c, id, Some(revision_id))?.ok_or(Error::RevisionNotFound(revision_id))?;
        let damaged = files::len(&files::original_path(&self.path, &row.blob_hash)).ok() != Some(row.size_bytes);
        let docs = books_sql::documents(c, row.book_id)?;
        self.opened(id, OpenRow { position: sql::Position::default(), ..row }, damaged, &docs, Some(old.into()))
    }

    fn opened(
        &self,
        id: i64,
        row: OpenRow,
        damaged: bool,
        docs: &[books_sql::DocumentRow],
        old_version: Option<OldVersion>,
    ) -> Result<OpenedDocument, Error> {
        let at = docs.iter().position(|d| d.id == id).ok_or(Error::DocumentNotFound(id))?;
        let neighbor =
            |i: Option<usize>| i.and_then(|i| docs.get(i)).map(|d| Neighbor { id: d.id, title: d.title.clone() });
        let sheets = if row.kind == "sheet" && !damaged {
            sheet::info(&self.sheet_file(row.revision_id, &row.blob_hash)?)?
        } else {
            Vec::new()
        };
        let modes = layout::view_modes(&row.kind, &row.file_name, row.has_layout);
        let office_app = office_edit::app_of(&row.file_name);
        let office_session = edit_sql::office_session_of(self.db.conn(), id)?.map(|s| s.id);
        // Tính trước, vì `row` bị lấy hết ở dưới.
        let image_pages = if damaged || old_version.is_some() { 0 } else { ocr::count(self.db.conn(), &row)? };
        let p = row.position;
        Ok(OpenedDocument {
            id,
            title: row.title,
            book_id: row.book_id,
            book_title: row.book_title,
            section_title: row.section_title,
            revision_id: row.revision_id,
            kind: row.kind,
            file_name: row.file_name,
            page_count: row.page_count,
            size_bytes: row.size_bytes,
            added_at: row.added_at,
            status: ReadStatus::of(docs[at].last_read_at.as_deref(), docs[at].finished_at.as_deref()),
            position: Position { page_no: p.page_no, ratio: p.ratio, time_ms: p.time_ms, char_offset: p.char_offset },
            had_script: row.had_script,
            previous: neighbor(at.checked_sub(1)),
            next: neighbor(at.checked_add(1)),
            damaged,
            sheets,
            view_mode: layout::current_mode(&modes, row.view_mode.as_deref()),
            modes,
            office_app,
            office_session,
            // Vị trí của Bookmark là vị trí trong bản đang dùng.
            bookmarks: if old_version.is_some() { Vec::new() } else { bookmarks::list(self.db.conn(), id)? },
            highlights: if old_version.is_some() { Vec::new() } else { highlights::list(self.db.conn(), id)? },
            image_pages,
            old_version,
        })
    }

    /// `count` dòng của sheet thứ `sheet` (đếm từ 1), từ dòng `from` (đếm từ 0). `None` khi không có bản này.
    pub fn sheet_rows(&self, revision_id: i64, sheet: u32, from: u32, count: u32) -> Result<Vec<Vec<Cell>>, Error> {
        let row = import_sql::revision_file(self.db.conn(), revision_id)?.filter(|r| r.kind == "sheet");
        let r = row.ok_or(Error::RevisionNotFound(revision_id))?;
        sheet::rows(&self.sheet_file(revision_id, &r.blob_hash)?, sheet, from, count)
    }

    /// Bản đọc của bảng tính. Mất thì tạo lại từ File gốc, ví dụ sau khi khôi phục từ backup không có `views/`.
    pub(super) fn sheet_file(&self, revision_id: i64, blob_hash: &str) -> Result<PathBuf, Error> {
        let file = files::view_dir(&self.path, revision_id).join(sheet::FILE);
        if files::is_file(&file) {
            return Ok(file);
        }
        let original = files::original_path(&self.path, blob_hash);
        let format = sheet::Format::of(&files::read_range(&original, 0, 4)?);
        let dir = files::new_view_dir(&self.path)?;
        let max_rows = settings::read(self.db.conn(), MAX_SHEET_ROWS)?;
        let made = sheet::convert(&original, format, &dir.join(sheet::FILE), max_rows, &self.region.region());
        if let Err(e) = made.and_then(|_| Ok(files::promote_view(&self.path, &dir, revision_id)?)) {
            let _ = files::remove_dir(&dir);
            return Err(e);
        }
        Ok(file)
    }

    /// Bản đọc của .md, .txt, .html, .docx, .epub dưới dạng HTML đã lọc.
    /// `None` khi không có bản này, hoặc loại này đọc thẳng từ File gốc.
    pub fn view_html(&self, revision_id: i64) -> Result<Option<String>, Error> {
        let Some(r) = import_sql::revision_file(self.db.conn(), revision_id)? else {
            return Ok(None);
        };
        let kind = match r.kind.as_str() {
            "md" => Kind::Md,
            "txt" => Kind::Txt,
            "html" => Kind::Html,
            "epub" => Kind::Epub,
            "word" => {
                let file = files::view_dir(&self.path, revision_id).join(view::FILE);
                return Ok(Some(std::fs::read_to_string(file).map_err(|_| Error::OriginalDamaged(revision_id))?));
            }
            _ => return Ok(None),
        };
        let damaged = || Error::OriginalDamaged(revision_id);
        let path = files::original_path(&self.path, &r.blob_hash);
        // .zip, .epub có mã CRC cho từng file bên trong, được kiểm lúc đọc. Băm cả gói 300 MB mỗi lần mở thì chậm.
        if !r.is_zip && kind != Kind::Epub && !files::is_original_intact(&self.path, &r.blob_hash) {
            return Err(damaged());
        }
        Ok(view::of_file(&path, kind, r.is_zip).map_err(|_| damaged())?.map(|v| v.html))
    }

    /// Ảnh `path` trong .zip, .docx, .epub của bản `revision_id`. `None` khi không có bản này hay bản này là file lẻ.
    pub fn attached_image(&self, revision_id: i64, path: &str) -> Result<Option<AttachedImage>, Error> {
        let r = import_sql::revision_file(self.db.conn(), revision_id)?.filter(|r| r.is_zip || matches!(r.kind.as_str(), "word" | "epub"));
        Ok(r.map(|r| AttachedImage {
            archive: files::original_path(&self.path, &r.blob_hash),
            is_zip: r.is_zip,
            path: path.to_owned(),
        }))
    }

    /// Ghi Chỗ đang đọc. `finished` là đã ở cuối Tài liệu đủ lâu, Trạng thái đọc thành Đã đọc.
    /// Vừa đổi về Chưa đọc mà chưa mở lại thì không ghi gì. `revision_id` là bản đang mở: không còn là bản đang dùng
    /// thì cũng không ghi, vì vị trí của bản này không đúng với bản kia.
    pub fn save_reading(&mut self, id: i64, revision_id: i64, position: Option<Position>, finished: bool) -> Result<ReadStatus, Error> {
        let position = position.map(checked).transpose()?;
        let tx = self.db.transaction()?;
        if live_document(&tx, id)?.revision_id == revision_id {
            sql::save_position(&tx, id, position, finished)?;
        }
        tx.commit()?;
        self.read_status(id)
    }

    /// `save_reading` với bản đang dùng.
    #[cfg(test)]
    pub fn save_reading_now(&mut self, id: i64, position: Option<Position>, finished: bool) -> Result<ReadStatus, Error> {
        let revision_id = live_document(self.db.conn(), id)?.revision_id;
        self.save_reading(id, revision_id, position, finished)
    }

    /// Đổi Trạng thái đọc bằng tay. Về Chưa đọc thì xóa luôn Chỗ đang đọc.
    pub fn set_read_status(&mut self, id: i64, status: ReadStatus) -> Result<ReadStatus, Error> {
        let tx = self.db.transaction()?;
        live_document(&tx, id)?;
        match status {
            ReadStatus::Unread => sql::set_unread(&tx, id)?,
            ReadStatus::Reading => sql::set_reading(&tx, id)?,
            ReadStatus::Done => sql::set_done(&tx, id)?,
        }
        tx.commit()?;
        self.read_status(id)
    }

    pub(super) fn read_status(&self, id: i64) -> Result<ReadStatus, Error> {
        let (last_read_at, finished_at) = sql::read_times(self.db.conn(), id)?;
        Ok(ReadStatus::of(last_read_at.as_deref(), finished_at.as_deref()))
    }
}

pub(super) fn checked(p: Position) -> Result<sql::Position, Error> {
    let ok = p.page_no.is_none_or(|n| n >= 1)
        && p.ratio.is_none_or(|r| (0.0..=1.0).contains(&r))
        && p.time_ms.is_none_or(|t| t >= 0)
        && p.char_offset.is_none_or(|c| c >= 0);
    if !ok {
        return Err(Error::PositionInvalid);
    }
    Ok(sql::Position { page_no: p.page_no, ratio: p.ratio, time_ms: p.time_ms, char_offset: p.char_offset })
}

/// Tài liệu đang dùng: không có thì `DocumentNotFound`, nằm trong Thùng rác (kể cả theo Mục, Sách) thì `DocumentInTrash`.
pub(super) fn live_document(c: &Conn, id: i64) -> Result<OpenRow, Error> {
    let row = sql::open_row(c, id, None)?.ok_or(Error::DocumentNotFound(id))?;
    if row.in_trash { Err(Error::DocumentInTrash) } else { Ok(row) }
}

/// Link được phép mở bằng app của Windows: http, https, mailto. Trả về địa chỉ đã chuẩn hóa.
/// Địa chỉ lấy từ nội dung file lạ, nên loại khác (`file:`, `ms-…:`, đường dẫn) đều bị chặn.
pub fn check_link(raw: &str) -> Result<String, Error> {
    let url = url::Url::parse(raw.trim()).map_err(|_| Error::LinkBlocked)?;
    match url.scheme() {
        "http" | "https" if url.has_host() => Ok(url.into()),
        "mailto" => Ok(url.into()),
        _ => Err(Error::LinkBlocked),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::services::BookInput;
    use crate::services::import::ImportTarget;

    /// Thư viện có một Sách: Mục "Cơ bản" có 2 Tài liệu, "Trống" không có gì, "Nâng cao" có 1.
    struct Fixture {
        dir: tempfile::TempDir,
        lib: Library,
        book_id: i64,
        sections: Vec<i64>,
        docs: Vec<i64>,
    }

    const MD: &[u8] = "# Một\n\nĐoạn một.\n\nĐoạn hai.\n".as_bytes();

    impl Fixture {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let library = dir.path().join("BokStorage");
            std::fs::create_dir_all(&library).unwrap();
            let mut lib = Library::create_for_test(&library);
            let book_id =
                lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap().book.id;
            lib.create_section(book_id, "Trống").unwrap();
            let sections: Vec<i64> =
                lib.create_section(book_id, "Nâng cao").unwrap().sections.iter().map(|s| s.id).collect();
            let mut f = Fixture { dir, lib, book_id, sections, docs: Vec::new() };
            for (section, name, bytes) in [(0, "a.md", MD), (0, "b.txt", b"mot\nhai".as_slice()), (2, "c.md", b"# C")] {
                let id = f.add(section, name, bytes);
                f.docs.push(id);
            }
            f
        }

        fn add(&mut self, section: usize, name: &str, bytes: &[u8]) -> i64 {
            let path = self.dir.path().join(name);
            std::fs::write(&path, bytes).unwrap();
            let items = self.lib.import_begin(ImportTarget::SectionId(self.sections[section]), &[path]).unwrap();
            self.lib.import_commit(items[0].item_id.as_ref().unwrap(), true, None, None).unwrap().document.id
        }

        fn original(&self, id: i64) -> PathBuf {
            let row = sql::open_row(self.lib.db.conn(), id, None).unwrap().unwrap();
            files::original_path(&self.lib.path, &row.blob_hash)
        }

        /// Ghi đè File gốc trên đĩa, như ổ đĩa hỏng.
        fn overwrite_original(&self, id: i64, bytes: &[u8]) {
            let path = self.original(id);
            std::fs::remove_file(&path).or_else(|_| {
                files::remove_original(&self.lib.path, path.file_name().unwrap().to_str().unwrap())
            })
            .unwrap();
            std::fs::write(path, bytes).unwrap();
        }

        fn status(&self, id: i64) -> ReadStatus {
            self.lib.read_status(id).unwrap()
        }
    }

    fn at_char(n: i64) -> Option<Position> {
        Some(Position { char_offset: Some(n), ..Default::default() })
    }

    #[test]
    fn truoc_va_tiep_theo_muc_luc_qua_ranh_gioi_muc_bo_qua_muc_trong() {
        let mut f = Fixture::new();
        let ids = |d: &OpenedDocument| (d.previous.as_ref().map(|n| n.id), d.next.as_ref().map(|n| n.id));
        let [a, b, c] = f.docs[..] else { unreachable!() };
        assert_eq!(ids(&f.lib.open_document(a).unwrap()), (None, Some(b)));
        assert_eq!(ids(&f.lib.open_document(b).unwrap()), (Some(a), Some(c)));
        let last = f.lib.open_document(c).unwrap();
        assert_eq!(ids(&last), (Some(b), None));
        assert_eq!((last.book_title.as_str(), last.section_title.as_str()), ("Học Docker", "Nâng cao"));
    }

    #[test]
    fn moi_them_la_chua_doc_mo_ra_thanh_dang_doc_doc_het_thanh_da_doc_va_mo_lai_van_da_doc() {
        let mut f = Fixture::new();
        let id = f.docs[0];
        assert_eq!(f.status(id), ReadStatus::Unread);
        assert_eq!(f.lib.open_document(id).unwrap().status, ReadStatus::Reading);
        assert_eq!(f.lib.save_reading_now(id, at_char(9), false).unwrap(), ReadStatus::Reading);
        assert_eq!(f.lib.save_reading_now(id, at_char(20), true).unwrap(), ReadStatus::Done);
        let again = f.lib.open_document(id).unwrap();
        assert_eq!((again.status, again.position.char_offset), (ReadStatus::Done, Some(20)));
        // Cuộn lên đọc lại cũng không mất Đã đọc.
        assert_eq!(f.lib.save_reading_now(id, at_char(0), false).unwrap(), ReadStatus::Done);
    }

    #[test]
    fn doi_trang_thai_bang_tay_ve_chua_doc_thi_xoa_cho_dang_doc_va_khong_ghi_lai() {
        let mut f = Fixture::new();
        let id = f.docs[0];
        assert_eq!(f.lib.set_read_status(id, ReadStatus::Done).unwrap(), ReadStatus::Done);
        assert!(f.lib.home().unwrap().continue_reading.is_none(), "đánh dấu bằng tay không phải là vừa đọc");

        f.lib.open_document(id).unwrap();
        f.lib.save_reading_now(id, at_char(12), true).unwrap();
        assert_eq!(f.lib.set_read_status(id, ReadStatus::Reading).unwrap(), ReadStatus::Reading);
        assert_eq!(f.lib.open_document(id).unwrap().position.char_offset, Some(12));

        assert_eq!(f.lib.set_read_status(id, ReadStatus::Unread).unwrap(), ReadStatus::Unread);
        // Màn hình Đọc còn mở gửi vị trí tới muộn.
        assert_eq!(f.lib.save_reading_now(id, at_char(12), true).unwrap(), ReadStatus::Unread);
        assert_eq!(f.lib.open_document(id).unwrap().position, Position::default());
    }

    #[test]
    fn doc_tiep_ghi_tai_lieu_gan_nhat_bi_xoa_thi_dung_tai_lieu_ke_do() {
        let mut f = Fixture::new();
        let [a, _, c] = f.docs[..] else { unreachable!() };
        f.lib.open_document(a).unwrap();
        f.lib.open_document(c).unwrap();
        let sql = format!(
            "UPDATE reading_states SET last_read_at = '2026-12-25T08:00:00.000Z' WHERE document_id = {a};
             UPDATE reading_states SET last_read_at = '2026-12-26T08:00:00.000Z', page_no = 23 WHERE document_id = {c};
             UPDATE revisions SET kind = 'pdf', page_count = 60 WHERE document_id = {c};"
        );
        f.lib.db.conn().execute_batch(&sql).unwrap();
        let now = f.lib.home().unwrap().continue_reading.unwrap();
        assert_eq!((now.document_id, now.kind.as_deref(), now.page_no, now.page_count), (c, Some("pdf"), Some(23), Some(60)));
        assert_eq!(f.lib.book(f.book_id).unwrap().last_document_id, Some(c));

        // Rời a để sang c: lần ghi của a tới muộn, Đọc tiếp vẫn là c.
        f.lib.save_reading_now(a, at_char(3), false).unwrap();
        assert_eq!(f.lib.home().unwrap().continue_reading.unwrap().document_id, c);

        f.lib.delete_section(f.sections[2]).unwrap();
        assert_eq!(f.lib.home().unwrap().continue_reading.unwrap().document_id, a);
        assert_eq!(f.lib.book(f.book_id).unwrap().last_document_id, Some(a));
        assert!(matches!(f.lib.open_document(c), Err(Error::DocumentInTrash)));
        assert!(matches!(f.lib.save_reading_now(c, None, false), Err(Error::DocumentInTrash)));
        assert!(matches!(f.lib.open_document(999), Err(Error::DocumentNotFound(999))));
    }

    #[test]
    fn vi_tri_sai_thi_khong_ghi() {
        let mut f = Fixture::new();
        let id = f.docs[0];
        f.lib.open_document(id).unwrap();
        for p in [
            Position { page_no: Some(0), ..Default::default() },
            Position { ratio: Some(1.5), ..Default::default() },
            Position { ratio: Some(f64::NAN), ..Default::default() },
            Position { time_ms: Some(-1), ..Default::default() },
            Position { char_offset: Some(-1), ..Default::default() },
        ] {
            assert!(matches!(f.lib.save_reading_now(id, Some(p), true), Err(Error::PositionInvalid)));
        }
        assert_eq!(f.status(id), ReadStatus::Reading);
    }

    #[test]
    fn ban_doc_cua_md_va_txt_loai_khac_thi_khong_co() {
        let mut f = Fixture::new();
        let png = f.add(0, "d.png", b"\x89PNG\r\n\x1a\n...");
        let [md, txt, png] = [f.docs[0], f.docs[1], png].map(|id| f.lib.open_document(id).unwrap().revision_id);
        assert!(f.lib.view_html(md).unwrap().unwrap().contains("Đoạn một."));
        assert!(f.lib.view_html(txt).unwrap().unwrap().contains(">hai</p>"));
        assert!(f.lib.view_html(png).unwrap().is_none());
        assert!(f.lib.view_html(999).unwrap().is_none());
    }

    #[test]
    fn file_goc_mat_hoac_hong_thi_bao_va_chua_tinh_la_da_mo() {
        let mut f = Fixture::new();
        let [a, b, _] = f.docs[..] else { unreachable!() };
        f.overwrite_original(a, b"ngan");
        let opened = f.lib.open_document(a).unwrap();
        assert!(opened.damaged);
        assert_eq!((opened.status, opened.next.unwrap().id), (ReadStatus::Unread, b));

        // Đúng cỡ nhưng sai nội dung: lộ ra lúc tạo Bản đọc.
        f.overwrite_original(b, b"xxx\nyyy");
        let revision_id = f.lib.open_document(b).unwrap().revision_id;
        assert!(matches!(f.lib.view_html(revision_id), Err(Error::OriginalDamaged(id)) if id == revision_id));
    }

    #[test]
    fn chi_mo_link_http_https_mailto() {
        assert_eq!(check_link(" https://docs.docker.com/a?b=1#c ").unwrap(), "https://docs.docker.com/a?b=1#c");
        assert_eq!(check_link("HTTP://a.vn").unwrap(), "http://a.vn/");
        assert_eq!(check_link("mailto:a@b.vn").unwrap(), "mailto:a@b.vn");
        for bad in [
            "file:///C:/Windows/System32/calc.exe",
            r"C:\Windows\System32\calc.exe",
            r"\\may\chung\a.exe",
            "ms-settings:privacy",
            "javascript:alert(1)",
            "data:text/html,x",
            "chuong-2.md",
            "https://",
            "",
        ] {
            assert!(matches!(check_link(bad), Err(Error::LinkBlocked)), "{bad}");
        }
    }
}
