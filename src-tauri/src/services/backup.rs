//! Backup (US-33, US-34).
//!
//! Trong thư mục backup, mỗi Thư viện có một chỗ riêng `BookStore-backup/{library_id}/`:
//! - `files/ab/ab3f…`: mọi file của mọi bản, tên là SHA-256 của chính nó, nên file không đổi thì chỉ chép một lần;
//! - `snapshots/{giờ}/library.db` và `manifest.json`: một bản. Manifest ghi sau cùng, chưa có nó là bản dở.
//!
//! Phần chép chạy trên một "kế hoạch" đọc sẵn từ database, nên không giữ khóa Thư viện.
//! Khôi phục nằm ở `restore`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::export::check_room;
use super::library::store_error;
use super::settings::{self, BACKUP_CHECK_MINUTES, BACKUP_FOLDER, BACKUP_KEEP, BACKUP_WARN_DAYS};
use super::{Error, Library};
use crate::files::{self, CopyError};
use crate::platform::DiskSpace;
use crate::store;
use crate::store::backups::{self as sql, BackupRow, Outcome};

pub(super) const ROOT: &str = "BookStore-backup";
const MANIFEST: &str = "manifest.json";
/// Tăng khi đổi cách sắp file mà bản app cũ không đọc được.
const FORMAT: u32 = 1;
/// App tắt giữa lúc backup.
const INTERRUPTED: &str = "INTERRUPTED";

/// Một file của Thư viện trong một bản backup.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Entry {
    /// Chỗ trong thư mục Thư viện, ngăn bằng `/`.
    pub path: String,
    pub sha256: String,
    pub size: u64,
    /// Giờ sửa file, mili giây. Lần sau cỡ và giờ y nguyên thì khỏi băm lại. File gốc không cần.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified_ms: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct DatabaseFile {
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Manifest {
    pub format: u32,
    pub created_at: String,
    /// Thư viện nằm ở đâu lúc backup.
    pub library_path: PathBuf,
    pub book_count: i64,
    pub document_count: i64,
    pub database: DatabaseFile,
    pub files: Vec<Entry>,
}

/// Tình trạng backup, cho Cài đặt và màn hình chính.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BackupStatus {
    pub folder: Option<PathBuf>,
    /// Thư mục backup cùng ổ đĩa với Thư viện.
    pub same_drive: bool,
    /// Lần gần nhất, kể cả đang chạy.
    pub last: Option<BackupLine>,
    pub last_ok: Option<BackupLine>,
    /// Số ngày chưa backup được, chỉ có khi đã quá hạn và cần cảnh báo (US-34).
    pub warn_days: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BackupLine {
    pub folder: String,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub files_missing: i64,
    pub error_code: Option<String>,
}

impl From<BackupRow> for BackupLine {
    fn from(r: BackupRow) -> Self {
        let BackupRow { folder, status, started_at, finished_at, files_missing, error_code } = r;
        BackupLine { folder, status, started_at, finished_at, files_missing, error_code }
    }
}

/// Một lần backup sắp chạy, đã có dòng `running` trong bảng `backups`.
pub struct BackupPlan {
    pub id: i64,
    started_at: String,
    library: PathBuf,
    folder: PathBuf,
    /// Chỗ của Thư viện này trong thư mục backup.
    root: PathBuf,
    keep: usize,
    disk: Arc<dyn DiskSpace>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct BackedUp {
    pub files_copied: usize,
    pub bytes_copied: u64,
    pub files_missing: usize,
}

impl Library {
    /// Lần trước tắt app giữa lúc backup.
    pub(super) fn close_interrupted_backup(&self) -> Result<(), Error> {
        Ok(sql::fail_running(self.db.conn(), INTERRUPTED)?)
    }

    pub fn backup_status(&self) -> Result<BackupStatus, Error> {
        let c = self.db.conn();
        let folder = settings::read(c, BACKUP_FOLDER)?;
        let days = sql::days_without(c)?;
        let limit = settings::read(c, BACKUP_WARN_DAYS)?;
        Ok(BackupStatus {
            same_drive: folder.as_deref().is_some_and(|f| self.disk.same_drive(f, &self.path)),
            folder,
            last: sql::last(c)?.map(Into::into),
            last_ok: sql::last_ok(c)?.map(Into::into),
            warn_days: (days > f64::from(limit)).then_some(days as i64),
        })
    }

