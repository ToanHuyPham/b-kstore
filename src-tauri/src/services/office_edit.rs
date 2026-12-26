//! Sửa bằng Word, Excel, PowerPoint (US-40).
//!
//! App chép File gốc ra `drafts/{session_id}/{tên file}` rồi mở bản chép đó bằng Office, nên Office không bao giờ
//! chạm vào File gốc. `Watcher` nhìn bản làm việc mỗi giây: đổi nội dung là vừa bấm Lưu, hết bị khóa là đã đóng file.
//! Mỗi lần lưu, giao diện gọi `office_take` rồi đi tiếp đúng đường của Thay file (`import_layout`, `import_commit`).
//! Cả lần sửa chỉ có một Bản cũ: lần lấy sau thay luôn bản của lần lấy trước.
//!
//! Tắt app giữa chừng thì dòng `edit_sessions` vẫn còn, lần mở sau nhìn tiếp từ đó.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use super::import::{self, ImportTarget, StagePlan};
use super::reader::live_document;
use super::{Error, Library};
use crate::files;
use crate::platform::{OfficeApp, OfficeFormat};
use crate::store::edit as sql;
use crate::store::reader::OpenRow;
use crate::store::{Conn, reader as reader_sql};

/// Nhìn bản làm việc bao lâu một lần.
pub const WATCH_EVERY: Duration = Duration::from_secs(1);
/// Lúc lưu, Office nhả file khoảng 30 ms để đổi file mới vào. Thấy file rảnh liền bấy nhiêu lần mới là đã đóng.
const CLOSED_AFTER: u32 = 3;
/// Office khởi động chậm, hay đang hỏi điều gì trước khi mở file: chờ tối đa bấy lâu.
const OPENING_TIME: Duration = Duration::from_secs(120);
/// Excel không mở được đường dẫn dài hơn 218 ký tự, nên tên bản làm việc không dài quá mức này.
const MAX_STEM: usize = 80;
/// Đánh dấu thư mục có file người dùng lưu thành tên khác (Save As), để lần mở sau không dọn.
const KEEP: &str = ".giu-lai";

/// Bản làm việc của một lần sửa bằng Office đang mở.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkFile {
    pub session_id: String,
    pub document_id: i64,
    pub app: OfficeApp,
    pub path: PathBuf,
    /// SHA-256 của nội dung đã lấy về lần gần nhất, hoặc của File gốc khi chưa lấy lần nào.
    last_hash: String,
}

/// App Office sửa được bản này. `None` với loại khác, kể cả .csv: Excel lưu .csv là mất định dạng của nó.
pub(super) fn app_of(file_name: &str) -> Option<OfficeApp> {
    let (_, ext) = file_name.rsplit_once('.')?;
    OfficeFormat::from_extension(&ext.to_lowercase()).map(OfficeFormat::app)
}

/// App Office đang sửa Tài liệu này, nếu có.
pub(super) fn editing_app(c: &Conn, row: &OpenRow, document_id: i64) -> Result<Option<OfficeApp>, Error> {
    let editing = sql::office_session_of(c, document_id)?.is_some();
    Ok(app_of(&row.file_name).filter(|_| editing))
}

/// Tên bản làm việc: tên file của Tài liệu, cắt ngắn, bỏ dấu ngoặc vuông vì Excel không nhận.
fn work_name(file_name: &str) -> String {
    let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name, ""));
    let stem: String = stem.replace('[', "(").replace(']', ")").chars().take(MAX_STEM).collect();
    format!("{}.{ext}", stem.trim_end())
}

impl Library {
    /// App Office sửa Tài liệu này. `None` là loại sửa trong app, hoặc không sửa được.
    pub fn office_app(&self, document_id: i64) -> Result<Option<OfficeApp>, Error> {
        Ok(app_of(&live_document(self.db.conn(), document_id)?.file_name))
    }

