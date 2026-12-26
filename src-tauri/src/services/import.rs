//! Thêm file vào Mục (US-09, US-10, US-11, US-12, US-13) và Thay file của một Tài liệu (US-27).
//!
//! Mỗi file đi ba bước. `stage`: kiểm loại theo nội dung, cỡ, chỗ trống, rồi chép vào `tmp/` và tính SHA-256;
//! bước này không cần khóa Thư viện nên chạy được trong lúc người dùng đọc. `import_accept`: tìm file trùng
//! và cấp `item_id`. `import_commit`: chuyển file sang `originals/` rồi mới ghi database trong một giao dịch.
//! Tắt app giữa chừng thì chỉ dư file trong `tmp/` hay `originals/`, lần mở sau `clean_leftovers` dọn.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::books::{MAX_TITLE, ReadStatus};
use super::archive::{Archive, Limits};
use super::bundle::Bundle;
use super::settings::{self, MAX_FILE_MB, MAX_FILES_PER_IMPORT, MAX_MEDIA_MB, MAX_SHEET_ROWS, MAX_ZIP_ENTRIES, MIN_FREE_GB, TRASH_DAYS};
use super::reader::live_document;
use super::revisions::{self, Reason};
use super::{Error, Library, bookmarks, diagram, epub, layout, media, sheet, text, view};
use crate::files::{self, CopyError};
use crate::platform::{DiskSpace, OfficeFormat, Region, WebMark};
use crate::store::import::{self as sql, FoundIn, NewRevision, TextPart};
use crate::store::reader::OpenRow;
use crate::store::trash::{self, TrashedCopy};
use crate::store::{Conn, Tx, books as books_sql, edit as edit_sql, reader as reader_sql, revisions as revisions_sql};

/// Đuôi file Thêm file nhận ở bản này. Loại khác thêm ở ticket đọc của loại đó.
pub const ACCEPTED_EXTENSIONS: &[&str] = &[
    "pdf", "docx", "doc", "xlsx", "xls", "csv", "pptx", "ppt", "epub", "md", "txt", "html", "htm", "zip", "png", "jpg", "jpeg",
    "webp", "gif", "svg", "mp3", "mp4",
];

/// Loại file của một bản, như cột `revisions.kind`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Pdf,
    Word,
    /// Excel và CSV.
    Sheet,
    /// PowerPoint.
    Slide,
    Epub,
    Md,
    Html,
    Txt,
    Image,
    /// Sơ đồ vẽ trong app, là file .svg (US-52).
    Diagram,
    Audio,
    Video,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Pdf => "pdf",
            Kind::Word => "word",
            Kind::Sheet => "sheet",
            Kind::Slide => "slide",
            Kind::Epub => "epub",
            Kind::Md => "md",
            Kind::Html => "html",
            Kind::Txt => "txt",
            Kind::Image => "image",
            Kind::Diagram => "diagram",
            Kind::Audio => "audio",
            Kind::Video => "video",
        }
    }

    fn from_extension(ext: &str) -> Option<Kind> {
        match ext {
            "pdf" => Some(Kind::Pdf),
            "docx" | "doc" => Some(Kind::Word),
            "mp3" => Some(Kind::Audio),
            // .mp4 chỉ có tiếng thì đổi thành Audio sau khi chép xong.
            "mp4" => Some(Kind::Video),
            "pptx" | "ppt" => Some(Kind::Slide),
            "xlsx" | "xls" | "csv" => Some(Kind::Sheet),
            "epub" => Some(Kind::Epub),
            "md" => Some(Kind::Md),
            "html" | "htm" => Some(Kind::Html),
            "txt" => Some(Kind::Txt),
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" => Some(Kind::Image),
            _ => None,
        }
    }
}

/// Nơi nhận file: `{section_id}` là thêm vào cuối Mục, `{document_id}` là Thay file của Tài liệu.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportTarget {
    SectionId(i64),
    DocumentId(i64),
    /// Bản vừa lưu trong Office của Tài liệu đang sửa (US-40). Giao diện không gửi được: file lấy luôn là bản làm việc.
    #[serde(skip)]
    OfficeEdit(i64),
}

/// Những gì `stage` cần biết về Thư viện, lấy ra lúc còn khóa để chép file khi đã nhả khóa.
pub struct StagePlan {
    library_dir: PathBuf,
    target: ImportTarget,
    max_bytes: u64,
    max_zip_entries: usize,
    max_media_bytes: u64,
    min_free_bytes: u64,
    min_free_gb: u64,
    max_sheet_rows: u32,
    region: Region,
    disk: Arc<dyn DiskSpace>,
    web: Arc<dyn WebMark>,
}

/// Kết quả `stage` một file: đã chép vào `tmp/`, hoặc lý do từ chối.
pub struct Staged {
    file_name: String,
    result: Result<StagedFile, Error>,
}

struct StagedFile {
    tmp: PathBuf,
    hash: String,
    size: u64,
    kind: Kind,
    is_zip: bool,
    office: Option<OfficeFormat>,
    from_web: bool,
    ready: Ready,
}

/// Phần đã đọc được ngay lúc `stage`, để không phải làm khi đang khóa Thư viện.
#[derive(Debug, Default)]
struct Ready {
    content: Option<Content>,
    /// Thư mục Bản đọc đã tạo trong `tmp/`.
    view: Option<PathBuf>,
}

impl Ready {
    /// Xóa không được thì lần mở sau dọn.
    fn discard(&self) {
        if let Some(dir) = &self.view {
            let _ = files::remove_dir(dir);
        }
    }
}

/// Một file trong lượt thêm, trả cho giao diện sau `import_begin`.
#[derive(Debug)]
pub struct ImportItem {
    /// Có khi file đã nhận: dùng cho `import_commit` hay `import_cancel`.
    pub item_id: Option<String>,
    pub file_name: String,
    pub kind: Option<Kind>,
    pub state: ItemState,
}

