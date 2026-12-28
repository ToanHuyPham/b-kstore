//! Viết mới, sửa Bài viết, .md, .txt, Sơ đồ ngay trong app, và tự lưu (US-37, US-38, US-39, US-52).
//! Với Sơ đồ, "chữ" là nội dung file .svg.
//!
//! Mỗi lần sửa là một dòng `edit_sessions`: chữ của bản nháp nằm trong đó, ảnh vừa chèn nằm trong
//! `drafts/{session_id}/`. File gốc không bị đụng tới. Bấm Xong thì tạo bản file mới, bản trước thành Bản cũ;
//! không đổi gì thì không tạo bản mới. Bài viết có ảnh được lưu thành .zip gồm file .md và ảnh.
//!
//! Nét vẽ thẳng lên bài (US-53) cũng nằm trong dòng đó, bấm Xong mới thay cho các nét của Tài liệu.
//!
//! Chữ đưa cho khung soạn luôn xuống dòng bằng `\n`. File dùng `\r\n` thì lúc lưu đổi lại như cũ.

use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

use super::archive::key;
use super::books::{MAX_TITLE, ReadStatus};
use super::bundle::Bundle;
use super::import::{self, Kind, NewFile};
use super::reader::live_document;
use super::revisions::{self, Reason};
use super::settings::{self, DRAFT_SAVE_SECONDS, MAX_FILE_MB, MIN_FREE_GB, TRASH_DAYS};
use super::view::{self, Attached};
use super::strokes::{self, DraftStroke, Stroke};
use super::{Error, Library, bookmarks, diagram, office_edit, text};
use crate::files;
use crate::store::edit::{self as sql, SessionRow};
use crate::store::reader::{self as reader_sql, OpenRow};
use crate::store::{books as books_sql, import as import_sql};

/// Tên khi Bài viết không có tên và không có chữ nào.
const UNTITLED: &str = "Chưa đặt tên";
/// Thư mục ảnh trong .zip, cạnh file .md.
const IMAGE_DIR: &str = "images";
const MIB: u64 = 1024 * 1024;

/// Chỗ đặt Bài viết mới: cuối một Mục, hoặc ngay sau một Tài liệu.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteTarget {
    SectionId(i64),
    AfterDocumentId(i64),
}

/// Những gì khung soạn cần để mở.
#[derive(Debug, Clone, Serialize)]
pub struct EditSession {
    pub session_id: String,
    pub document_id: i64,
    pub book_id: i64,
    pub book_title: String,
    pub section_title: String,
    /// `md`, `txt` hoặc `diagram`.
    pub kind: String,
    /// Bài viết chưa bấm Xong lần nào.
    pub is_new: bool,
    pub title: String,
    pub body: String,
    /// Đang mở lại bản nháp của lần viết dở: đã khác bản trước.
    pub changed: bool,
    /// Nét bút trên chữ, theo thứ tự vẽ.
    pub strokes: Vec<Stroke>,
    /// Bản nháp đã vẽ hay tẩy gì đó so với Tài liệu.
    pub drawn: bool,
    pub saved_at: Option<String>,
    /// Chỗ đang đọc, đếm theo ký tự trong `body`.
    pub char_offset: Option<u64>,
    /// Ngừng gõ bao nhiêu giây thì ghi bản nháp.
    pub draft_save_seconds: u64,
}

/// Bài đang viết dở, hiện ở màn hình chính.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Draft {
    pub session_id: String,
    pub document_id: i64,
    pub book_id: i64,
    pub title: String,
}

