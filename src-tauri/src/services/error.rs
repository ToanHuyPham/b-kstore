use std::path::PathBuf;

use crate::platform::OfficeApp;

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
    /// Mục, hoặc Sách chứa nó, đang ở trong Thùng rác.
    #[error("Mục đang ở trong Thùng rác")]
    ItemInTrash,
    // Thêm file (US-09 tới US-13).
    #[error("mỗi lần thêm tối đa {max} file, đang chọn {count}")]
    TooManyFiles { max: usize, count: usize },
    #[error("thư mục có hơn {max} file")]
    FolderTooBig { max: usize },
    /// Đuôi file không nằm trong các loại đọc được. `ext` không có dấu chấm, rỗng khi file không có đuôi.
    #[error("chưa đọc được loại file .{ext}")]
    FileTypeUnsupported { ext: String },
    #[error("không thêm được thư mục")]
    FolderNotAccepted,
    /// File SVG không dùng mã UTF-8.
    #[error("file SVG không dùng mã UTF-8")]
    TextNotUtf8,
    /// Nội dung không khớp đuôi. `expected` là tên loại theo đuôi, ví dụ "PDF".
    #[error("file này không phải {expected}")]
    FileTypeMismatch { expected: &'static str },
    /// Âm thanh, video dùng kiểu nén mà WebView2 không phát được.
    #[error("WebView2 không phát được file này")]
    MediaUnsupported,
    /// Loại này chỉ đọc được qua Office mà máy không có app đó.
    #[error("cần {app:?} để thêm file .{ext}")]
    OfficeRequired { app: OfficeApp, ext: &'static str },
    #[error("{0:?} không chuyển được file")]
    OfficeFailed(OfficeApp),
    /// Tài liệu không có chế độ xem này.
    #[error("Tài liệu không có chế độ xem này")]
    ViewModeInvalid,
    #[error("file nặng {size_mb} MB, tối đa {max_mb} MB")]
    FileTooLarge { size_mb: u64, max_mb: u64 },
    #[error("file không có nội dung")]
    FileEmpty,
    #[error("file có password")]
    FilePassword,
    /// EPUB có khóa bản quyền.
    #[error("EPUB có khóa bản quyền")]
    FileDrm,
    #[error("file hỏng")]
    FileCorrupt,
    /// .zip không có đúng một file .md hay .html.
    #[error(".zip phải có đúng một file .md hoặc .html")]
    ZipContentInvalid,
    /// .zip quá nhiều file, hoặc giải nén ra quá lớn.
    #[error(".zip quá {max_files} file hoặc quá {max_mb} MB")]
    ZipTooLarge { max_files: usize, max_mb: u64 },
    /// Không đọc được file của người dùng: đang bị khóa, chưa tải về từ OneDrive...
    #[error("không đọc được file: {reason}")]
    FileUnreadable { reason: String },
    /// Thêm file này xong thì ổ đĩa còn dưới `min_gb` GB. `free_bytes` là chỗ trống lúc kiểm.
    #[error("ổ đĩa sắp đầy, còn {free_bytes} byte")]
    DiskLow { free_bytes: u64, min_gb: u64 },
    /// Ổ đĩa đích không đủ chỗ để lưu File gốc hay Xuất sách.
    #[error("cần {need_bytes} byte, còn {free_bytes} byte")]
    NoRoom { need_bytes: u64, free_bytes: u64 },
    // Backup (US-33 tới US-35).
    #[error("chưa chọn thư mục backup")]
    BackupFolderNotSet,
    #[error("không thấy thư mục backup {0}")]
    BackupFolderMissing(PathBuf),
    /// Thư mục backup nằm trong Thư viện.
    #[error("thư mục backup {0} nằm trong Thư viện")]
    BackupFolderInvalid(PathBuf),
    #[error("đang có một lần backup hay khôi phục chạy")]
    BackupRunning,
    #[error("không có bản backup nào trong {0}")]
    BackupNotFound(PathBuf),
    /// `library.db` của bản backup hỏng.
    #[error("bản backup {0} bị hỏng")]
    BackupDamaged(PathBuf),
    /// File trùng mà chưa chọn Vẫn thêm.
    #[error("file đã có trong Thư viện")]
    DuplicateFile,
    /// Thay file bằng đúng file đang dùng.
    #[error("file giống hệt bản đang dùng")]
    SameFile,
    /// `item_id` lạ, đã hủy, hoặc của lần mở app trước.
    #[error("không có file đang thêm {0}")]
    ImportItemInvalid(String),
    // Đọc (US-14 tới US-23).
    #[error("không thấy Tài liệu {0}")]
    DocumentNotFound(i64),
    /// Tài liệu, hoặc Mục hay Sách chứa nó, đang ở trong Thùng rác.
    #[error("Tài liệu đang ở trong Thùng rác")]
    DocumentInTrash,
    /// Đang có lần sửa mở nên chưa Thay file, xóa hay dùng lại Bản cũ được. `None` là sửa trong app.
    #[error("Tài liệu đang được sửa")]
    DocumentEditing(Option<OfficeApp>),
    /// Muốn sửa bằng app Office mà máy không có.
    #[error("máy không có {0:?}")]
    OfficeMissing(OfficeApp),
    /// Không mở được app Office để sửa.
    #[error("không mở được {0:?}")]
    OfficeNotOpened(OfficeApp),
    /// Không có dòng này trong Thùng rác, hoặc loại của nó chưa khôi phục được.
    #[error("không thấy dòng {0} trong Thùng rác")]
    TrashItemNotFound(i64),
    /// Không có bản file này, hoặc nó không phải loại cần tìm (bảng tính, Bản cũ).
    #[error("không thấy bản {0}")]
    RevisionNotFound(i64),
    /// File gốc của bản này không còn trên đĩa, hoặc nội dung sai mã băm.
    #[error("File gốc của bản {0} mất hoặc hỏng")]
    OriginalDamaged(i64),
    // Viết và sửa (US-37 tới US-39).
    /// Chỉ Bài viết, .md và .txt sửa được trong app; ảnh chỉ chèn được vào bài Markdown.
    #[error("loại này không sửa được trong app")]
    NotEditable,
    /// Lần sửa đã Xong, đã bỏ, hoặc của Thư viện khác.
    #[error("lần sửa này đã đóng")]
    EditSessionInvalid,
    #[error("ghi chú dài quá {max} ký tự")]
    NoteTooLong { max: usize },
    #[error("không thấy Bookmark {0}")]
    BookmarkNotFound(i64),
    #[error("đoạn tô dài quá {max} ký tự")]
    QuoteTooLong { max: usize },
    #[error("không thấy Đoạn tô {0}")]
    HighlightNotFound(i64),
    #[error("hệ điều hành không có bộ đọc chữ trong ảnh")]
    OcrMissing,
    #[error("không đọc được chữ trong ảnh: {0}")]
    OcrFailed(String),
    #[error("không thấy Nét bút {0}")]
    StrokeNotFound(i64),
    #[error("ảnh và bảng tính không có Bookmark")]
    NotBookmarkable,
    #[error("từ khóa ngắn quá")]
    SearchTooShort { min: usize },
    #[error("Chỗ đang đọc không hợp lệ")]
    PositionInvalid,
    /// Link không phải http, https hay mailto.
    #[error("link không được phép mở")]
    LinkBlocked,
    /// Cỡ chữ không nằm trong 5 mức.
    #[error("cỡ chữ không hợp lệ")]
    FontSizeInvalid,
    #[error("cỡ PDF ngoài khoảng 50% tới 300%")]
    PdfZoomInvalid,
    #[error("tốc độ phát không hợp lệ")]
    PlayRateInvalid,
    /// Kết quả đổi sang Bản đọc gửi lên không hợp lệ, ví dụ PDF không có số Trang.
    #[error("kết quả đọc file không hợp lệ: {0}")]
    ConvertedInvalid(&'static str),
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
