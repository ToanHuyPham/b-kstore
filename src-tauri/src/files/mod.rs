//! Đọc, ghi, băm file; dọn tmp/; đường dẫn trong thư mục Thư viện.

use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;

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