/// Kết quả bấm Xong.
#[derive(Debug, Clone, Serialize)]
pub struct Finished {
    /// `None` khi Bài viết mới không có gì, nên không được tạo.
    pub document: Option<EditedDocument>,
    /// Bản trước, nay là Bản cũ. `None` khi không đổi chữ nào, hoặc là lần Xong đầu của Bài viết.
    pub old_revision: Option<OldRevision>,
    /// Số Bookmark vừa không còn đúng vị trí.
    pub lost_bookmarks: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct EditedDocument {
    pub id: i64,
    pub title: String,
    pub kind: String,
    pub status: ReadStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OldRevision {
    pub id: i64,
    pub expires_at: String,
}

/// Ảnh hiện trong khung soạn. Đọc khi đã nhả khóa Thư viện.
pub enum DraftImage {
    /// Ảnh vừa chèn, trong `drafts/`.
    New(PathBuf),
    /// Ảnh có sẵn trong .zip của bản trước.
    Old { archive: PathBuf, path: String },
}

impl DraftImage {
    /// Kiểu MIME và nội dung. `None` khi không còn ảnh này.
    pub fn read(&self) -> Result<Option<(&'static str, Vec<u8>)>, Error> {
        let bytes = match self {
            DraftImage::New(path) => std::fs::read(path).ok(),
            DraftImage::Old { archive, path } => Bundle::open(archive, None)?.read(path)?,
        };
        Ok(bytes.and_then(|b| import::attached_image_mime(&b).map(|mime| (mime, b))))
    }
}

/// Đọc ảnh kéo từ File Explorer vào. File của người dùng chỉ được đọc.
pub fn read_image(path: &Path, max: u64) -> Result<Vec<u8>, Error> {
    let unreadable = |reason: String| Error::FileUnreadable { reason };
    let meta = std::fs::metadata(path).map_err(|e| unreadable(e.to_string()))?;
    if meta.is_dir() {
        return Err(Error::FolderNotAccepted);
    }
    if meta.len() > max {
        return Err(Error::FileTooLarge { size_mb: meta.len().div_ceil(MIB), max_mb: max / MIB });
    }
    std::fs::read(path).map_err(|e| unreadable(e.to_string()))
}

/// Đuôi file của ảnh chèn vào bài hay dán lên Tài liệu, theo nội dung. Không nhận thì trả lỗi.
pub(super) fn image_ext(bytes: &[u8], max: u64) -> Result<&'static str, Error> {
    if bytes.is_empty() {
        return Err(Error::FileEmpty);
    }
    let size = bytes.len() as u64;
    if size > max {
        return Err(Error::FileTooLarge { size_mb: size.div_ceil(MIB), max_mb: max / MIB });
    }
    match import::attached_image_mime(bytes) {
        Some("image/png") => Ok("png"),
        Some("image/jpeg") => Ok("jpg"),
        Some("image/webp") => Ok("webp"),
        Some("image/gif") => Ok("gif"),
        Some("image/svg+xml") => Ok("svg"),
        _ => Err(Error::FileTypeMismatch { expected: "ảnh PNG, JPG, WEBP, GIF hay SVG" }),
    }
}

/// Bản đang được sửa: chữ của nó và các file đi kèm.
struct Base {
    text: String,
    crlf: bool,
    /// File gốc, khi nó là .zip.
    archive: Option<PathBuf>,
    /// Thư mục và đường dẫn của file .md trong .zip.
    dir: String,
    main: Option<String>,
    /// Đường dẫn ảnh và CSS trong .zip, theo `key`.
    names: HashMap<String, String>,
}

impl Base {
    /// `path` là File gốc, `is_zip` là .zip gồm .md và ảnh.
    fn open(path: &Path, is_zip: bool) -> Result<Base, Error> {
        let mut base = Base { text: String::new(), crlf: false, archive: None, dir: String::new(), main: None, names: HashMap::new() };
        let bytes = if is_zip {
            let mut bundle = Bundle::open(path, None)?;
            base.archive = Some(path.to_owned());
            base.dir = bundle.dir().to_owned();
            base.main = Some(bundle.main_name().to_owned());
            base.names = bundle.names();
            bundle.main()?
        } else {
            std::fs::read(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?
        };
        let text = text::decode(&bytes).ok_or(Error::FileCorrupt)?;
        base.crlf = text.split_once('\n').is_some_and(|(line, _)| line.ends_with('\r'));
        base.text = unix_lines(&text);
        Ok(base)
    }

    /// Đường dẫn trong .zip của ảnh mới `name`.
    fn image_path(&self, name: &str) -> String {
        let dir = if self.dir.is_empty() { String::new() } else { format!("{}/", self.dir) };
        format!("{dir}{IMAGE_DIR}/{name}")
    }

    /// Các file đi kèm, gồm cả ảnh mới `new`, để hiểu địa chỉ ảnh viết trong bài.
    fn attached(&self, new: &[String]) -> Attached {
        let mut names = self.names.clone();
        for name in new {
            let path = self.image_path(name);
            names.entry(key(&path)).or_insert(path);
        }
        Attached::new(&self.dir, Arc::new(names))
    }
}

/// Các nét trong bản nháp. `None` là chưa vẽ, chưa tẩy gì.
fn draft_strokes(s: &SessionRow) -> Result<Option<Vec<DraftStroke>>, Error> {
    s.strokes.as_deref().map(|json| serde_json::from_str(json).map_err(|_| Error::EditSessionInvalid)).transpose()
}

impl Library {
    /// Viết mới: tạo Bài viết trống và mở lần sửa đầu tiên của nó. Rời đi mà chưa gõ gì thì `finish_edit` xóa nó.
    pub fn create_note(&mut self, target: NoteTarget) -> Result<EditSession, Error> {
        self.create(target, Kind::Md)
    }