#[derive(Debug)]
pub enum ItemState {
    /// Đã chép vào `tmp/`, chờ `import_commit`.
    Ready,
    /// Đã có File gốc giống hệt, ở một Tài liệu đang dùng.
    Duplicate { found_in: FoundIn },
    /// File giống hệt chỉ còn trong Thùng rác. `None` là chưa khôi phục riêng được, vì đó là Bản cũ của một Tài liệu
    /// đã xóa.
    InTrash(Option<TrashedCopy>),
    Rejected(Error),
}

/// File đã nhận, chưa ghi vào Thư viện.
#[derive(Debug)]
pub(super) struct Pending {
    target: ImportTarget,
    pub(super) tmp: PathBuf,
    hash: String,
    size: u64,
    kind: Kind,
    is_zip: bool,
    file_name: String,
    duplicate: bool,
    /// Loại file Office, để nhờ Office tạo bản PDF.
    pub(super) office: Option<OfficeFormat>,
    from_web: bool,
    /// Đã có `layout.pdf` trong thư mục Bản đọc.
    pub(super) layout: bool,
    ready: Ready,
}

impl Pending {
    /// Thư mục Bản đọc trong `tmp/`, chưa có thì tạo.
    pub(super) fn view_dir(&mut self, library_dir: &Path) -> Result<PathBuf, Error> {
        if self.ready.view.is_none() {
            self.ready.view = Some(files::new_view_dir(library_dir)?);
        }
        Ok(self.ready.view.clone().expect("vừa tạo"))
    }

    fn new_file(&self) -> NewFile {
        NewFile {
            hash: self.hash.clone(),
            size: self.size,
            name: self.file_name.clone(),
            kind: self.kind,
            is_zip: self.is_zip,
            layout: self.layout,
            from_web: self.from_web,
        }
    }

    pub(super) fn ready_view(&self) -> Option<&Path> {
        self.ready.view.as_deref()
    }
}

/// Các file đang thêm của Thư viện đang mở. Mất khi tắt app; file trong `tmp/` được dọn lần mở sau.
#[derive(Default)]
pub(super) struct Imports {
    pending: HashMap<String, Pending>,
    /// Kết quả các lần ghi đã xong, để gửi lại cùng `item_id` thì nhận lại đúng Tài liệu đó.
    done: HashMap<String, Committed>,
}

/// Kết quả giao diện đọc file: số Trang và chữ của PDF do pdf.js, hoặc HTML của .docx do mammoth.js.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Converted {
    pub page_count: Option<u32>,
    #[serde(default)]
    pub texts: Vec<ConvertedText>,
    pub html: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ConvertedText {
    pub page_no: Option<u32>,
    pub body: String,
}

/// Lý do giao diện không đổi được file sang Bản đọc.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConvertFailure {
    Password,
    Corrupt,
    /// WebView2 không phát được âm thanh hay video này.
    Unsupported,
}

/// Tài liệu vừa thêm.
#[derive(Debug, Clone, Serialize)]
pub struct ImportedDocument {
    pub id: i64,
    pub title: String,
    pub section_id: i64,
    pub position: i64,
    pub kind: Kind,
    pub page_count: Option<u32>,
    pub status: ReadStatus,
}

#[derive(Debug, Clone, Serialize)]
pub struct Committed {
    pub document: ImportedDocument,
    /// Số Bookmark không còn đúng vị trí sau khi Thay file hay sửa bằng Office. Thêm mới thì là 0.
    pub lost_bookmarks: u32,
    /// Ảnh Tài liệu nhắc tới mà không có trong file (US-12).
    pub missing_images: Vec<String>,
}

impl Library {
    /// Bước đầu của `import_begin`, lúc còn khóa Thư viện: kiểm số file và nơi nhận. Thay file thì chỉ một file.
    pub fn import_plan(&self, target: ImportTarget, count: usize) -> Result<StagePlan, Error> {
        let c = self.db.conn();
        let max = match target {
            ImportTarget::SectionId(_) => settings::read(c, MAX_FILES_PER_IMPORT)?,
            ImportTarget::DocumentId(_) | ImportTarget::OfficeEdit(_) => 1,
        };
        if count > max {
            return Err(Error::TooManyFiles { max, count });
        }
        match target {
            ImportTarget::SectionId(id) => live_section(c, id)?,
            ImportTarget::DocumentId(id) => drop(revisions::replaceable(c, id)?),
            ImportTarget::OfficeEdit(id) => drop(office_edited(c, id)?),
        }
        let min_free_gb = settings::read(c, MIN_FREE_GB)?;
        Ok(StagePlan {
            library_dir: self.path.clone(),
            target,
            max_bytes: settings::read(c, MAX_FILE_MB)? * MIB,
            max_media_bytes: settings::read(c, MAX_MEDIA_MB)? * MIB,
            max_zip_entries: settings::read(c, MAX_ZIP_ENTRIES)?,
            min_free_bytes: min_free_gb * GIB,
            min_free_gb,
            max_sheet_rows: settings::read(c, MAX_SHEET_ROWS)?,
            region: self.region.region(),
            disk: Arc::clone(&self.disk),
            web: Arc::clone(&self.web),
        })
    }

