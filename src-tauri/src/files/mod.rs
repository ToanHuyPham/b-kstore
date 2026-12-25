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
