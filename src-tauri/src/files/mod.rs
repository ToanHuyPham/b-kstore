//! Đọc, ghi, băm file; dọn tmp/; đường dẫn trong thư mục Thư viện.

use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

#[derive(Debug, thiserror::Error)]
pub enum FileError {
    #[error("không đọc ghi được {path}: {source}")]
    Io { path: PathBuf, source: std::io::Error },
    #[error("{path} không đúng dạng JSON: {source}")]
    Json { path: PathBuf, source: serde_json::Error },
}

impl FileError {
    /// File không có trên đĩa.
    pub fn is_not_found(&self) -> bool {
        matches!(self, FileError::Io { source, .. } if source.kind() == ErrorKind::NotFound)
    }
}

/// Đọc một file JSON. Không có file thì trả về `None`.
pub fn read_json<T: DeserializeOwned>(path: &Path) -> Result<Option<T>, FileError> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(source) => return Err(FileError::Io { path: path.to_owned(), source }),
    };
    serde_json::from_slice(&bytes)
        .map(Some)
        .map_err(|source| FileError::Json { path: path.to_owned(), source })
}

/// Ghi một file JSON, tạo thư mục chứa nó nếu chưa có. Ghi ra file tạm rồi mới đổi tên,
/// nên tắt máy giữa chừng thì còn nguyên bản cũ.
pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), FileError> {
    let io = |source| FileError::Io { path: path.to_owned(), source };
    let json = serde_json::to_vec_pretty(value).map_err(|source| FileError::Json { path: path.to_owned(), source })?;
    let dir = path.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(dir).map_err(io)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(io)?;
    tmp.write_all(&json).map_err(io)?;
    tmp.as_file().sync_all().map_err(io)?;
    tmp.persist(path).map_err(|e| io(e.error))?;
    Ok(())
}

pub fn create_dir(path: &Path) -> Result<(), FileError> {
    std::fs::create_dir_all(path).map_err(|source| FileError::Io { path: path.to_owned(), source })
}

/// Tạo thư mục mới `name` trong `parent`. Tên đã có thì thêm số: "Học Docker (2)".
pub fn create_unique_dir(parent: &Path, name: &str) -> Result<PathBuf, FileError> {
    create_dir(parent)?;
    let mut path = parent.join(name);
    for n in 2.. {
        match std::fs::create_dir(&path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => path = parent.join(format!("{name} ({n})")),
            other => return other.map_err(io(&path)).map(|()| path.clone()),
        }
    }
    unreachable!("vòng lặp chỉ dừng khi tạo được thư mục hoặc gặp lỗi")
}

pub fn remove(path: &Path) -> Result<(), FileError> {
    std::fs::remove_file(path).map_err(|source| FileError::Io { path: path.to_owned(), source })
}

pub fn is_dir(path: &Path) -> bool {
    path.is_dir()
}

pub fn is_file(path: &Path) -> bool {
    path.is_file()
}

/// Chính `path`, hoặc cha, ông... gần nhất đang có trên đĩa.
pub fn nearest_existing(path: &Path) -> Option<&Path> {
    path.ancestors().find(|p| p.exists())
}

/// Thư mục có ít nhất một file hay thư mục con. Chưa có trên đĩa hoặc không đọc được thì trả `false`.
pub fn has_entries(path: &Path) -> bool {
    std::fs::read_dir(path).is_ok_and(|mut entries| entries.next().is_some())
}

/// Ghi được vào thư mục `path`, hoặc tạo được nó nếu chưa có. Thử ghi thật rồi xóa ngay,
/// vì quyền trên Windows không suy ra được từ thuộc tính của thư mục.
pub fn is_writable_dir(path: &Path) -> bool {
    if path.is_dir() {
        return tempfile::tempfile_in(path).is_ok();
    }
    // Chưa có thì thử tạo thư mục con: gốc ổ C: cho tạo thư mục nhưng không cho tạo file.
    nearest_existing(path).is_some_and(|parent| tempfile::tempdir_in(parent).is_ok())
}

/// `path` là `root` hoặc nằm trong `root`, tính cả khi đi vòng qua `..` hay junction. `path` có thể chưa có trên đĩa.
pub fn is_inside(path: &Path, root: &Path) -> bool {
    let (Some(Ok(path)), Ok(root)) = (nearest_existing(path).map(Path::canonicalize), root.canonicalize()) else {
        return false;
    };
    path.starts_with(root)
}

/// Độ dài file, tính bằng byte.
pub fn len(path: &Path) -> Result<u64, FileError> {
    std::fs::metadata(path)
        .map(|m| m.len())
        .map_err(|source| FileError::Io { path: path.to_owned(), source })
}