    /// Bước cuối của `import_begin`, lúc đã khóa lại: tìm file trùng, cấp `item_id`.
    /// Trả về theo thứ tự tên file, số đọc như số.
    pub fn import_accept(&mut self, plan: StagePlan, staged: Vec<Staged>) -> Result<Vec<ImportItem>, Error> {
        if plan.library_dir != self.path {
            // Người dùng đã mở Thư viện khác trong lúc chép: bỏ các file đã chép vào Thư viện cũ.
            for s in staged {
                if let Ok(f) = s.result {
                    let _ = files::remove(&f.tmp);
                    f.ready.discard();
                }
            }
            return Err(Error::NoLibrary);
        }
        // Bản đang dùng, khi là Thay file. Tài liệu có thể vừa vào Thùng rác trong lúc chép: `import_commit` sẽ báo.
        let current = match plan.target {
            ImportTarget::SectionId(_) => None,
            ImportTarget::DocumentId(id) | ImportTarget::OfficeEdit(id) => {
                reader_sql::open_row(self.db.conn(), id, None)?.map(|r| r.blob_hash)
            }
        };
        let mut items = Vec::with_capacity(staged.len());
        for Staged { file_name, result } in staged {
            let f = match result {
                Ok(f) => f,
                Err(e) => {
                    items.push(ImportItem { item_id: None, file_name, kind: None, state: ItemState::Rejected(e) });
                    continue;
                }
            };
            // File gốc đang dùng bị hỏng thì nhận, để lấy lại nó.
            let repair = matches!(plan.target, ImportTarget::DocumentId(_)) && !files::is_original_intact(&self.path, &f.hash);
            if current.as_ref() == Some(&f.hash) && !repair {
                let _ = files::remove(&f.tmp);
                f.ready.discard();
                items.push(ImportItem { item_id: None, file_name, kind: None, state: ItemState::Rejected(Error::SameFile) });
                continue;
            }
            let c = self.db.conn();
            let state = match sql::live_copy(c, &f.hash)? {
                // Thay file thì người dùng đã chọn đúng file muốn có ở đây, nên không hỏi về bản trùng chỗ khác.
                _ if current.is_some() => ItemState::Ready,
                Some(found_in) => ItemState::Duplicate { found_in },
                None if sql::any_revision(c, &f.hash)? => ItemState::InTrash(trash::trashed_copy(c, &f.hash)?),
                None => ItemState::Ready,
            };
            let item_id = uuid::Uuid::new_v4().to_string();
            self.imports.pending.insert(
                item_id.clone(),
                Pending {
                    target: plan.target,
                    tmp: f.tmp,
                    hash: f.hash,
                    size: f.size,
                    kind: f.kind,
                    is_zip: f.is_zip,
                    file_name: file_name.clone(),
                    duplicate: !matches!(state, ItemState::Ready),
                    office: f.office,
                    from_web: f.from_web,
                    layout: false,
                    ready: f.ready,
                },
            );
            items.push(ImportItem { item_id: Some(item_id), file_name, kind: Some(f.kind), state });
        }
        items.sort_by(|a, b| text::natural_cmp(&a.file_name, &b.file_name));
        Ok(items)
    }

    /// Kiểm và nhận file, cả ba bước trong một lần khóa. Giao diện đi qua `commands`, ở đó bước chép
    /// chạy khi đã nhả khóa.
    #[cfg(test)]
    pub fn import_begin(&mut self, target: ImportTarget, paths: &[PathBuf]) -> Result<Vec<ImportItem>, Error> {
        let plan = self.import_plan(target, paths.len())?;
        let staged = paths.iter().map(|p| stage(&plan, p)).collect();
        self.import_accept(plan, staged)
    }

    /// Ghi một file đã nhận: thành Tài liệu mới ở cuối Mục, hoặc thành bản đang dùng của Tài liệu được Thay file. Gửi lại cùng `item_id` thì nhận lại Tài liệu đã ghi.
    /// `failure` là giao diện không đọc được file (PDF có password, hỏng): bỏ file, báo lỗi tương ứng.
    pub fn import_commit(
        &mut self,
        item_id: &str,
        allow_duplicate: bool,
        converted: Option<&Converted>,
        failure: Option<ConvertFailure>,
    ) -> Result<Committed, Error> {
        if let Some(done) = self.imports.done.get(item_id) {
            return Ok(done.clone());
        }
        let p = self.pending(item_id)?;
        if let Some(f) = failure {
            self.import_cancel(&[item_id.to_owned()]);
            return Err(match f {
                ConvertFailure::Password => Error::FilePassword,
                ConvertFailure::Corrupt => Error::FileCorrupt,
                ConvertFailure::Unsupported => Error::MediaUnsupported,
            });
        }
        if p.duplicate && !allow_duplicate {
            return Err(Error::DuplicateFile);
        }
        // Kiểm phần giao diện gửi lên trước khi đụng tới file: sai thì vẫn giữ file để gửi lại.
        let mut content = Content::default();
        let mut word = None;
        match p.kind {
            Kind::Pdf => (content.page_count, content.texts) = pdf_texts(converted)?,
            // Chỉ đọc bằng bản PDF, nên số Trang và chữ cũng lấy từ đó.
            _ if layout::only_layout(p.office) => {
                if !p.layout {
                    return Err(Error::ConvertedInvalid("chưa có bản PDF của Office"));
                }
                (content.page_count, content.texts) = pdf_texts(converted)?;
            }
            Kind::Word => {
                let html = converted.and_then(|c| c.html.as_deref()).ok_or(Error::ConvertedInvalid("Word cần HTML"))?;
                let mut v = view::word_view(&p.tmp, html)?;
                word = Some(std::mem::take(&mut v.html));
                content = v.into();
            }
            _ if p.ready.content.is_some() => {}
            _ => {
                if let Some(v) = view::of_file(&p.tmp, p.kind, p.is_zip)? {
                    content = v.into();
                }
            }
        }
        let mut p = self.imports.pending.remove(item_id).expect("vừa thấy ở trên");
        if let Some(ready) = p.ready.content.take() {
            content = ready;
        }
        let saved = word.map_or(Ok(()), |html| {
            Ok(files::write_new(&p.view_dir(&self.path)?.join(view::FILE), html.as_bytes())?)
        });
        let result = saved.and_then(|()| self.write_document(&p, &content));
        if result.is_err() {
            // File trong tmp/ có thể đã chuyển đi rồi; còn lại thì bỏ.
            let _ = files::remove(&p.tmp);
            p.ready.discard();
        }
        let Written { document, lost_bookmarks, .. } = result?;
        let done = Committed { document, lost_bookmarks, missing_images: content.missing_images };
        self.imports.done.insert(item_id.to_owned(), done.clone());
        Ok(done)
    }

    /// File đã nhận, chưa ghi.
    pub(super) fn pending(&self, item_id: &str) -> Result<&Pending, Error> {
        self.imports.pending.get(item_id).ok_or_else(|| Error::ImportItemInvalid(item_id.to_owned()))
    }