    /// Bắt đầu sửa, hoặc lấy lại bản làm việc của lần sửa còn mở. Bên gọi mở `path` bằng Office.
    pub fn begin_office_edit(&mut self, document_id: i64) -> Result<WorkFile, Error> {
        let row = live_document(self.db.conn(), document_id)?;
        let app = app_of(&row.file_name).ok_or(Error::NotEditable)?;
        let open = sql::office_session_of(self.db.conn(), document_id)?;
        let session_id = open.as_ref().map_or_else(|| uuid::Uuid::new_v4().to_string(), |s| s.id.clone());
        let path = files::draft_dir(&self.path, &session_id).join(work_name(&row.file_name));
        if let Some(s) = open
            && files::is_file(&path)
        {
            return Ok(WorkFile { session_id, document_id, app, path, last_hash: s.last_hash });
        }
        self.copy_for_office(&row, &path)?;
        let tx = self.db.transaction()?;
        sql::put_office_session(&tx, &session_id, document_id, row.revision_id, &row.title, &row.blob_hash)?;
        tx.commit()?;
        Ok(WorkFile { session_id, document_id, app, path, last_hash: row.blob_hash })
    }

    /// Chép File gốc ra `path`, ghi được, kèm dấu "tải từ mạng" nếu lúc thêm vào có.
    fn copy_for_office(&self, row: &OpenRow, path: &Path) -> Result<(), Error> {
        self.check_disk(row.size_bytes)?;
        let damaged = || Error::OriginalDamaged(row.revision_id);
        let original = files::original_path(&self.path, &row.blob_hash);
        let copied = files::copy_hashing(&original, &files::tmp_dir(&self.path)).map_err(|_| damaged())?;
        let made = (|| {
            if copied.sha256 != row.blob_hash {
                return Err(damaged());
            }
            if row.from_web
                && let Err(e) = self.web.mark(&copied.path)
            {
                eprintln!("Không đặt được dấu tải từ mạng: {e}");
            }
            files::create_dir(path.parent().expect("nằm trong drafts/"))?;
            files::rename(&copied.path, path)?;
            Ok(())
        })();
        if made.is_err() {
            let _ = files::remove(&copied.path);
        }
        made
    }

    /// Bản làm việc của mọi lần sửa bằng Office đang mở.
    pub fn office_work_files(&self) -> Result<Vec<WorkFile>, Error> {
        let mut all = Vec::new();
        for s in sql::office_sessions(self.db.conn())? {
            if let Some(app) = app_of(&s.file_name) {
                let path = files::draft_dir(&self.path, &s.id).join(work_name(&s.file_name));
                all.push(WorkFile { session_id: s.id, document_id: s.document_id, app, path, last_hash: s.last_hash });
            }
        }
        Ok(all)
    }

    /// Bản làm việc của Tài liệu, và những gì `import::stage` cần để lấy bản vừa lưu về.
    pub fn office_take_plan(&self, document_id: i64) -> Result<(WorkFile, StagePlan), Error> {
        let work = self.office_work_files()?.into_iter().find(|w| w.document_id == document_id);
        let work = work.ok_or(Error::EditSessionInvalid)?;
        Ok((work, self.import_plan(ImportTarget::OfficeEdit(document_id), 1)?))
    }

    /// Hết lần sửa: file đã đóng trong Office, hoặc người dùng bỏ. Trả về thư mục còn giữ lại, khi trong đó có file
    /// người dùng lưu thành tên khác. `None` cũng là khi lần sửa đã đóng từ trước.
    pub fn end_office_edit(&mut self, session_id: &str) -> Result<Option<PathBuf>, Error> {
        let work = self.office_work_files()?.into_iter().find(|w| w.session_id == session_id);
        let Some(work) = work else { return Ok(None) };
        let tx = self.db.transaction()?;
        sql::delete_session(&tx, session_id)?;
        tx.commit()?;
        let dir = files::draft_dir(&self.path, session_id);
        let name = work.path.file_name().unwrap_or_default().to_string_lossy();
        let theirs = files::file_names(&dir).iter().any(|n| *n != name && !is_office_temp(n));
        // Xóa không được, ví dụ Office vừa nhả file: lần mở sau dọn.
        if !theirs {
            let _ = files::remove_dir(&dir);
            return Ok(None);
        }
        let _ = files::write_new(&dir.join(KEEP), b"");
        let _ = files::remove(&work.path);
        Ok(Some(dir))
    }
}

/// File Office tự tạo cạnh file đang mở: file ghi tên người mở, bản tạm lúc lưu.
fn is_office_temp(name: &str) -> bool {
    let lower = name.to_lowercase();
    name.starts_with('~') || lower.ends_with(".tmp") || lower.ends_with(".asd") || lower.ends_with(".wbk")
}

/// Thư mục trong `drafts/` không của lần sửa nào nhưng còn file người dùng lưu thành tên khác.
pub(super) fn is_kept(dir: &Path) -> bool {
    let names = files::file_names(dir);
    names.iter().any(|n| n == KEEP) && names.iter().any(|n| n != KEEP && !is_office_temp(n))
}