    /// Hôm nay chưa backup được lần nào, và đã chọn thư mục backup.
    pub fn backup_due(&self) -> Result<bool, Error> {
        let c = self.db.conn();
        Ok(settings::read(c, BACKUP_FOLDER)?.is_some() && !sql::done_today(c)?)
    }

    /// Cách bao nhiêu phút thì xem lại đã tới lúc backup chưa.
    pub fn backup_check_minutes(&self) -> Result<u64, Error> {
        settings::read(self.db.conn(), BACKUP_CHECK_MINUTES)
    }

    /// Ghi nhận một lần backup bắt đầu. Không thấy thư mục backup thì ghi lần đó là hỏng rồi báo lỗi.
    pub fn begin_backup(&mut self) -> Result<BackupPlan, Error> {
        let c = self.db.conn();
        let folder: PathBuf = settings::read(c, BACKUP_FOLDER)?.ok_or(Error::BackupFolderNotSet)?;
        // Bên gọi chỉ cho một lần chạy mỗi lúc, nên còn dòng `running` là lần trước hỏng nửa chừng.
        sql::fail_running(c, INTERRUPTED)?;
        let library_id: String = settings::read(c, ("library_id", String::new()))?;
        let library_id: String = library_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
        let keep = settings::read(c, BACKUP_KEEP)?.max(1);
        let (id, started_at) = sql::start(c, &folder.to_string_lossy())?;
        let checked = check_backup_folder(&folder, &self.path);
        if let Err(e) = &checked {
            sql::finish(c, id, &Outcome { error_code: Some(error_code(e)), ..Default::default() })?;
        }
        checked?;
        let root = folder.join(ROOT).join(if library_id.is_empty() { "library" } else { &library_id });
        Ok(BackupPlan { id, started_at, library: self.path.clone(), folder, root, keep, disk: Arc::clone(&self.disk) })
    }

    /// Ghi kết quả của `plan`. Trong lúc đó đã mở Thư viện khác thì thôi.
    pub fn end_backup(&mut self, plan: &BackupPlan, result: &Result<BackedUp, Error>) -> Result<(), Error> {
        if plan.library != self.path {
            return Ok(());
        }
        let outcome = match result {
            Ok(b) => Outcome {
                files_copied: b.files_copied,
                bytes_copied: b.bytes_copied,
                files_missing: b.files_missing,
                error_code: None,
            },
            Err(e) => Outcome { error_code: Some(error_code(e)), ..Default::default() },
        };
        Ok(sql::finish(self.db.conn(), plan.id, &outcome)?)
    }
}

/// Kiểm thư mục backup: phải có thật, ghi được và nằm ngoài Thư viện.
pub(super) fn check_backup_folder(folder: &Path, library: &Path) -> Result<(), Error> {
    if !folder.is_absolute() || !files::is_dir(folder) {
        return Err(Error::BackupFolderMissing(folder.to_owned()));
    }
    if files::is_inside(folder, library) {
        return Err(Error::BackupFolderInvalid(folder.to_owned()));
    }
    if !files::is_writable_dir(folder) {
        return Err(Error::DirNotWritable(folder.to_owned()));
    }
    Ok(())
}

/// Mã ghi vào `backups.error_code`, cũng là mã của bảng lỗi.
fn error_code(e: &Error) -> &'static str {
    match e {
        Error::BackupFolderMissing(_) => "BACKUP_FOLDER_MISSING",
        Error::BackupFolderInvalid(_) => "BACKUP_FOLDER_INVALID",
        Error::DirNotWritable(_) => "DIR_NOT_WRITABLE",
        Error::NoRoom { .. } => "DISK_LOW",
        _ => "IO_ERROR",
    }
}

impl BackupPlan {
    /// Chép một bản. Lỗi thì bỏ bản dở; file đã chép để lại cho lần sau dùng tiếp.
    /// `progress(đã xong, tổng số file cần chép)`.
    pub fn run(&self, mut progress: impl FnMut(usize, usize)) -> Result<BackedUp, Error> {
        let snapshot = self.root.join("snapshots").join(self.started_at.replace(':', "-"));
        let made = self.prepare().and_then(|()| self.write(&snapshot, &mut progress));
        match made {
            Ok(done) => {
                if let Err(e) = self.prune() {
                    eprintln!("Chưa dọn được bản backup cũ: {e}");
                }
                Ok(done)
            }
            Err(e) => {
                let _ = files::remove_dir(&snapshot);
                // Rút USB giữa chừng thì lỗi đọc ghi là do không còn thư mục.
                Err(if files::is_dir(&self.folder) { e } else { Error::BackupFolderMissing(self.folder.clone()) })
            }
        }
    }

