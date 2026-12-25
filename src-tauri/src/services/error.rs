use std::path::PathBuf;

/// Lỗi của services. `commands` đổi mỗi lỗi thành mã và câu báo cho người dùng.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("không thấy thư mục Thư viện {0}")]
    LibraryNotFound(PathBuf),
    #[error("{0} không phải Thư viện")]
    NotALibrary(PathBuf),
    #[error("Thư viện {0} bị hỏng")]
    LibraryDamaged(PathBuf),
    #[error("Thư viện {0} do bản app mới hơn tạo ra")]
    LibraryNewer(PathBuf),
    #[error("Thư viện {0} đang được mở ở nơi khác")]
    LibraryLocked(PathBuf),
    #[error("không nâng cấp được Thư viện {path}: {reason}")]
    MigrationFailed { path: PathBuf, reason: String },
    #[error("thư mục {0} đang có file")]
    DirNotEmpty(PathBuf),
    #[error("không ghi được vào thư mục {0}")]
    DirNotWritable(PathBuf),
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
