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
    #[error("chưa mở Thư viện nào")]
    NoLibrary,
    #[error("lỗi database: {0}")]
    Database(String),
    /// Tên Sách hay tên Mục trống, toàn dấu cách, hoặc dài quá `max` ký tự.
    #[error("tên phải có từ 1 đến {max} ký tự")]
    TitleInvalid { max: usize },
    #[error("mô tả dài quá {max} ký tự")]
    DescriptionTooLong { max: usize },
    #[error("Nhãn phải có từ 1 đến {max} ký tự")]
    TagNameInvalid { max: usize },
    #[error("mỗi Sách có tối đa {max} Nhãn")]
    TooManyTags { max: usize },
    #[error("đã có Nhãn {0}")]
    TagExists(String),
    #[error("Sách phải còn ít nhất một Mục")]
    LastSection,
    /// Ảnh bìa không phải PNG, JPG, WEBP, trống, hoặc lớn hơn `max_mb` MB.
    #[error("ảnh bìa không hợp lệ")]
    CoverInvalid { max_mb: u64 },
    #[error("không thấy Sách {0}")]
    BookNotFound(i64),
    #[error("không thấy Mục {0}")]
    SectionNotFound(i64),
    #[error("không thấy Nhãn {0}")]
    TagNotFound(i64),
    /// Danh sách Mục gửi lên không đúng là các Mục đang có của Sách.
    #[error("danh sách Mục không khớp với Sách")]
    SectionsMismatch,
}

impl From<crate::store::SqlError> for Error {
    fn from(e: crate::store::SqlError) -> Self {
        Error::Database(e.to_string())
    }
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