    pub(super) fn pending_mut(&mut self, item_id: &str) -> Result<&mut Pending, Error> {
        self.imports.pending.get_mut(item_id).ok_or_else(|| Error::ImportItemInvalid(item_id.to_owned()))
    }

    /// Chuyển file sang `originals/`, rồi ghi Tài liệu (hoặc cho bản cũ vào Thùng rác), bản file, chữ và Bản đọc
    /// trong một giao dịch. Lỗi ở bước nào thì Thư viện như trước.
    fn write_document(&mut self, p: &Pending, content: &Content) -> Result<Written, Error> {
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        match p.target {
            ImportTarget::SectionId(id) => live_section(self.db.conn(), id)?,
            ImportTarget::DocumentId(id) => drop(revisions::replaceable(self.db.conn(), id)?),
            ImportTarget::OfficeEdit(id) => drop(office_edited(self.db.conn(), id)?),
        }
        let created = files::promote_to_original(&self.path, &p.tmp, &p.hash)?;
        let tx = self.db.transaction()?;
        let (mut new_view, mut dropped) = (None, None);
        let written = match p.target {
            ImportTarget::SectionId(id) => insert_document(&tx, id, p, content),
            ImportTarget::DocumentId(id) => replace_file(&tx, id, p, content, days),
            ImportTarget::OfficeEdit(id) => take_office_edit(&tx, id, p, content, days).map(|(made, last)| {
                dropped = last;
                made
            }),
        };
        let committed = written.and_then(|made| {
            if made.repaired && files::is_dir(&files::view_dir(&self.path, made.revision_id)) {
                p.ready.discard();
            } else if let Some(dir) = &p.ready.view {
                files::promote_view(&self.path, dir, made.revision_id)?;
                new_view = Some(made.revision_id);
            }
            Ok(tx.commit().map(|()| made)?)
        });
        if let (Err(_), Some(revision_id)) = (&committed, new_view) {
            let _ = files::remove_dir(&files::view_dir(&self.path, revision_id));
        }
        if committed.is_err() && created && !sql::blob_exists(self.db.conn(), &p.hash).unwrap_or(true) {
            // Không dòng nào trỏ tới File gốc vừa tạo. Xóa không được thì lần mở sau dọn.
            let _ = files::remove_original(&self.path, &p.hash);
        }
        if let (Ok(_), Some(last)) = (&committed, dropped) {
            // Bản của lần lưu trước trong cùng lần sửa. Xóa không được thì lần mở sau dọn.
            let _ = files::remove_dir(&files::view_dir(&self.path, last.revision_id));
            if let Some(hash) = last.unused_hash {
                let _ = files::remove_original(&self.path, &hash);
            }
        }
        committed
    }

    /// Bỏ các file đã nhận mà chưa ghi. `item_id` lạ hay đã ghi thì bỏ qua.
    pub fn import_cancel(&mut self, item_ids: &[String]) {
        for id in item_ids {
            if let Some(p) = self.imports.pending.remove(id) {
                // Xóa không được thì lần mở sau dọn.
                let _ = files::remove(&p.tmp);
                p.ready.discard();
            }
        }
    }

    /// File đang thêm, cho giao diện đọc qua `bookdoc://import/{item_id}` để tạo Bản đọc.
    pub fn import_file(&self, item_id: &str) -> Option<(PathBuf, &'static str)> {
        let p = self.imports.pending.get(item_id)?;
        let mime = match p.kind {
            _ if p.is_zip => "application/zip",
            Kind::Image | Kind::Diagram => image_mime(&files::read_range(&p.tmp, 0, 512).ok()?),
            Kind::Audio | Kind::Video => media::mime(&files::read_range(&p.tmp, 0, 512).ok()?),
            kind => kind_mime(kind),
        };
        Some((p.tmp.clone(), mime))
    }

    /// File gốc của bản `revision_id` và kiểu MIME của nó, cho `bookdoc://original/`.
    pub fn original_file(&self, revision_id: i64) -> Result<Option<(PathBuf, &'static str)>, Error> {
        let Some(r) = sql::revision_file(self.db.conn(), revision_id)? else {
            return Ok(None);
        };
        let path = files::original_path(&self.path, &r.blob_hash);
        let mime = match r.kind.as_str() {
            _ if r.is_zip => "application/zip",
            "pdf" => kind_mime(Kind::Pdf),
            "md" => kind_mime(Kind::Md),
            "html" => kind_mime(Kind::Html),
            "txt" => kind_mime(Kind::Txt),
            "image" | "diagram" => image_mime(&files::read_range(&path, 0, 512).unwrap_or_default()),
            "audio" | "video" => media::mime(&files::read_range(&path, 0, 512).unwrap_or_default()),
            _ => "application/octet-stream",
        };
        Ok(Some((path, mime)))
    }

    /// Dọn phần dở của lần tắt app giữa chừng: mọi file trong `tmp/`, File gốc không có dòng `blobs` nào,
    /// và Bản đọc không có dòng `revisions` nào.
    /// Lỗi thì chỉ ghi lại; lần mở sau dọn tiếp.
    pub(super) fn clean_leftovers(&self) {
        for e in files::clear_dir(&files::tmp_dir(&self.path)) {
            eprintln!("Không dọn được tmp/: {e}");
        }
        let known: std::collections::HashSet<String> = match sql::all_blob_hashes(self.db.conn()) {
            Ok(h) => h.into_iter().collect(),
            Err(e) => return eprintln!("Không đọc được bảng blobs: {e}"),
        };
        for hash in files::original_hashes(&self.path) {
            if !known.contains(&hash)
                && let Err(e) = files::remove_original(&self.path, &hash)
            {
                eprintln!("Không xóa được File gốc thừa: {e}");
            }
        }
        let known: std::collections::HashSet<i64> = match sql::all_revision_ids(self.db.conn()) {
            Ok(ids) => ids.into_iter().collect(),
            Err(e) => return eprintln!("Không đọc được bảng revisions: {e}"),
        };
        for id in files::view_ids(&self.path) {
            if !known.contains(&id)
                && let Err(e) = files::remove_dir(&files::view_dir(&self.path, id))
            {
                eprintln!("Không xóa được Bản đọc thừa: {e}");
            }
        }
    }
}

