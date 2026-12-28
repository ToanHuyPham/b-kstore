//! Khôi phục từ backup (US-35): dựng Thư viện mới ở một thư mục trống. Cách sắp file trong thư mục backup xem ở `backup`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::Error;
use super::backup::{Entry, Manifest, ROOT, pool_path, read_manifest};
use super::export::check_room;
use super::library::{check_new_library_dir, store_error};
use super::settings::{self, BACKUP_FOLDER};
use crate::files::{self, CopyError};
use crate::platform::DiskSpace;
use crate::store::backups::{self as sql, LostRow};
use crate::store::pictures::documents_with;
use crate::store::{self, Db};

/// Một bản backup để chọn khi khôi phục.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    /// Thư mục của bản này, gửi lại khi khôi phục.
    pub path: PathBuf,
    pub created_at: String,
    /// Thư viện nằm ở đâu lúc backup.
    pub library_path: PathBuf,
    pub book_count: i64,
    pub document_count: i64,
    pub size_bytes: u64,
}

/// Các bản trong một thư mục backup, mới nhất đứng đầu. Chọn nhầm thư mục con của nó cũng nhận ra.
pub fn snapshots(folder: &Path) -> Result<Vec<Snapshot>, Error> {
    if !files::is_dir(folder) {
        return Err(Error::BackupFolderMissing(folder.to_owned()));
    }
    let mut roots = files::sub_dirs(&folder.join(ROOT));
    roots.extend(files::sub_dirs(folder));
    roots.push(folder.to_owned());
    let mut found: Vec<Snapshot> = roots
        .iter()
        .flat_map(|root| files::sub_dirs(&root.join("snapshots")))
        .filter_map(|path| {
            let m = read_manifest(&path)?;
            let size_bytes = size(&m);
            let Manifest { created_at, library_path, book_count, document_count, .. } = m;
            Some(Snapshot { path, created_at, library_path, book_count, document_count, size_bytes })
        })
        .collect();
    if found.is_empty() {
        return Err(Error::BackupNotFound(folder.to_owned()));
    }
    found.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(found)
}

fn size(m: &Manifest) -> u64 {
    m.files.iter().fold(m.database.size, |n, e| n.saturating_add(e.size))
}

/// Kết quả khôi phục. Trống cả ba là lấy lại được đủ.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct RestoreReport {
    /// Tài liệu mất File gốc hay Bản đọc, vì file trong backup mất hoặc hỏng.
    pub damaged: Vec<String>,
    /// Sách mất ảnh bìa.
    pub covers: Vec<String>,
    /// Thư mục backup của Thư viện này không có trên máy, cần chọn lại.
    pub missing_backup_folder: Option<PathBuf>,
}

/// Dựng Thư viện từ bản `snapshot` vào thư mục trống `target`, băm lại từng file. Lỗi thì dọn sạch `target`.
/// `library.db` chép sau cùng, nên tắt máy giữa chừng thì `target` chưa phải Thư viện.
pub fn restore(
    snapshot: &Path,
    target: &Path,
    disk: &dyn DiskSpace,
    mut progress: impl FnMut(usize, usize),
) -> Result<RestoreReport, Error> {
    let not_found = || Error::BackupNotFound(snapshot.to_owned());
    let damaged = || Error::BackupDamaged(snapshot.to_owned());
    let root = snapshot.parent().and_then(Path::parent).ok_or_else(not_found)?;
    let manifest = read_manifest(snapshot).ok_or_else(not_found)?;
    check_new_library_dir(target)?;
    if files::is_inside(target, root) {
        return Err(Error::DirNotWritable(target.to_owned()));
    }
    if files::sha256_file(&store::db_path(snapshot)).ok().as_ref() != Some(&manifest.database.sha256) {
        return Err(damaged());
    }
    store::inspect(snapshot).map_err(|e| match store_error(snapshot, e) {
        Error::LibraryDamaged(_) | Error::NotALibrary(_) => damaged(),
        other => other,
    })?;
    check_room(disk, target, size(&manifest))?;

    let existed = files::is_dir(target);
    let made = rebuild(root, snapshot, &manifest, target, &mut progress);
    if made.is_err() {
        // `target` trống lúc bắt đầu, nên mọi thứ trong đó là của lần khôi phục hỏng này.
        for e in files::clear_dir(target) {
            eprintln!("Chưa dọn được chỗ khôi phục dở: {e}");
        }
        if !existed {
            let _ = files::remove_dir(target);
        }
    }
    made
}

