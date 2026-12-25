use std::path::PathBuf;

/// Lỗi của services. `commands` đổi mỗi lỗi thành mã và câu báo cho người dùng.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("không thấy thư mục Thư viện {0}")]
    LibraryNotFound(PathBuf),
    #[error("{0} không phải Thư viện")]
    NotALibrary(PathBuf),
    #[error("lỗi đọc ghi {path}: {reason}")]
    Io { path: PathBuf, reason: String },
}

impl From<crate::files::FileError> for Error {
    fn from(e: crate::files::FileError) -> Self {
        use crate::files::FileError;
        let (path, reason) = match e {
            FileError::Io { path, source } => (path, source.to_string()),
            FileError::Json { path, source } => (path, source.to_string()),
        };
        Error::Io { path, reason }
    }
}