    fn tmp(&self) -> PathBuf {
        self.root.join("tmp")
    }

    /// Tạo các thư mục và bỏ phần dở của lần trước.
    fn prepare(&self) -> Result<(), Error> {
        for dir in ["files", "snapshots"] {
            files::create_dir(&self.root.join(dir))?;
        }
        files::clear_dir(&self.tmp());
        for dir in files::sub_dirs(&self.root.join("snapshots")) {
            if !files::is_file(&dir.join(MANIFEST)) {
                files::remove_dir(&dir)?;
            }
        }
        Ok(())
    }

    fn write(&self, snapshot: &Path, progress: &mut dyn FnMut(usize, usize)) -> Result<BackedUp, Error> {
        files::create_dir(snapshot)?;
        check_room(&*self.disk, &self.root, files::len(&store::db_path(&self.library))?)?;
        // Danh sách file lấy từ bản database vừa chép, nên luôn khớp với nó dù app đang thêm file.
        store::copy_database(&self.library, snapshot).map_err(|e| store_error(snapshot, e))?;
        let contents = store::read_only(snapshot).and_then(|c| Ok(sql::contents(&c)?)).map_err(|e| store_error(snapshot, e))?;
        let mut done = BackedUp::default();
        let mut entries = originals(contents.originals);
        entries.extend(self.other_files(&contents.revisions, &mut done.files_missing));

        let wanted: BTreeMap<&str, &Entry> = entries.iter().filter(|e| !self.has(e)).map(|e| (e.sha256.as_str(), e)).collect();
        check_room(&*self.disk, &self.root, wanted.values().map(|e| e.size).sum())?;
        for (i, e) in wanted.values().enumerate() {
            progress(i, wanted.len());
            if self.store(e)? {
                done.files_copied += 1;
                done.bytes_copied += e.size;
            } else {
                done.files_missing += 1;
            }
        }
        progress(wanted.len(), wanted.len());
        // Vừa rút ổ chứa Thư viện thì file nào cũng "mất": bản này không dùng được.
        if !files::is_file(&store::db_path(&self.library)) {
            return Err(Error::LibraryNotFound(self.library.clone()));
        }

        let database = store::db_path(snapshot);
        let manifest = Manifest {
            format: FORMAT,
            created_at: self.started_at.clone(),
            library_path: self.library.clone(),
            book_count: contents.book_count,
            document_count: contents.document_count,
            database: DatabaseFile { sha256: files::sha256_file(&database)?, size: files::len(&database)? },
            files: entries,
        };
        files::write_json(&snapshot.join(MANIFEST), &manifest)?;
        Ok(done)
    }

    /// Bản đọc và bản nháp. Tên file của chúng không phải mã băm nên phải băm, trừ file y nguyên từ bản trước.
    fn other_files(&self, revisions: &HashSet<i64>, missing: &mut usize) -> Vec<Entry> {
        let last = self.manifests().into_iter().next().and_then(|(_, m)| m);
        let before: HashMap<String, Entry> =
            last.map(|m| m.files.into_iter().map(|e| (e.path.clone(), e)).collect()).unwrap_or_default();
        let mut entries = Vec::new();
        for top in ["views", "drafts"] {
            let dir = self.library.join(top);
            for path in files::walk(&dir) {
                let parts: Vec<_> = path.components().map(|c| c.as_os_str().to_string_lossy()).collect();
                let known = top == "drafts" || parts[0].parse().is_ok_and(|id| revisions.contains(&id));
                // `~$…` là file khóa của Office, `.~lock.…` của LibreOffice.
                if !known || parts.last().is_some_and(|n| n.starts_with("~$") || n.starts_with(".~lock.")) {
                    continue;
                }
                match entry(&dir.join(&path), format!("{top}/{}", parts.join("/")), &before) {
                    Some(e) => entries.push(e),
                    // Bản nháp có thể vừa được dọn sau khi bấm Xong.
                    None if top == "drafts" => {}
                    None => *missing += 1,
                }
            }
        }
        entries
    }

    fn has(&self, e: &Entry) -> bool {
        files::len(&pool_path(&self.root, &e.sha256)).ok() == Some(e.size)
    }