/// Một đoạn của file: `len` byte từ vị trí `start`. Đọc thiếu nếu file ngắn hơn `start + len`.
pub fn read_range(path: &Path, start: u64, len: u64) -> Result<Vec<u8>, FileError> {
    use std::io::{Read, Seek, SeekFrom};
    let io = |source| FileError::Io { path: path.to_owned(), source };
    let mut file = std::fs::File::open(path).map_err(io)?;
    file.seek(SeekFrom::Start(start)).map_err(io)?;
    let mut buf = Vec::with_capacity(usize::try_from(len).unwrap_or(0));
    file.take(len).read_to_end(&mut buf).map_err(io)?;
    Ok(buf)
}

/// Đọc cả file nếu nó không lớn hơn `max` byte. Lớn hơn thì trả về `None` mà không đọc.
pub fn read_at_most(path: &Path, max: u64) -> Result<Option<Vec<u8>>, FileError> {
    if len(path)? > max {
        return Ok(None);
    }
    std::fs::read(path).map(Some).map_err(|source| FileError::Io { path: path.to_owned(), source })
}

/// SHA-256 của `bytes`, dạng 64 chữ số hex viết thường. Cũng là tên File gốc trong `originals/`.
pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Chỗ của File gốc có mã băm `hash`: `originals/ab/ab3f…`.
pub fn original_path(library_dir: &Path, hash: &str) -> PathBuf {
    library_dir.join("originals").join(&hash[..2]).join(hash)
}

/// File gốc `hash` có trên đĩa và đúng nội dung. Đọc hết file, nên chỉ hỏi khi thật cần.
pub fn is_original_intact(library_dir: &Path, hash: &str) -> bool {
    sha256_file(&original_path(library_dir, hash)).is_ok_and(|found| found == hash)
}

/// Ghi `bytes` thành File gốc có mã băm `hash`. Ghi vào `tmp/`, đẩy xuống đĩa, chuyển sang `originals/`
/// rồi đặt chỉ đọc, nên tắt máy giữa chừng thì chỉ dư file trong `tmp/`. Đã có File gốc này, còn tốt, thì thôi.
pub fn store_original(library_dir: &Path, hash: &str, bytes: &[u8]) -> Result<(), FileError> {
    let target = original_path(library_dir, hash);
    if is_original_intact(library_dir, hash) {
        return Ok(());
    }
    remove_original(library_dir, hash)?;
    let tmp_dir = library_dir.join("tmp");
    create_dir(&tmp_dir)?;
    create_dir(target.parent().expect("File gốc luôn nằm trong originals/"))?;
    let mut tmp = tempfile::NamedTempFile::new_in(&tmp_dir).map_err(io(&tmp_dir))?;
    tmp.write_all(bytes).map_err(io(tmp.path()))?;
    tmp.as_file().sync_all().map_err(io(tmp.path()))?;
    let file = tmp.persist(&target).map_err(|e| io(&target)(e.error))?;
    let mut perms = file.metadata().map_err(io(&target))?.permissions();
    perms.set_readonly(true);
    file.set_permissions(perms).map_err(io(&target))
}

fn io(path: &Path) -> impl FnOnce(std::io::Error) -> FileError + '_ {
    move |source| FileError::Io { path: path.to_owned(), source }
}

/// Thư mục file đang thêm dở, dọn mỗi lần mở Thư viện.
pub fn tmp_dir(library_dir: &Path) -> PathBuf {
    library_dir.join("tmp")
}

/// Thư mục Bản đọc của bản `revision_id`: `views/12`. Chỉ có với loại không tạo được Bản đọc ngay lúc xin.
pub fn view_dir(library_dir: &Path, revision_id: i64) -> PathBuf {
    library_dir.join("views").join(revision_id.to_string())
}

/// Thư mục mới trong `tmp/` để tạo Bản đọc.
pub fn new_view_dir(library_dir: &Path) -> Result<PathBuf, FileError> {
    let tmp = tmp_dir(library_dir);
    create_dir(&tmp)?;
    let dir = tempfile::Builder::new().prefix("view-").tempdir_in(&tmp).map_err(io(&tmp))?;
    Ok(dir.keep())
}

/// Đưa thư mục trong `tmp/` thành thư mục Bản đọc của `revision_id`, thay thư mục cũ nếu có.
pub fn promote_view(library_dir: &Path, tmp: &Path, revision_id: i64) -> Result<(), FileError> {
    let target = view_dir(library_dir, revision_id);
    remove_dir(&target)?;
    create_dir(target.parent().expect("Bản đọc luôn nằm trong views/"))?;
    std::fs::rename(tmp, &target).map_err(io(&target))
}