    /// Sơ đồ mới, như `create_note`.
    pub fn create_diagram(&mut self, target: NoteTarget) -> Result<EditSession, Error> {
        self.create(target, Kind::Diagram)
    }

    fn create(&mut self, target: NoteTarget, kind: Kind) -> Result<EditSession, Error> {
        let empty = files::sha256_hex(b"");
        let session_id = uuid::Uuid::new_v4().to_string();
        let created = !import_sql::blob_exists(self.db.conn(), &empty)?;
        files::store_original(&self.path, &empty, b"")?;
        let tx = self.db.transaction()?;
        let made = (|| {
            let (section_id, after) = match target {
                NoteTarget::SectionId(id) => (id, None),
                NoteTarget::AfterDocumentId(id) => {
                    live_document(&tx, id)?;
                    let (section_id, position) = sql::place(&tx, id)?.ok_or(Error::DocumentNotFound(id))?;
                    (section_id, Some(position))
                }
            };
            import::live_section(&tx, section_id)?;
            books_sql::insert_blob(&tx, &empty, 0)?;
            let (id, _) = import_sql::insert_document(&tx, section_id, UNTITLED, &text::fold(UNTITLED))?;
            if let Some(after) = after {
                sql::move_after(&tx, id, section_id, after)?;
            }
            let base = NewFile { hash: empty.clone(), size: 0, name: format!("{UNTITLED}.{}", extension(kind)), kind, is_zip: false, layout: false, from_web: false };
            let revision_id = import::insert_revision(&tx, id, &base, "written", &Default::default())?;
            sql::insert_session(&tx, &session_id, id, revision_id, true, "")?;
            Ok(id)
        })();
        let id = match made.and_then(|id| Ok(tx.commit().map(|()| id)?)) {
            Ok(id) => id,
            Err(e) => {
                if created {
                    let _ = files::remove_original(&self.path, &empty);
                }
                return Err(e);
            }
        };
        self.open_session(id)
    }

    /// Bắt đầu sửa, hoặc mở lại lần sửa còn dở. Chỉ Bài viết, .md, .txt và Sơ đồ sửa được trong app.
    pub fn begin_edit(&mut self, document_id: i64) -> Result<EditSession, Error> {
        let row = live_document(self.db.conn(), document_id)?;
        if !matches!(row.kind.as_str(), "md" | "txt" | "diagram") {
            return Err(Error::NotEditable);
        }
        if sql::session_of(self.db.conn(), document_id)?.is_none() {
            // Đọc thử trước, để file hỏng thì không mở lần sửa nào.
            self.base(&row)?;
            let tx = self.db.transaction()?;
            sql::insert_session(&tx, &uuid::Uuid::new_v4().to_string(), document_id, row.revision_id, false, &row.title)?;
            tx.commit()?;
        }
        self.open_session(document_id)
    }

