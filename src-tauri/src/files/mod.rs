//! Đọc, ghi, băm file; dọn tmp/; đường dẫn trong thư mục Thư viện.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;

#[derive(Debug, thiserror::Error)]
pub enum FileError {
    #[error("không đọc được {path}: {source}")]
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

pub fn is_dir(path: &Path) -> bool {
    path.is_dir()
}

pub fn is_file(path: &Path) -> bool {
    path.is_file()
}

/// Độ dài file, tính bằng byte.
pub fn len(path: &Path) -> Result<u64, FileError> {
    std::fs::metadata(path)
        .map(|m| m.len())
        .map_err(|source| FileError::Io { path: path.to_owned(), source })
}

/// Một đoạn của file: `len` byte từ vị trí `start`, cùng độ dài cả file.
/// Đọc thiếu nếu file ngắn hơn `start + len`.
pub fn read_range(path: &Path, start: u64, len: u64) -> Result<(Vec<u8>, u64), FileError> {
    use std::io::{Read, Seek, SeekFrom};
    let io = |source| FileError::Io { path: path.to_owned(), source };
    let mut file = std::fs::File::open(path).map_err(io)?;
    let total = file.metadata().map_err(io)?.len();
    file.seek(SeekFrom::Start(start)).map_err(io)?;
    let mut buf = Vec::with_capacity(len.min(total.saturating_sub(start)) as usize);
    file.take(len).read_to_end(&mut buf).map_err(io)?;
    Ok((buf, total))
}