const MIB: u64 = 1024 * 1024;
const GIB: u64 = 1024 * MIB;

/// Kiểm một file của người dùng rồi chép vào `tmp/` của Thư viện. Không cần khóa Thư viện.
/// File của người dùng chỉ được đọc, không bị di chuyển hay xóa.
pub fn stage(plan: &StagePlan, path: &Path) -> Staged {
    let file_name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Staged { file_name, result: stage_file(plan, path) }
}

fn stage_file(plan: &StagePlan, path: &Path) -> Result<StagedFile, Error> {
    let meta = std::fs::metadata(path).map_err(|e| Error::FileUnreadable { reason: e.to_string() })?;
    if meta.is_dir() {
        return Err(Error::FolderNotAccepted);
    }
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let is_zip = ext == "zip";
    // Loại của .zip là loại của file .md hay .html bên trong, biết được sau khi chép xong.
    let kind = if is_zip { None } else { Some(Kind::from_extension(&ext).ok_or(Error::FileTypeUnsupported { ext: ext.clone() })?) };
    let size = meta.len();
    if size == 0 {
        return Err(Error::FileEmpty);
    }
    let max = if matches!(kind, Some(Kind::Audio | Kind::Video)) { plan.max_media_bytes } else { plan.max_bytes };
    if size > max {
        return Err(Error::FileTooLarge { size_mb: size.div_ceil(MIB), max_mb: max / MIB });
    }
    // Không đọc được chỗ trống thì vẫn thêm; chép lỗi vì đầy đĩa thì báo lỗi ghi.
    if let Ok(free) = plan.disk.free_bytes(&plan.library_dir)
        && free < size.saturating_add(plan.min_free_bytes)
    {
        return Err(Error::DiskLow { free_bytes: free, min_gb: plan.min_free_gb });
    }
    let head = files::read_range(path, 0, 4096).map_err(|e| Error::FileUnreadable { reason: e.to_string() })?;
    match kind {
        // .docx, .xlsx có password thì Office bọc lại thành file kiểu cũ, xem `check_office`.
        Some(kind) => check_head(kind, &ext, &head)?,
        None if head.starts_with(b"PK\x03\x04") => {}
        // .zip không có file nào bên trong.
        None if head.starts_with(b"PK\x05\x06") => return Err(Error::ZipContentInvalid),
        None => return Err(Error::FileTypeMismatch { expected: "ZIP" }),
    }
    let copied = files::copy_hashing(path, &files::tmp_dir(&plan.library_dir)).map_err(|e| match e {
        CopyError::Read { source, .. } => Error::FileUnreadable { reason: source.to_string() },
        CopyError::Write(e) => e.into(),
    })?;
    let discard = |e: Error| {
        let _ = files::remove(&copied.path);
        e
    };
    if copied.len == 0 {
        return Err(discard(Error::FileEmpty));
    }
    let mut kind = match kind {
        Some(Kind::Video) => media::mp4_kind(&copied.path).map_err(discard)?,
        Some(kind) => kind,
        None => check_zip(&copied.path, plan).map_err(discard)?,
    };
    if !is_zip && (matches!(kind, Kind::Md | Kind::Txt | Kind::Html) || ext == "svg" || ext == "csv") {
        let bytes = std::fs::read(&copied.path).map_err(|e| discard(Error::Io { path: copied.path.clone(), reason: e.to_string() }))?;
        check_text(kind, &ext, &bytes).map_err(discard)?;
        if kind == Kind::Image && decode_text(&bytes).is_some_and(|s| diagram::texts(s).is_some()) {
            kind = Kind::Diagram;
        }
    }
    let ready = prepare(plan, kind, &ext, &copied.path).map_err(discard)?;
    let office = OfficeFormat::from_extension(&ext);
    let from_web = plan.web.is_marked(path);
    Ok(StagedFile { tmp: copied.path, hash: copied.sha256, size: copied.len, kind, is_zip, office, from_web, ready })
}

/// Giới hạn của gói .docx, .xlsx, .epub sau khi bung.
const PACKAGE_LIMITS: Limits = Limits { max_files: 50_000, max_bytes: GIB };

/// Kiểm kỹ .docx, .xlsx, .xls, .csv, .epub, và đọc luôn nội dung của bảng tính và EPUB.
fn prepare(plan: &StagePlan, kind: Kind, ext: &str, path: &Path) -> Result<Ready, Error> {
    match kind {
        Kind::Word if ext == "doc" => check_old_office(path, "WordDocument", "Word").map(|()| Ready::default()),
        Kind::Slide if ext == "ppt" => check_old_office(path, "PowerPoint Document", "PowerPoint").map(|()| Ready::default()),
        Kind::Word => check_office(path, "wordprocessingml.document", "Word").map(|()| Ready::default()),
        Kind::Slide => check_office(path, "presentationml.presentation", "PowerPoint").map(|()| Ready::default()),
        Kind::Epub => {
            let mut v = epub::epub_view(path, Some(PACKAGE_LIMITS))?;
            v.html.clear();
            Ok(Ready { content: Some(v.into()), view: None })
        }
        Kind::Sheet => {
            let format = match ext {
                "xlsx" => {
                    check_office(path, "spreadsheetml.sheet", "Excel")?;
                    sheet::Format::Xlsx
                }
                "xls" => sheet::Format::Xls,
                _ => sheet::Format::Csv,
            };
            let dir = files::new_view_dir(&plan.library_dir)?;
            let ready = Ready { content: None, view: Some(dir.clone()) };
            match sheet::convert(path, format, &dir.join(sheet::FILE), plan.max_sheet_rows, &plan.region) {
                Ok((count, texts)) => {
                    Ok(Ready { content: Some(Content { page_count: Some(count), texts, ..Default::default() }), ..ready })
                }
                Err(e) => {
                    ready.discard();
                    Err(e)
                }
            }
        }
        _ => Ok(Ready::default()),
    }
}