    fn open_session(&self, document_id: i64) -> Result<EditSession, Error> {
        let c = self.db.conn();
        let row = live_document(c, document_id)?;
        let s = sql::session_of(c, document_id)?.ok_or(Error::EditSessionInvalid)?;
        let base = self.base(&row)?;
        let changed = s.body.is_some() || (!s.is_new && s.title != row.title);
        let drawn = draft_strokes(&s)?;
        Ok(EditSession {
            document_id,
            book_id: row.book_id,
            book_title: row.book_title,
            section_title: row.section_title,
            kind: row.kind,
            is_new: s.is_new,
            title: s.title,
            changed,
            saved_at: (changed || drawn.is_some()).then_some(s.updated_at),
            drawn: drawn.is_some(),
            strokes: match drawn {
                Some(list) => list.into_iter().map(Into::into).collect(),
                None => self.strokes(document_id)?.into_iter().filter(|s| s.place.anchor.is_some()).collect(),
            },
            char_offset: row.position.char_offset.map(|n| from_file_offset(&base, n)),
            body: s.body.unwrap_or(base.text),
            draft_save_seconds: settings::read(c, DRAFT_SAVE_SECONDS)?,
            session_id: s.id,
        })
    }

    /// Ghi bản nháp, trả về giờ ghi. `body` là `None` khi chữ đang giống hệt bản trước.
    pub fn save_draft(&mut self, session_id: &str, title: &str, body: Option<&str>) -> Result<String, Error> {
        let title: String = title.chars().take(MAX_TITLE).collect();
        let tx = self.db.transaction()?;
        let saved = sql::save_draft(&tx, session_id, &title, body)?.ok_or(Error::EditSessionInvalid)?;
        tx.commit()?;
        Ok(saved)
    }

    /// Cất mọi Nét bút của bài đang viết vào bản nháp. `None` là đang giống hệt Tài liệu.
    pub fn save_draft_strokes(&mut self, session_id: &str, strokes: Option<&[DraftStroke]>) -> Result<(), Error> {
        let (_, row) = self.session(session_id)?;
        strokes::check_draft(self.db.conn(), &row, strokes.unwrap_or_default())?;
        let json = strokes.map(|s| serde_json::to_string(s).expect("nét luôn đổi được ra JSON"));
        let tx = self.db.transaction()?;
        if !sql::save_strokes(&tx, session_id, json.as_deref())? {
            return Err(Error::EditSessionInvalid);
        }
        tx.commit()?;
        Ok(())
    }

    /// Ảnh chèn vào bài nặng tối đa bấy nhiêu byte, như lúc Thêm file (US-10).
    pub fn edit_image_limit(&self) -> Result<u64, Error> {
        Ok(settings::read(self.db.conn(), MAX_FILE_MB)? * MIB)
    }

    /// Cất ảnh vừa chèn vào bản nháp. Trả về địa chỉ để viết trong bài, ví dụ `images/3f2a….png`.
    pub fn add_edit_image(&mut self, session_id: &str, bytes: &[u8]) -> Result<String, Error> {
        let (_, row) = self.session(session_id)?;
        if row.kind != "md" {
            return Err(Error::NotEditable);
        }
        let ext = image_ext(bytes, self.edit_image_limit()?)?;
        let size = bytes.len() as u64;
        self.check_disk(size)?;
        // Tên theo nội dung: dán hai lần một ảnh thì chỉ có một file, và không trùng tên với ảnh có sẵn.
        let name = format!("{}.{ext}", &files::sha256_hex(bytes)[..16]);
        let dir = files::draft_dir(&self.path, session_id);
        files::create_dir(&dir)?;
        let path = dir.join(&name);
        // Cỡ khác là lần ghi trước bị dở, ví dụ đầy đĩa.
        if files::len(&path).ok() != Some(size) {
            let _ = files::remove(&path);
            files::write_new(&path, bytes)?;
        }
        Ok(format!("{IMAGE_DIR}/{name}"))
    }