/// Thư mục ảnh nháp của lần sửa `session_id`: `drafts/5b7e…`.
pub fn draft_dir(library_dir: &Path, session_id: &str) -> PathBuf {
    library_dir.join("drafts").join(session_id)
}

/// Tên mọi thư mục trong `drafts/`.
pub fn draft_ids(library_dir: &Path) -> Vec<String> {
    let Ok(dirs) = std::fs::read_dir(library_dir.join("drafts")) else {
        return Vec::new();
    };
    dirs.flatten().filter_map(|d| d.file_name().into_string().ok()).collect()
}

/// Tên các file nằm ngay trong `dir`. Không có thư mục này thì trống.
pub fn file_names(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries.flatten().filter(|e| e.path().is_file()).filter_map(|e| e.file_name().into_string().ok()).collect()
}

/// Đường dẫn chưa có file nào trong `tmp/`.
pub fn new_tmp_path(library_dir: &Path) -> Result<PathBuf, FileError> {
    let tmp = tmp_dir(library_dir);
    create_dir(&tmp)?;
    Ok(tmp.join(uuid::Uuid::new_v4().to_string()))
}

/// SHA-256 của một file, đọc từng đoạn.
pub fn sha256_file(path: &Path) -> Result<String, FileError> {
    let mut file = std::fs::File::open(path).map_err(io(path))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0; 256 * 1024];
    loop {
        match std::io::Read::read(&mut file, &mut buf).map_err(io(path))? {
            0 => break,
            n => hasher.update(&buf[..n]),
        }
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Chuyển file sang chỗ khác trên cùng ổ đĩa.
pub fn rename(from: &Path, to: &Path) -> Result<(), FileError> {
    std::fs::rename(from, to).map_err(io(to))
}

/// Xóa cả thư mục. Không có thì thôi.
pub fn remove_dir(dir: &Path) -> Result<(), FileError> {
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(io(dir)(e)),
        _ => Ok(()),
    }
}

/// Các thư mục nằm ngay trong `dir`. Không có hay không đọc được `dir` thì trống.
pub fn sub_dirs(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()).collect()
}

/// Mọi file trong `dir`, kể cả trong thư mục con, đường dẫn tính từ `dir`. Không đi theo link hay junction.
pub fn walk(dir: &Path) -> Vec<PathBuf> {
    fn into(dir: &Path, root: &Path, all: &mut Vec<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            match e.file_type() {
                Ok(t) if t.is_dir() => into(&e.path(), root, all),
                Ok(t) if t.is_file() => all.extend(e.path().strip_prefix(root).map(Path::to_owned)),
                _ => {}
            }
        }
    }
    let mut all = Vec::new();
    into(dir, dir, &mut all);
    all.sort();
    all
}

/// Giờ sửa file, tính bằng mili giây từ năm 1970.
pub fn modified_ms(path: &Path) -> Option<u64> {
    let time = std::fs::metadata(path).ok()?.modified().ok()?;
    u64::try_from(time.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis()).ok()
}

/// Hai đường dẫn nằm trên cùng một ổ, ví dụ cùng `C:`. Không biết thì trả `false`.
pub fn same_drive(a: &Path, b: &Path) -> bool {
    let drive = |p: &Path| nearest_existing(p)?.canonicalize().ok()?.components().next().map(|c| c.as_os_str().to_owned());
    drive(a).is_some_and(|d| drive(b) == Some(d))
}

pub fn set_read_only(path: &Path) -> Result<(), FileError> {
    let mut perms = std::fs::metadata(path).map_err(io(path))?.permissions();
    perms.set_readonly(true);
    std::fs::set_permissions(path, perms).map_err(io(path))
}

/// Tổng dung lượng các file trong thư mục, kể cả thư mục con. Không có hay không đọc được thì tính là 0.
pub fn dir_size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|e| match e.metadata() {
            Ok(m) if m.is_dir() => dir_size(&e.path()),
            Ok(m) => m.len(),
            Err(_) => 0,
        })
        .sum()
}

/// `revision_id` của mọi thư mục trong `views/`. Tên lạ thì bỏ qua.
pub fn view_ids(library_dir: &Path) -> Vec<i64> {
    let Ok(dirs) = std::fs::read_dir(library_dir.join("views")) else {
        return Vec::new();
    };
    dirs.flatten().filter_map(|d| d.file_name().to_str()?.parse().ok()).collect()
}

/// Ghi `bytes` ra file mới và đẩy xuống đĩa.
pub fn write_new(path: &Path, bytes: &[u8]) -> Result<(), FileError> {
    let mut file = std::fs::File::create_new(path).map_err(io(path))?;
    file.write_all(bytes).and_then(|()| file.sync_all()).map_err(io(path))
}