/// Kiểm .docx, .xlsx: đúng loại, không có password, không có macro. `kind` là phần giữa của kiểu nội dung chính.
/// File có macro đổi đuôi (.docm thành .docx) có kiểu nội dung khác, Office cũng không chịu mở.
fn check_office(path: &Path, kind: &str, name: &'static str) -> Result<(), Error> {
    let mismatch = || Error::FileTypeMismatch { expected: name };
    if files::read_range(path, 0, 4)? == OLE[..4] {
        // Office bọc file có password vào một file kiểu cũ, có luồng EncryptedPackage.
        let locked = std::fs::File::open(path).ok().and_then(|f| cfb::CompoundFile::open(f).ok());
        return Err(if locked.is_some_and(|c| c.exists("EncryptedPackage")) { Error::FilePassword } else { mismatch() });
    }
    let mut package = Archive::open(path, Some(PACKAGE_LIMITS))?;
    let types = package.read("[Content_Types].xml")?.ok_or_else(mismatch)?;
    let types = String::from_utf8_lossy(&types);
    if types.contains(&format!("{kind}.main+xml")) { Ok(()) } else { Err(mismatch()) }
}

/// Kiểm .doc, .ppt: có luồng `stream` của đúng app đó, và không có password.
fn check_old_office(path: &Path, stream: &str, name: &'static str) -> Result<(), Error> {
    let file = std::fs::File::open(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?;
    let mut package = cfb::CompoundFile::open(file).map_err(|_| Error::FileCorrupt)?;
    if package.exists("EncryptedPackage") {
        return Err(Error::FilePassword);
    }
    if !package.is_stream(stream) {
        return Err(Error::FileTypeMismatch { expected: name });
    }
    let mut start = |stream: &str, len: usize| -> Option<Vec<u8>> {
        let mut bytes = vec![0; len];
        std::io::Read::read_exact(&mut package.open_stream(stream).ok()?, &mut bytes).ok()?;
        Some(bytes)
    };
    let locked = match name {
        // Bit fEncrypted trong phần đầu của luồng WordDocument (MS-DOC, FibBase).
        "Word" => start(stream, 12).ok_or(Error::FileCorrupt)?[11] & 1 == 1,
        // Dấu hiệu file có password trong luồng Current User (MS-PPT, CurrentUserAtom).
        _ => start("Current User", 16).ok_or(Error::FileCorrupt)?[12..] == 0xF3D1_C4DF_u32.to_le_bytes(),
    };
    if locked { Err(Error::FilePassword) } else { Ok(()) }
}

/// Chữ ký của file Office kiểu cũ (.doc, .xls, .ppt).
const OLE: &[u8] = b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1";

impl From<view::View> for Content {
    fn from(v: view::View) -> Self {
        let texts = v.texts.into_iter().map(|(char_start, body)| TextPart { page_no: None, char_start, body }).collect();
        Content { page_count: None, texts, had_script: v.had_script, missing_images: v.missing }
    }
}

/// Kiểm .zip theo US-12 và trả về loại của file chính bên trong.
fn check_zip(path: &Path, plan: &StagePlan) -> Result<Kind, Error> {
    let mut bundle = Bundle::open(path, Some(Limits { max_files: plan.max_zip_entries, max_bytes: plan.max_bytes }))?;
    let bytes = bundle.main()?;
    if bytes.is_empty() {
        return Err(Error::FileEmpty);
    }
    check_text(bundle.kind(), bundle.kind().as_str(), &bytes)?;
    Ok(bundle.kind())
}

/// Tên loại theo đuôi, cho câu "File này không phải {loại}."
fn expected_name(kind: Kind, ext: &str) -> &'static str {
    match (kind, ext) {
        (Kind::Pdf, _) => "PDF",
        (Kind::Word, _) => "Word",
        (Kind::Sheet, "csv") => "file CSV",
        (Kind::Sheet, _) => "Excel",
        (Kind::Slide, _) => "PowerPoint",
        (Kind::Epub, _) => "EPUB",
        (Kind::Md, _) => "Markdown",
        (Kind::Html, _) => "HTML",
        (Kind::Txt, _) => "file chữ",
        (Kind::Image, "svg") => "ảnh SVG",
        (Kind::Image, _) => "ảnh",
        (Kind::Diagram, _) => "Sơ đồ",
        (Kind::Audio, _) => "MP3",
        (Kind::Video, _) => "MP4",
    }
}

/// Kiểm vài KB đầu: nội dung phải khớp loại theo đuôi.
fn check_head(kind: Kind, ext: &str, head: &[u8]) -> Result<(), Error> {
    let ok = match (kind, ext) {
        // PDF cho phép vài byte rác trước %PDF-, pdf.js cũng vậy.
        (Kind::Pdf, _) => head[..head.len().min(1024)].windows(5).any(|w| w == b"%PDF-"),
        (Kind::Image, "svg") => true,
        (Kind::Image, _) => raster_mime(head).is_some(),
        (Kind::Diagram, _) => true,
        (Kind::Audio, _) => media::is_mp3(head),
        (Kind::Video, _) => media::is_mp4(head),
        (Kind::Word, "doc") | (Kind::Slide, "ppt") => head.starts_with(OLE),
        (Kind::Word | Kind::Slide, _) | (Kind::Sheet, "xlsx") => head.starts_with(b"PK\x03\x04") || head.starts_with(OLE),
        (Kind::Sheet, "xls") => head.starts_with(OLE),
        (Kind::Epub, _) => head.starts_with(b"PK\x03\x04"),
        (Kind::Md | Kind::Txt | Kind::Html | Kind::Sheet, _) => true,
    };
    if ok { Ok(()) } else { Err(Error::FileTypeMismatch { expected: expected_name(kind, ext) }) }
}