    /// Ảnh có địa chỉ `address` trong bài đang viết. `None` khi không có lần sửa hay ảnh này.
    pub fn draft_image(&self, session_id: &str, address: &str) -> Result<Option<DraftImage>, Error> {
        let Ok((_, row)) = self.session(session_id) else { return Ok(None) };
        let base = self.base(&row)?;
        let dir = files::draft_dir(&self.path, session_id);
        let new = files::file_names(&dir);
        let Some(path) = base.attached(&new).file(&base.dir, address) else { return Ok(None) };
        Ok(match (new.iter().find(|n| base.image_path(n) == path), base.archive) {
            (Some(name), _) => Some(DraftImage::New(dir.join(name))),
            (None, Some(archive)) => Some(DraftImage::Old { archive, path }),
            (None, None) => None,
        })
    }

    /// Các bài đang viết dở từ lần tắt app giữa chừng (US-39).
    pub(super) fn drafts(&self) -> Result<Vec<Draft>, Error> {
        let rows = sql::open_sessions(self.db.conn())?;
        Ok(rows
            .into_iter()
            .map(|(book_id, s)| Draft {
                // Bản nháp .txt cũng đi qua đây; chữ thường thì Markdown đọc ra cùng dòng đầu.
                title: title_or_first_line(&s.title, s.body.as_deref().unwrap_or_default(), Kind::Md),
                session_id: s.id,
                document_id: s.document_id,
                book_id,
            })
            .collect())
    }

    /// Bấm Xong. `body` là `None` khi chữ giống hệt bản trước, lúc đó không tạo bản mới.
    /// `char_offset` là chỗ đang xem trong `body`, để mở ra đọc đúng chỗ vừa viết.
    /// Các nét lấy từ bản nháp, nên gọi `save_draft_strokes` trước.
    pub fn finish_edit(
        &mut self,
        session_id: &str,
        title: &str,
        body: Option<&str>,
        char_offset: Option<u64>,
    ) -> Result<Finished, Error> {
        let (s, row) = self.session(session_id)?;
        let title = text::clean_name(title);
        if text::char_count(&title) > MAX_TITLE {
            return Err(Error::TitleInvalid { max: MAX_TITLE });
        }
        let body = body.map(unix_lines);
        let kind = match row.kind.as_str() {
            "txt" => Kind::Txt,
            "diagram" => Kind::Diagram,
            _ => Kind::Md,
        };
        if kind == Kind::Diagram && body.as_deref().is_some_and(|b| diagram::texts(b).is_none()) {
            return Err(Error::ConvertedInvalid("không phải Sơ đồ"));
        }
        let drawn = draft_strokes(&s)?;
        let blank = body.as_deref().unwrap_or_default().trim().is_empty() && drawn.as_ref().is_none_or(Vec::is_empty);
        // Sơ đồ chưa có hình nào thì không có file để lưu, dù đã đặt tên.
        if s.is_new && (title.is_empty() || kind == Kind::Diagram) && blank {
            self.close_session(&s, true)?;
            return Ok(Finished { document: None, old_revision: None, lost_bookmarks: 0 });
        }
        let base = self.base(&row)?;
        let title = title_or_first_line(&title, body.as_deref().unwrap_or(&base.text), kind);
        let made = match &body {
            Some(b) if *b != base.text => Some(self.write_revision(&s, &row, &base, &title, b, kind)?),
            _ => None,
        };
        let days = settings::read(self.db.conn(), TRASH_DAYS)?;
        let offset = char_offset
            .filter(|_| !s.is_new)
            .map(|n| to_file_offset(&base, body.as_deref().unwrap_or(&base.text), n));

        let mut created = None;
        if let Some((file, _, tmp)) = &made
            && files::promote_to_original(&self.path, tmp, &file.hash)?
        {
            created = Some(file.hash.clone());
        }
        let tx = self.db.transaction()?;
        let done = (|| {
            sql::delete_session(&tx, &s.id)?;
            let (mut old_revision, mut lost) = (None, 0);
            if let Some((file, content, _)) = &made {
                books_sql::insert_blob(&tx, &file.hash, file.size)?;
                if s.is_new {
                    sql::delete_revision(&tx, s.base_revision_id)?;
                } else {
                    let expires_at = revisions::retire(&tx, &row, Reason::Edited, days)?;
                    old_revision = Some(OldRevision { id: s.base_revision_id, expires_at });
                }
                import::insert_revision(&tx, s.document_id, file, if s.is_new { "written" } else { "edited" }, content)?;
            }
            let redrawn = drawn.is_some();
            if let Some(list) = drawn {
                strokes::replace_on_text(&tx, s.document_id, list)?;
            }
            if made.is_some() {
                lost = bookmarks::refit(&tx, s.document_id)?;
            } else if redrawn {
                strokes::refit(&tx, s.document_id)?;
            }
            if made.is_some() || title != row.title {
                sql::set_title(&tx, s.document_id, &title, &text::fold(&title))?;
            }
            if s.is_new {
                // Chính người dùng viết ra nên coi như đã đọc (US-20).
                reader_sql::set_done(&tx, s.document_id)?;
            }
            if let Some(n) = offset {
                let place = reader_sql::Position { char_offset: Some(n), ..Default::default() };
                reader_sql::save_position(&tx, s.document_id, Some(place), false)?;
            }
            let unused = books_sql::delete_blob_if_unused(&tx, &row.blob_hash)?;
            Ok::<_, Error>((old_revision, unused, lost))
        })();
        let (old_revision, unused, lost_bookmarks) = match done.and_then(|d| Ok(tx.commit().map(|()| d)?)) {
            Ok(d) => d,
            Err(e) => {
                if let Some(hash) = created
                    && !import_sql::blob_exists(self.db.conn(), &hash).unwrap_or(true)
                {
                    let _ = files::remove_original(&self.path, &hash);
                }
                return Err(e);
            }
        };
        self.clean_session_files(&s.id, unused.then_some(row.blob_hash.as_str()));
        let status = self.read_status(s.document_id)?;
        Ok(Finished {
            document: Some(EditedDocument { id: s.document_id, title, kind: row.kind, status }),
            old_revision,
            lost_bookmarks,
        })
    }