fn rebuild(
    root: &Path,
    snapshot: &Path,
    manifest: &Manifest,
    target: &Path,
    progress: &mut dyn FnMut(usize, usize),
) -> Result<RestoreReport, Error> {
    let tmp = files::tmp_dir(target);
    let mut lost = Vec::new();
    for (i, e) in manifest.files.iter().enumerate() {
        progress(i, manifest.files.len());
        if !copy_checked(&pool_path(root, &e.sha256), &e.sha256, &tmp, &target.join(&e.path))? {
            still_there(root)?;
            lost.push(e);
        }
    }
    progress(manifest.files.len(), manifest.files.len());
    if !copy_checked(&store::db_path(snapshot), &manifest.database.sha256, &tmp, &store::db_path(target))? {
        still_there(root)?;
        return Err(Error::BackupDamaged(snapshot.to_owned()));
    }

    let report = {
        let db = Db::open(target).map_err(|e| store_error(target, e))?;
        sql::settle_restored(db.conn())?;
        report(&db, &lost)?
    };
    // Làm sau cùng, vì file chỉ đọc thì khó dọn khi có lỗi.
    for e in manifest.files.iter().filter(|e| e.path.starts_with("originals/")) {
        if let Err(e) = files::set_read_only(&target.join(&e.path))
            && !e.is_not_found()
        {
            eprintln!("Chưa đặt được chỉ đọc cho File gốc: {e}");
        }
    }
    Ok(report)
}

/// Không đọc được file có thể vì vừa rút USB, chứ không phải file đó hỏng.
fn still_there(root: &Path) -> Result<(), Error> {
    if files::is_dir(root) { Ok(()) } else { Err(Error::BackupFolderMissing(root.to_owned())) }
}

/// Chép `from` thành `to`, vừa chép vừa băm. `false` là `from` mất hoặc sai mã băm; khi đó không có `to`.
fn copy_checked(from: &Path, sha256: &str, tmp: &Path, to: &Path) -> Result<bool, Error> {
    let copied = match files::copy_hashing(from, tmp) {
        Ok(c) => c,
        Err(CopyError::Read { .. }) => return Ok(false),
        Err(CopyError::Write(e)) => return Err(e.into()),
    };
    if copied.sha256 != sha256 {
        files::remove(&copied.path)?;
        return Ok(false);
    }
    files::create_dir(to.parent().expect("nằm trong Thư viện"))?;
    files::rename(&copied.path, to)?;
    Ok(true)
}

fn report(db: &Db, lost: &[&Entry]) -> Result<RestoreReport, Error> {
    let c = db.conn();
    let mut documents: BTreeMap<i64, LostRow> = BTreeMap::new();
    let mut covers = Vec::new();
    let mut pictures = Vec::new();
    for e in lost {
        let parts: Vec<&str> = e.path.split('/').collect();
        let rows = match parts[..] {
            ["originals", ..] => {
                covers.extend(sql::books_with_cover(c, &e.sha256)?);
                pictures.extend(documents_with(c, &e.sha256)?);
                sql::lost_by_hash(c, &e.sha256)?
            }
            ["views", id, ..] => id.parse().map(|id| sql::lost_by_revision(c, id)).unwrap_or(Ok(Vec::new()))?,
            ["drafts", id, ..] => sql::lost_by_session(c, id)?,
            _ => Vec::new(),
        };
        for row in rows {
            // Mất cả bản đang dùng lẫn Bản cũ thì chỉ kể bản đang dùng.
            let kept = documents.entry(row.document_id).or_insert_with(|| row.clone());
            kept.old_version &= row.old_version;
        }
    }
    let name = |r: LostRow| match (r.in_trash, r.old_version) {
        (true, _) => format!("{} (trong Thùng rác)", r.title),
        (false, true) => format!("{} (chỉ Bản cũ)", r.title),
        (false, false) => r.title,
    };
    let folder: Option<PathBuf> = settings::read(c, BACKUP_FOLDER)?;
    Ok(RestoreReport {
        damaged: documents.into_values().map(name).chain(pictures.into_iter().map(|t| format!("{t} (Ảnh dán)"))).collect(),
        covers,
        missing_backup_folder: folder.filter(|f| !files::is_dir(f)),
    })
}