/// Kiểm cả file chữ. .md, .txt nhận mọi bảng mã mà `text::decode` đọc được (US-16).
/// .svg đưa thẳng cho WebView2 nên phải là UTF-8, và có thẻ `<svg`.
fn check_text(kind: Kind, ext: &str, bytes: &[u8]) -> Result<(), Error> {
    let mismatch = || Error::FileTypeMismatch { expected: expected_name(kind, ext) };
    if kind == Kind::Html {
        let text = text::decode_html(bytes).ok_or_else(mismatch)?;
        return if has_tag(&text) { Ok(()) } else { Err(mismatch()) };
    }
    if ext != "svg" {
        return text::decode(bytes).map(|_| ()).ok_or_else(mismatch);
    }
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return Err(Error::TextNotUtf8);
    }
    if bytes.contains(&0) {
        return Err(mismatch());
    }
    let text = decode_text(bytes).ok_or(Error::TextNotUtf8)?;
    if !is_svg(text) {
        return Err(mismatch());
    }
    Ok(())
}

/// Chữ UTF-8, bỏ BOM ở đầu nếu có.
fn decode_text(bytes: &[u8]) -> Option<&str> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    std::str::from_utf8(bytes).ok()
}

/// Bắt đầu bằng thẻ, và có thẻ `<svg` ở phần đầu (sau khai báo XML, chú thích, DOCTYPE).
fn is_svg(text: &str) -> bool {
    let start = text.trim_start();
    let head: String = start.chars().take(4096).collect::<String>().to_ascii_lowercase();
    start.starts_with('<') && head.contains("<svg")
}

/// Có ít nhất một thẻ: `<` rồi tới chữ cái.
fn has_tag(text: &str) -> bool {
    text.as_bytes().windows(2).any(|w| w[0] == b'<' && w[1].is_ascii_alphabetic())
}

/// Kiểu MIME của ảnh đi kèm trong .zip, .docx, .epub, theo nội dung. `None` khi không phải ảnh.
pub(super) fn attached_image_mime(bytes: &[u8]) -> Option<&'static str> {
    let bmp = || bytes.starts_with(b"BM").then_some("image/bmp");
    raster_mime(bytes).or_else(bmp).or_else(|| is_svg(decode_text(bytes)?).then_some("image/svg+xml"))
}

fn raster_mime(head: &[u8]) -> Option<&'static str> {
    if head.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if head.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if head.starts_with(b"GIF87a") || head.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if head.len() >= 12 && head.starts_with(b"RIFF") && &head[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

/// Kiểu MIME của ảnh theo nội dung. Không phải ảnh raster thì là SVG, vì lúc thêm đã kiểm.
fn image_mime(head: &[u8]) -> &'static str {
    raster_mime(head).unwrap_or("image/svg+xml")
}

fn kind_mime(kind: Kind) -> &'static str {
    match kind {
        Kind::Pdf => "application/pdf",
        Kind::Md => "text/markdown; charset=utf-8",
        Kind::Txt => "text/plain; charset=utf-8",
        // File lạ: để trình duyệt không bao giờ coi đây là một trang web. Bản đọc đi qua bookdoc://view/.
        Kind::Html => "text/plain; charset=utf-8",
        Kind::Word | Kind::Sheet | Kind::Slide | Kind::Epub | Kind::Image | Kind::Diagram | Kind::Audio | Kind::Video => "application/octet-stream",
    }
}

/// Mục đang dùng: không có thì `SectionNotFound`, nằm trong Thùng rác (kể cả theo Sách) thì `ItemInTrash`.
pub(super) fn live_section(c: &crate::store::Conn, id: i64) -> Result<(), Error> {
    match sql::section_in_trash(c, id)? {
        None => Err(Error::SectionNotFound(id)),
        Some(true) => Err(Error::ItemInTrash),
        Some(false) => Ok(()),
    }
}

/// Số Trang và chữ từng Trang của PDF, kiểm lại phần giao diện gửi lên.
fn pdf_texts(converted: Option<&Converted>) -> Result<(Option<u32>, Vec<TextPart>), Error> {
    let c = converted.ok_or(Error::ConvertedInvalid("PDF cần số Trang"))?;
    let pages = c.page_count.filter(|n| *n > 0).ok_or(Error::ConvertedInvalid("PDF cần số Trang"))?;
    let mut parts = Vec::with_capacity(c.texts.len());
    let mut at = 0u64;
    for t in &c.texts {
        let page = t.page_no.filter(|n| (1..=pages).contains(n)).ok_or(Error::ConvertedInvalid("số Trang ngoài PDF"))?;
        parts.push(TextPart { page_no: Some(page), char_start: at, body: t.body.clone() });
        at += t.body.chars().count() as u64;
    }
    Ok((Some(pages), parts))
}