    /// Bỏ thay đổi: bỏ bản nháp, Tài liệu như lúc chưa sửa. Bài viết chưa bấm Xong lần nào thì mất hẳn.
    pub fn discard_edit(&mut self, session_id: &str) -> Result<(), Error> {
        let s = sql::session(self.db.conn(), session_id)?.ok_or(Error::EditSessionInvalid)?;
        self.close_session(&s, s.is_new)
    }

    /// Lần tắt app trước mở ra mà chưa sửa gì: đóng luôn, không nhắc "đang viết dở". Rồi dọn `drafts/` thừa.
    pub(super) fn clean_drafts(&mut self) -> Result<(), Error> {
        for s in sql::untouched_sessions(self.db.conn())? {
            self.close_session(&s, s.is_new)?;
        }
        let known: HashSet<String> = sql::all_session_ids(self.db.conn())?.into_iter().collect();
        for id in files::draft_ids(&self.path) {
            let dir = files::draft_dir(&self.path, &id);
            if !known.contains(&id) && !office_edit::is_kept(&dir) {
                files::remove_dir(&dir)?;
            }
        }
        Ok(())
    }

    /// Đóng lần sửa mà không tạo bản mới. `delete` là xóa luôn Tài liệu, không qua Thùng rác.
    fn close_session(&mut self, s: &SessionRow, delete: bool) -> Result<(), Error> {
        let base = import_sql::revision_file(self.db.conn(), s.base_revision_id)?;
        let tx = self.db.transaction()?;
        sql::delete_session(&tx, &s.id)?;
        let mut unused = None;
        if delete {
            sql::delete_document(&tx, s.document_id)?;
            if let Some(base) = base
                && books_sql::delete_blob_if_unused(&tx, &base.blob_hash)?
            {
                unused = Some(base.blob_hash);
            }
        }
        tx.commit()?;
        self.clean_session_files(&s.id, unused.as_deref());
        Ok(())
    }