    /// Chép file vào chỗ chung. `false` là file trong Thư viện mất, hỏng, hoặc vừa đổi.
    fn store(&self, e: &Entry) -> Result<bool, Error> {
        let copied = match files::copy_hashing(&self.library.join(&e.path), &self.tmp()) {
            Ok(c) => c,
            Err(CopyError::Read { .. }) => return Ok(false),
            Err(CopyError::Write(e)) => return Err(e.into()),
        };
        if copied.sha256 != e.sha256 {
            files::remove(&copied.path)?;
            return Ok(false);
        }
        let target = pool_path(&self.root, &e.sha256);
        files::create_dir(target.parent().expect("nằm trong files/"))?;
        files::rename(&copied.path, &target)?;
        Ok(true)
    }

    /// Các bản đã xong, mới nhất đứng đầu. `None` là manifest không đọc được.
    fn manifests(&self) -> Vec<(PathBuf, Option<Manifest>)> {
        let mut dirs = files::sub_dirs(&self.root.join("snapshots"));
        dirs.retain(|d| files::is_file(&d.join(MANIFEST)));
        dirs.sort_by(|a, b| b.cmp(a));
        dirs.into_iter().map(|d| (d.clone(), files::read_json(&d.join(MANIFEST)).ok().flatten())).collect()
    }

    /// Bỏ các bản cũ hơn `keep` bản gần nhất, rồi bỏ file không bản nào còn dùng.
    fn prune(&self) -> Result<(), Error> {
        let mut all = self.manifests();
        for (dir, _) in all.split_off(all.len().min(self.keep)) {
            // Bỏ manifest trước: tắt máy giữa chừng thì nó là bản dở, lần sau dọn nốt.
            files::remove(&dir.join(MANIFEST))?;
            files::remove_dir(&dir)?;
        }
        let mut used = HashSet::new();
        for (_, manifest) in all {
            // Không biết một bản cần file nào thì không xóa file nào.
            let Some(manifest) = manifest else { return Ok(()) };
            used.extend(manifest.files.into_iter().map(|e| e.sha256));
        }
        let pool = self.root.join("files");
        for path in files::walk(&pool) {
            if !used.contains(path.file_name().unwrap_or_default().to_string_lossy().as_ref()) {
                files::remove(&pool.join(&path))?;
            }
        }
        Ok(())
    }
}

fn originals(all: Vec<(String, u64)>) -> Vec<Entry> {
    let entry = |(sha256, size): (String, u64)| {
        Entry { path: format!("originals/{}/{sha256}", &sha256[..2]), sha256, size, modified_ms: None }
    };
    all.into_iter().map(entry).collect()
}

/// Băm file `full`, hoặc lấy lại từ bản trước khi cỡ và giờ sửa y nguyên. `None` khi không đọc được.
fn entry(full: &Path, path: String, before: &HashMap<String, Entry>) -> Option<Entry> {
    let size = files::len(full).ok()?;
    let modified_ms = files::modified_ms(full);
    if let Some(same) = before.get(&path).filter(|e| e.size == size && modified_ms.is_some() && e.modified_ms == modified_ms) {
        return Some(same.clone());
    }
    Some(Entry { path, sha256: files::sha256_file(full).ok()?, size, modified_ms })
}

/// Chỗ của file có mã băm `hash` trong thư mục backup.
pub(super) fn pool_path(root: &Path, hash: &str) -> PathBuf {
    root.join("files").join(&hash[..2]).join(hash)
}

/// Manifest đúng dạng và chỉ trỏ tới chỗ của Thư viện. USB có thể đã qua máy khác nên không tin sẵn đường dẫn trong đó.
pub(super) fn read_manifest(snapshot: &Path) -> Option<Manifest> {
    let m: Manifest = files::read_json(&snapshot.join(MANIFEST)).ok()??;
    (m.format == FORMAT && m.files.iter().all(Entry::is_safe)).then_some(m)
}

impl Entry {
    fn is_safe(&self) -> bool {
        let mut parts = Path::new(&self.path).components();
        let top = parts.next().is_some_and(|c| matches!(c.as_os_str().to_str(), Some("originals" | "views" | "drafts")));
        let is_hash = self.sha256.len() == 64 && self.sha256.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
        top && is_hash && !self.path.contains(':') && parts.all(|c| matches!(c, Component::Normal(_)))
    }
}

#[cfg(test)]
mod tests;