/// Tên Tài liệu từ tên file: bỏ đuôi, gọn khoảng trắng, tối đa 200 ký tự.
fn title_from_file_name(file_name: &str) -> String {
    let stem = Path::new(file_name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let mut title = text::clean_name(&stem);
    if title.is_empty() {
        title = text::clean_name(file_name);
    }
    if title.is_empty() {
        title = "Không tên".into();
    }
    title.chars().take(MAX_TITLE).collect()
}

/// Những gì đọc được từ file, để ghi vào database.
#[derive(Debug, Default)]
pub(super) struct Content {
    page_count: Option<u32>,
    texts: Vec<TextPart>,
    had_script: bool,
    missing_images: Vec<String>,
}

/// File của một bản mới, đã nằm trong `originals/`.
pub(super) struct NewFile {
    pub hash: String,
    pub size: u64,
    pub name: String,
    pub kind: Kind,
    pub is_zip: bool,
    /// Có bản PDF do Office tạo.
    pub layout: bool,
    /// Có dấu "tải từ mạng".
    pub from_web: bool,
}

/// Ghi bản file và chữ của nó. `origin` như cột `revisions.origin`. Trả về `id` của bản.
pub(super) fn insert_revision(tx: &Tx<'_>, document_id: i64, file: &NewFile, origin: &str, content: &Content) -> Result<i64, Error> {
    let revision = NewRevision {
        document_id,
        blob_hash: &file.hash,
        file_name: &file.name,
        kind: if file.kind == Kind::Diagram { Kind::Image } else { file.kind }.as_str(),
        is_diagram: file.kind == Kind::Diagram,
        origin,
        is_zip: file.is_zip,
        page_count: content.page_count,
        has_text: content.texts.iter().any(|t| !t.body.trim().is_empty()),
        has_layout: file.layout,
        from_web: file.from_web,
        had_script: content.had_script,
        missing_images: &serde_json::to_string(&content.missing_images).expect("danh sách chữ luôn đổi được ra JSON"),
    };
    let revision_id = sql::insert_revision(tx, &revision)?;
    sql::insert_texts(tx, revision_id, &content.texts)?;
    Ok(revision_id)
}

/// Một lần ghi file đã nhận.
struct Written {
    document: ImportedDocument,
    revision_id: i64,
    lost_bookmarks: u32,
    /// Không có bản mới, chỉ lấy lại File gốc bị hỏng của bản đang dùng.
    repaired: bool,
}

fn insert_document(tx: &Tx<'_>, section_id: i64, p: &Pending, content: &Content) -> Result<Written, Error> {
    // Mục có thể vừa vào Thùng rác trong lúc chép file.
    live_section(tx, section_id)?;
    let title = title_from_file_name(&p.file_name);
    books_sql::insert_blob(tx, &p.hash, p.size)?;
    let (id, position) = sql::insert_document(tx, section_id, &title, &text::fold(&title))?;
    let revision_id = insert_revision(tx, id, &p.new_file(), "import", content)?;
    let document = ImportedDocument {
        id,
        title,
        section_id,
        position,
        kind: p.kind,
        page_count: content.page_count,
        status: ReadStatus::Unread,
    };
    Ok(Written { document, revision_id, lost_bookmarks: 0, repaired: false })
}

/// Thay file (US-27): bản đang dùng vào Thùng rác, file mới lên thay. Tên, vị trí và Trạng thái đọc giữ nguyên.
/// Đúng file đang dùng thì File gốc vừa được lấy lại, không có gì khác phải đổi.
fn replace_file(
    tx: &Tx<'_>,
    document_id: i64,
    p: &Pending,
    content: &Content,
    days: u32,
) -> Result<Written, Error> {
    let old = revisions::replaceable(tx, document_id)?;
    if old.blob_hash == p.hash {
        let document = replaced_document(tx, document_id, old.title, p.kind, content.page_count)?;
        return Ok(Written { document, revision_id: old.revision_id, lost_bookmarks: 0, repaired: true });
    }
    replace_revision(tx, document_id, old, &p.new_file(), content, Reason::Replaced, days)
}

/// Lấy bản vừa lưu trong Office (US-40). Lần lấy đầu của lần sửa thì bản trước lúc sửa thành Bản cũ; các lần sau thì
/// bản của lần lấy trước bị bỏ hẳn, nên cả lần sửa chỉ có một Bản cũ.
fn take_office_edit(
    tx: &Tx<'_>,
    document_id: i64,
    p: &Pending,
    content: &Content,
    days: u32,
) -> Result<(Written, Option<LastTake>), Error> {
    let (session, old) = office_edited(tx, document_id)?;
    // Bản làm việc có tên cắt ngắn, và Office lưu xong có thể mất dấu "tải từ mạng": giữ như bản trước.
    let file = NewFile { name: old.file_name.clone(), from_web: old.from_web || p.from_web, ..p.new_file() };
    let last = (old.revision_id != session.base_revision_id).then(|| (old.revision_id, old.blob_hash.clone()));
    let made = replace_revision(tx, document_id, old, &file, content, Reason::Office, days)?;
    edit_sql::set_last_hash(tx, &session.id, &p.hash)?;
    let Some((revision_id, hash)) = last else { return Ok((made, None)) };
    revisions_sql::delete_old(tx, revision_id)?;
    let unused = books_sql::delete_blob_if_unused(tx, &hash)?;
    Ok((made, Some(LastTake { revision_id, unused_hash: unused.then_some(hash) })))
}

/// Bản của lần lấy trước, vừa bị bỏ khỏi database: còn phải xóa Bản đọc và File gốc của nó.
struct LastTake {
    revision_id: i64,
    unused_hash: Option<String>,
}

/// Lần sửa bằng Office đang mở của Tài liệu, và Tài liệu đó.
fn office_edited(c: &Conn, document_id: i64) -> Result<(edit_sql::OfficeRow, OpenRow), Error> {
    let row = live_document(c, document_id)?;
    let session = edit_sql::office_session_of(c, document_id)?.ok_or(Error::EditSessionInvalid)?;
    Ok((session, row))
}

/// Bản đang dùng `old` vào Thùng rác, `file` lên thay. Tên, vị trí và Trạng thái đọc giữ nguyên.
fn replace_revision(
    tx: &Tx<'_>,
    document_id: i64,
    old: OpenRow,
    file: &NewFile,
    content: &Content,
    reason: Reason,
    days: u32,
) -> Result<Written, Error> {
    if old.blob_hash == file.hash {
        return Err(Error::SameFile);
    }
    books_sql::insert_blob(tx, &file.hash, file.size)?;
    revisions::retire(tx, &old, reason, days)?;
    let origin = if reason == Reason::Office { "office" } else { "import" };
    let revision_id = insert_revision(tx, document_id, file, origin, content)?;
    revisions::keep_place(tx, document_id, &old)?;
    let lost_bookmarks = bookmarks::refit(tx, document_id)?;
    let document = replaced_document(tx, document_id, old.title, file.kind, content.page_count)?;
    Ok(Written { document, revision_id, lost_bookmarks, repaired: false })
}

/// Tài liệu sau khi Thay file: chỗ nằm và Trạng thái đọc như cũ.
fn replaced_document(
    tx: &Tx<'_>,
    id: i64,
    title: String,
    kind: Kind,
    page_count: Option<u32>,
) -> Result<ImportedDocument, Error> {
    let (section_id, position) = edit_sql::place(tx, id)?.ok_or(Error::DocumentNotFound(id))?;
    let (last_read_at, finished_at) = reader_sql::read_times(tx, id)?;
    let status = ReadStatus::of(last_read_at.as_deref(), finished_at.as_deref());
    Ok(ImportedDocument { id, title, section_id, position, kind, page_count, status })
}

#[cfg(test)]
mod tests;