    /// Xóa ảnh nháp và File gốc không còn ai dùng. Lỗi thì lần mở sau dọn.
    fn clean_session_files(&self, session_id: &str, unused_hash: Option<&str>) {
        if let Err(e) = files::remove_dir(&files::draft_dir(&self.path, session_id)) {
            eprintln!("Chưa dọn được bản nháp: {e}");
        }
        if let Some(hash) = unused_hash
            && let Err(e) = files::remove_original(&self.path, hash)
        {
            eprintln!("Chưa xóa được File gốc thừa: {e}");
        }
    }

    /// Lần sửa đang mở và Tài liệu của nó.
    fn session(&self, id: &str) -> Result<(SessionRow, OpenRow), Error> {
        let s = sql::session(self.db.conn(), id)?.ok_or(Error::EditSessionInvalid)?;
        let row = live_document(self.db.conn(), s.document_id)?;
        Ok((s, row))
    }

    fn base(&self, row: &OpenRow) -> Result<Base, Error> {
        let path = files::original_path(&self.path, &row.blob_hash);
        let damaged = || Error::OriginalDamaged(row.revision_id);
        if files::len(&path).ok() != Some(row.size_bytes) {
            return Err(damaged());
        }
        Base::open(&path, row.is_zip).map_err(|_| damaged())
    }

    /// Ghi file của bản mới vào `tmp/` và đọc chữ, ảnh thiếu của nó.
    fn write_revision(
        &self,
        s: &SessionRow,
        row: &OpenRow,
        base: &Base,
        title: &str,
        body: &str,
        kind: Kind,
    ) -> Result<(NewFile, import::Content, PathBuf), Error> {
        let bytes = if base.crlf { body.replace('\n', "\r\n") } else { body.to_owned() }.into_bytes();
        let dir = files::draft_dir(&self.path, &s.id);
        let new = if kind == Kind::Md { files::file_names(&dir) } else { Vec::new() };

        // Ảnh cũ bị bỏ khỏi bài thì bỏ khỏi .zip. File khác trong .zip giữ nguyên, vì có thể người dùng còn cần.
        let used = view::used_images(body, base.attached(&new));
        let used_before = view::used_images(&base.text, base.attached(&[]));
        let dropped: HashSet<&String> = used_before.difference(&used).collect();
        let kept: Vec<&String> = base.names.values().filter(|n| !dropped.contains(n)).collect();
        let new: Vec<&String> = new.iter().filter(|n| used.contains(&base.image_path(n))).collect();
        let is_zip = !new.is_empty() || !kept.is_empty();

        let images: u64 = new.iter().filter_map(|n| files::len(&dir.join(n)).ok()).sum();
        let old = if kept.is_empty() { 0 } else { row.size_bytes };
        self.check_disk(bytes.len() as u64 + images + old)?;

        let stem = if s.is_new { text::file_stem(title) } else { file_stem(&row.file_name).to_owned() };
        let tmp = files::new_tmp_path(&self.path)?;
        let written = if is_zip {
            let main = base.main.clone().unwrap_or_else(|| format!("{stem}.md"));
            let new = new.iter().map(|n| (base.image_path(n), dir.join(n))).collect::<Vec<_>>();
            write_zip(&tmp, &main, &bytes, base.archive.as_deref(), &dropped, &new)
        } else {
            files::write_new(&tmp, &bytes).map_err(Error::from)
        };
        let made = written.and_then(|()| {
            let content = view::of_file(&tmp, kind, is_zip)?.map(Into::into).unwrap_or_default();
            let ext = if is_zip { "zip" } else { extension(kind) };
            let name = if s.is_new || is_zip != row.is_zip { format!("{stem}.{ext}") } else { row.file_name.clone() };
            Ok((NewFile { hash: files::sha256_file(&tmp)?, size: files::len(&tmp)?, name, kind, is_zip, layout: false, from_web: row.from_web }, content))
        });
        match made {
            Ok((file, content)) => Ok((file, content, tmp)),
            Err(e) => {
                let _ = files::remove(&tmp);
                Err(e)
            }
        }
    }