/// Lỗi khi chép một file của người dùng vào `tmp/`.
#[derive(Debug, thiserror::Error)]
pub enum CopyError {
    /// Không đọc được file nguồn: đang bị app khác khóa, chưa tải về từ OneDrive, ổ bị rút ra.
    #[error("không đọc được {path}: {source}")]
    Read { path: PathBuf, source: std::io::Error },
    /// Không ghi được vào `tmp/` của Thư viện.
    #[error(transparent)]
    Write(FileError),
}

/// File đã chép vào `tmp/`, đã đẩy xuống đĩa.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Copied {
    pub path: PathBuf,
    pub sha256: String,
    pub len: u64,
}

/// Chép `src` vào một file mới trong `dir`, vừa chép vừa tính SHA-256, rồi đẩy xuống đĩa.
/// `src` chỉ được đọc. Lỗi giữa chừng thì không để lại file dở.
pub fn copy_hashing(src: &Path, dir: &Path) -> Result<Copied, CopyError> {
    use std::io::Read;
    let read = |source| CopyError::Read { path: src.to_owned(), source };
    let mut input = std::fs::File::open(src).map_err(read)?;
    create_dir(dir).map_err(CopyError::Write)?;
    let mut out = tempfile::Builder::new().prefix("import-").tempfile_in(dir).map_err(|e| CopyError::Write(io(dir)(e)))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    let mut len = 0u64;
    loop {
        let n = match input.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(read(e)),
        };
        hasher.update(&buf[..n]);
        out.write_all(&buf[..n]).map_err(|e| CopyError::Write(io(out.path())(e)))?;
        len += n as u64;
    }
    out.as_file().sync_all().map_err(|e| CopyError::Write(io(out.path())(e)))?;
    let (_, path) = out.keep().map_err(|e| CopyError::Write(io(dir)(e.error)))?;
    let sha256 = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    Ok(Copied { path, sha256, len })
}

/// Đưa file đã chép vào `tmp/` thành File gốc `hash`: chuyển sang `originals/` rồi đặt chỉ đọc.
/// Đã có File gốc này thì chỉ bỏ file trong `tmp/`; bản đang có bị hỏng thì file trong `tmp/` thay nó.
/// Trả về `true` khi vừa đưa file vào.
pub fn promote_to_original(library_dir: &Path, tmp: &Path, hash: &str) -> Result<bool, FileError> {
    let target = original_path(library_dir, hash);
    if is_original_intact(library_dir, hash) {
        remove(tmp)?;
        return Ok(false);
    }
    remove_original(library_dir, hash)?;
    create_dir(target.parent().expect("File gốc luôn nằm trong originals/"))?;
    std::fs::rename(tmp, &target).map_err(io(&target))?;
    let mut perms = std::fs::metadata(&target).map_err(io(&target))?.permissions();
    perms.set_readonly(true);
    std::fs::set_permissions(&target, perms).map_err(io(&target))?;
    Ok(true)
}

/// Xóa mọi thứ bên trong `dir`, giữ lại chính `dir`. Không có `dir` thì thôi.
/// Thứ không xóa được thì bỏ qua và báo lại.
pub fn clear_dir(dir: &Path) -> Vec<FileError> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut errors = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let removed = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
        if let Err(source) = removed {
            errors.push(FileError::Io { path, source });
        }
    }
    errors
}

/// Mã băm của mọi File gốc đang nằm trong `originals/`. File có tên lạ thì bỏ qua.
pub fn original_hashes(library_dir: &Path) -> Vec<String> {
    let root = library_dir.join("originals");
    let Ok(dirs) = std::fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut hashes = Vec::new();
    for dir in dirs.flatten() {
        let Ok(entries) = std::fs::read_dir(dir.path()) else { continue };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            let is_hash = name.len() == 64 && name.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
            if is_hash && dir.file_name() == name[..2] {
                hashes.push(name);
            }
        }
    }
    hashes
}

/// Xóa một File gốc, kể cả khi đang đặt chỉ đọc. Không có thì thôi.
pub fn remove_original(library_dir: &Path, hash: &str) -> Result<(), FileError> {
    let path = original_path(library_dir, hash);
    let io = |source| FileError::Io { path: path.clone(), source };
    let mut perms = match std::fs::metadata(&path) {
        Ok(m) => m.permissions(),
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(io(e)),
    };
    #[expect(clippy::permissions_set_readonly_false, reason = "chỉ để xóa được file")]
    perms.set_readonly(false);
    std::fs::set_permissions(&path, perms).map_err(io)?;
    std::fs::remove_file(&path).map_err(io)
}