/// Chuyện vừa xảy ra với một bản làm việc.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    /// Có bản vừa lưu chưa lấy về. Báo lại mỗi lần nhìn, tới khi có người lấy.
    Saved,
    /// Đã đóng trong Office, và bản lưu cuối đã lấy về.
    Closed,
}

/// Nhìn các bản làm việc. Không giữ khóa Thư viện, chỉ xem ngày giờ và cỡ file; file đổi mới đọc để băm.
#[derive(Default)]
pub struct Watcher {
    seen: HashMap<String, Seen>,
}

#[derive(Default)]
struct Seen {
    stamp: Option<(SystemTime, u64)>,
    /// Mã băm của nội dung có `stamp`.
    hash: Option<String>,
    /// Nội dung đã thử lấy. Lấy không được thì bản này vẫn khác `last_hash`, và không thử lại nữa.
    tried: Option<String>,
    /// Thấy file rảnh liền mấy lần.
    free: u32,
    /// Lúc app nhờ Office mở file mà chưa thấy Office khóa file. `None` là đã thấy, hoặc không phải do lần chạy này mở.
    opening: Option<Instant>,
}

impl Watcher {
    /// Vừa nhờ Office mở file.
    pub fn opening(&mut self, session_id: &str, now: Instant) {
        let seen = self.seen.entry(session_id.to_owned()).or_default();
        seen.opening = Some(now);
        seen.free = 0;
    }

    /// Đã thử lấy bản vừa lưu, dù được hay không.
    pub fn tried(&mut self, session_id: &str) {
        if let Some(seen) = self.seen.get_mut(session_id) {
            seen.tried = seen.hash.clone();
        }
    }

    /// Nhìn một lượt. `is_open` là file có đang mở trong Office không.
    pub fn look(&mut self, all: &[WorkFile], is_open: impl Fn(&Path) -> bool, now: Instant) -> Vec<(WorkFile, Change)> {
        self.seen.retain(|id, _| all.iter().any(|w| w.session_id == *id));
        all.iter()
            .filter_map(|w| {
                let seen = self.seen.entry(w.session_id.clone()).or_default();
                seen.look(w, is_open(&w.path), now).map(|change| (w.clone(), change))
            })
            .collect()
    }
}

impl Seen {
    fn look(&mut self, w: &WorkFile, open: bool, now: Instant) -> Option<Change> {
        if open {
            (self.free, self.opening) = (0, None);
        } else {
            self.free += 1;
        }
        let closed = self.free >= CLOSED_AFTER && self.opening.is_none_or(|at| now.duration_since(at) > OPENING_TIME);
        let Some(stamp) = std::fs::metadata(&w.path).ok().and_then(|m| Some((m.modified().ok()?, m.len()))) else {
            // Office đang đổi file mới vào, hoặc file đã bị xóa tay.
            return closed.then_some(Change::Closed);
        };
        if self.stamp != Some(stamp) {
            // Chờ tới lần nhìn sau, kẻo đọc lúc còn đang ghi.
            (self.stamp, self.hash) = (Some(stamp), None);
            return None;
        }
        if self.hash.is_none() {
            self.hash = files::sha256_file(&w.path).ok();
        }
        let hash = self.hash.as_ref()?;
        if *hash != w.last_hash && self.tried.as_ref() != Some(hash) {
            return Some(Change::Saved);
        }
        // Lấy không được thì giữ lần sửa mở, để còn nút Mở lại.
        (closed && *hash == w.last_hash).then_some(Change::Closed)
    }
}

/// Lỗi này có thể hết ở lần nhìn sau, ví dụ Office đang giữ file lúc ghi.
pub fn is_passing(state: &import::ItemState) -> bool {
    matches!(state, import::ItemState::Rejected(Error::FileUnreadable { .. }))
}

/// Tài liệu trong Mục đang được sửa bằng Office, nếu có. Đang sửa thì chưa xóa được (US-40).
pub(super) fn editing_in_section(c: &Conn, section_id: i64) -> Result<Option<OfficeApp>, Error> {
    for s in sql::office_sessions(c)? {
        if sql::place(c, s.document_id)?.is_some_and(|(id, _)| id == section_id)
            && reader_sql::open_row(c, s.document_id, None)?.is_some_and(|r| !r.in_trash)
        {
            return Ok(app_of(&s.file_name));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests;