    /// Ghi thêm `size` byte xong thì ổ đĩa vẫn phải còn chỗ (US-13). Không đọc được chỗ trống thì cứ ghi.
    pub(super) fn check_disk(&self, size: u64) -> Result<(), Error> {
        let min_gb = settings::read(self.db.conn(), MIN_FREE_GB)?;
        match self.disk.free_bytes(&self.path) {
            Ok(free) if free < size.saturating_add(min_gb * 1024 * MIB) => Err(Error::DiskLow { free_bytes: free, min_gb }),
            _ => Ok(()),
        }
    }
}

/// Ghi .zip: file .md, các file cũ trừ `dropped` (chép nguyên, không nén lại), rồi ảnh mới.
fn write_zip(
    out: &Path,
    main: &str,
    text: &[u8],
    old: Option<&Path>,
    dropped: &HashSet<&String>,
    new: &[(String, PathBuf)],
) -> Result<(), Error> {
    let io = |e: &dyn std::fmt::Display| Error::Io { path: out.to_owned(), reason: e.to_string() };
    let file = std::fs::File::create_new(out).map_err(|e| io(&e))?;
    let mut zip = ZipWriter::new(std::io::BufWriter::new(file));
    zip.start_file(main, SimpleFileOptions::default()).map_err(|e| io(&e))?;
    zip.write_all(text).map_err(|e| io(&e))?;
    if let Some(old) = old {
        Bundle::open(old, None)?.copy_files(&mut zip, |name| !dropped.iter().any(|d| *d == name))?;
    }
    // Ảnh đã nén sẵn, nén lần nữa chỉ tốn thời gian.
    let stored = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, path) in new {
        zip.start_file(name, stored).map_err(|e| io(&e))?;
        let mut image = std::fs::File::open(path).map_err(|e| Error::Io { path: path.clone(), reason: e.to_string() })?;
        std::io::copy(&mut image, &mut zip).map_err(|e| io(&e))?;
    }
    let file = zip.finish().map_err(|e| io(&e))?.into_inner().map_err(|e| io(&e))?;
    file.sync_all().map_err(|e| io(&e))
}

/// Đuôi file của loại viết trong app.
fn extension(kind: Kind) -> &'static str {
    if kind == Kind::Diagram { "svg" } else { kind.as_str() }
}

fn file_stem(name: &str) -> &str {
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

/// Mọi kiểu xuống dòng thành `\n`, bỏ BOM ở đầu.
fn unix_lines(s: &str) -> String {
    s.strip_prefix('\u{feff}').unwrap_or(s).replace("\r\n", "\n").replace('\r', "\n")
}

/// Vị trí trong file (đếm cả `\r`) sang vị trí trong chữ của khung soạn.
fn from_file_offset(base: &Base, offset: i64) -> u64 {
    let offset = u64::try_from(offset).unwrap_or(0);
    if !base.crlf {
        return offset;
    }
    let (mut at, mut n) = (0u64, 0u64);
    for c in base.text.chars() {
        at += if c == '\n' { 2 } else { 1 };
        if at > offset {
            break;
        }
        n += 1;
    }
    n
}

/// Ngược lại, với chữ mới `body`.
fn to_file_offset(base: &Base, body: &str, offset: u64) -> i64 {
    let before = body.chars().take(usize::try_from(offset).unwrap_or(usize::MAX));
    let extra = if base.crlf { before.filter(|c| *c == '\n').count() as u64 } else { 0 };
    i64::try_from(offset.min(text::char_count(body) as u64) + extra).unwrap_or(0)
}

/// Tên Bài viết: tên người dùng gõ, không có thì dòng chữ đầu tiên của bài, không có nữa thì "Chưa đặt tên" (US-37).
fn title_or_first_line(title: &str, body: &str, kind: Kind) -> String {
    let title = text::clean_name(title);
    if !title.is_empty() {
        return title;
    }
    let line = match diagram::texts(body) {
        Some(names) => names.into_iter().next(),
        None if kind == Kind::Txt => body.lines().find(|l| !l.trim().is_empty()).map(str::to_owned),
        None => view::first_line(body),
    };
    let line: String = text::clean_name(&line.unwrap_or_default()).chars().take(MAX_TITLE).collect();
    let line = line.trim_end().to_owned();
    if line.is_empty() { UNTITLED.to_owned() } else { line }
}

#[cfg(test)]
mod tests;
