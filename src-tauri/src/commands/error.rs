use std::path::PathBuf;

use serde::Serialize;
use serde_json::{Value, json};

use crate::platform::{OCR_MISSING, SYSTEM, app_name};
use crate::services;

/// Lỗi trả cho giao diện, dạng `{code, message, details}` của spec.
/// `message` hiện thẳng cho người dùng; `details` chứa dữ liệu thêm, hoặc `null`.
#[derive(Debug, Clone, Serialize)]
pub struct ApiError {
    pub code: ErrorCode,
    pub message: String,
    pub details: Option<Value>,
}

/// Mã lỗi trong bảng Lỗi của spec. Thêm mã mới thì ghi vào spec cùng lúc.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    LibraryNotFound,
    NotALibrary,
    LibraryDamaged,
    LibraryNewer,
    LibraryLocked,
    MigrationFailed,
    DirNotEmpty,
    DirNotWritable,
    IoError,
    ValidationError,
    NotFound,
    OriginalDamaged,
    TagExists,
    TooManyTags,
    LastSection,
    CoverInvalid,
    ItemInTrash,
    TooManyFiles,
    FileTypeUnsupported,
    FileTypeMismatch,
    FileTooLarge,
    FileEmpty,
    FilePassword,
    FileCorrupt,
    FileDrm,
    MediaUnsupported,
    OfficeRequired,
    OfficeFailed,
    OcrUnavailable,
    OcrFailed,
    ZipContentInvalid,
    ZipTooLarge,
    FileUnreadable,
    DiskLow,
    BackupFolderNotSet,
    BackupFolderMissing,
    BackupFolderInvalid,
    BackupRunning,
    BackupNotFound,
    BackupDamaged,
    DuplicateFile,
    SameFile,
    DocumentEditing,
    ImportItemInvalid,
    LinkBlocked,
    NotEditable,
    EditSessionInvalid,
}

impl ApiError {
    /// Hệ điều hành không cho biết thư mục cấu hình (lỗi từ `platform`).
    pub fn config_dir_unavailable(e: &std::io::Error) -> Self {
        ApiError {
            code: ErrorCode::IoError,
            message: "Không tìm thấy thư mục cấu hình của app.".into(),
            details: Some(json!({ "reason": e.to_string() })),
        }
    }
}

impl ApiError {
    /// Header `Range` sai dạng, có nhiều đoạn, hoặc xin đoạn nằm ngoài file dài `total` byte.
    /// `range` rỗng là request không có Range tới một file quá lớn để trả một lần.
    pub fn range_invalid(range: &str, total: u64) -> Self {
        ApiError {
            code: ErrorCode::ValidationError,
            message: "Đoạn file được xin không hợp lệ.".into(),
            details: Some(json!({ "range": range, "length": total })),
        }
    }

    /// Protocol `bookdoc://` chỉ nhận GET.
    pub fn method_not_allowed(method: &str) -> Self {
        ApiError {
            code: ErrorCode::ValidationError,
            message: "Địa chỉ này chỉ dùng để đọc file.".into(),
            details: Some(json!({ "method": method })),
        }
    }

    /// Địa chỉ `bookdoc://` không trỏ tới thứ gì đang có.
    pub fn bookdoc_not_found(path: &str) -> Self {
        ApiError {
            code: ErrorCode::NotFound,
            message: "Không tìm thấy Tài liệu này trong Thư viện.".into(),
            details: Some(json!({ "path": path })),
        }
    }

    /// Có bản `revision_id` trong Thư viện nhưng File gốc của nó không còn trên đĩa.
    pub fn original_missing(revision_id: i64) -> Self {
        ApiError {
            code: ErrorCode::OriginalDamaged,
            message: "File gốc của Tài liệu này không còn trong thư mục Thư viện.".into(),
            details: Some(json!({ "revision_id": revision_id })),
        }
    }
}

/// Lỗi dạng dữ liệu của một ô: `details` cho biết ô nào và giới hạn bao nhiêu.
fn field(code: ErrorCode, message: String, name: &str, max: usize) -> ApiError {
    ApiError { code, message, details: Some(json!({ "field": name, "max": max })) }
}

fn plain(code: ErrorCode, message: &str) -> ApiError {
    ApiError { code, message: message.into(), details: None }
}

/// Số GB (1 GB = 1024³ byte, như File Explorer) có một chữ số lẻ, dấu phẩy kiểu Việt: "1,4".
fn gigabytes(bytes: u64) -> String {
    let tenths = (bytes as f64 / (1u64 << 30) as f64 * 10.0).floor() as u64;
    format!("{},{}", tenths / 10, tenths % 10)
}

/// 12345 thành "12.345".
fn thousands(n: u64) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, d) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push('.');
        }
        out.push(d);
    }
    out
}

fn not_found(message: &str, key: &str, id: i64) -> ApiError {
    ApiError { code: ErrorCode::NotFound, message: message.into(), details: Some(json!({ key: id })) }
}

impl ApiError {
    /// Link được phép mở nhưng Windows không mở được, ví dụ chưa có app mail.
    pub fn link_failed(e: &std::io::Error) -> Self {
        ApiError {
            code: ErrorCode::IoError,
            message: format!("{SYSTEM} không mở được link này."),
            details: Some(json!({ "reason": e.to_string() })),
        }
    }

    /// Không mở được đường phát âm thanh, video trên máy này.
    pub fn media_unavailable(e: std::io::Error) -> Self {
        ApiError {
            code: ErrorCode::IoError,
            message: "Không mở được trình phát. Hãy đóng app rồi mở lại.".into(),
            details: Some(json!({ "reason": e.to_string() })),
        }
    }

    /// Sách `book_id` có ảnh bìa nhưng file ảnh không còn trên đĩa.
    pub fn cover_missing(book_id: i64) -> Self {
        ApiError {
            code: ErrorCode::OriginalDamaged,
            message: "Ảnh bìa của Sách này không còn trong thư mục Thư viện.".into(),
            details: Some(json!({ "book_id": book_id })),
        }
    }
}

impl From<services::Error> for ApiError {
    fn from(e: services::Error) -> Self {
        use ErrorCode as C;
        use services::Error as E;
        let about = |code, message: &str, path: PathBuf| ApiError {
            code,
            message: message.into(),
            details: Some(json!({ "path": path })),
        };
        match e {
            E::LibraryNotFound(p) => {
                about(C::LibraryNotFound, &format!("Không tìm thấy Thư viện ở {}.", p.display()), p)
            }
            E::NotALibrary(p) => about(C::NotALibrary, "Thư mục này không có Thư viện BokStorage.", p),
            E::LibraryDamaged(p) => {
                about(C::LibraryDamaged, "Thư viện bị hỏng, không mở được. Hãy khôi phục từ backup.", p)
            }
            E::LibraryNewer(p) => about(C::LibraryNewer, "Thư viện này cần bản BokStorage mới hơn.", p),
            E::LibraryLocked(p) => {
                about(C::LibraryLocked, "Thư viện đang được mở ở nơi khác. Hãy đóng ở đó trước.", p)
            }
            E::DirNotEmpty(p) => {
                about(C::DirNotEmpty, "Thư mục này đang có file khác. Hãy chọn thư mục trống.", p)
            }
            E::DirNotWritable(p) => {
                about(C::DirNotWritable, "Không ghi được vào thư mục này. Hãy chọn thư mục khác.", p)
            }
            E::MigrationFailed { path, reason } => ApiError {
                code: C::MigrationFailed,
                message: "Không nâng cấp được Thư viện.".into(),
                details: Some(json!({ "path": path, "reason": reason })),
            },
            E::Io { path, reason } => ApiError {
                code: C::IoError,
                message: format!("Không đọc ghi được {}.", path.display()),
                details: Some(json!({ "path": path, "reason": reason })),
            },
            E::NoLibrary => ApiError { code: C::NotFound, message: "Chưa mở Thư viện nào.".into(), details: None },
            E::Database(reason) => ApiError {
                code: C::IoError,
                message: "Không đọc ghi được database của Thư viện.".into(),
                details: Some(json!({ "reason": reason })),
            },
            E::TitleInvalid { max } => {
                field(C::ValidationError, format!("Tên phải có từ 1 đến {max} ký tự."), "title", max)
            }
            E::DescriptionTooLong { max } => {
                field(C::ValidationError, format!("Mô tả có tối đa {max} ký tự."), "description", max)
            }
            E::TagNameInvalid { max } => {
                field(C::ValidationError, format!("Nhãn phải có từ 1 đến {max} ký tự."), "tag", max)
            }
            E::TooManyTags { max } => field(C::TooManyTags, format!("Mỗi Sách có tối đa {max} Nhãn."), "tags", max),
            E::TagExists(name) => ApiError {
                code: C::TagExists,
                message: "Đã có Nhãn này.".into(),
                details: Some(json!({ "name": name })),
            },
            E::LastSection => ApiError {
                code: C::LastSection,
                message: "Sách phải còn ít nhất một Mục.".into(),
                details: None,
            },
            E::CoverInvalid { max_mb } => ApiError {
                code: C::CoverInvalid,
                message: format!("Ảnh bìa phải là PNG, JPG hoặc WEBP, tối đa {max_mb} MB."),
                details: Some(json!({ "max_mb": max_mb })),
            },
            E::BookNotFound(id) => not_found("Không tìm thấy Sách này.", "book_id", id),
            E::SectionNotFound(id) => not_found("Không tìm thấy Mục này.", "section_id", id),
            E::TagNotFound(id) => not_found("Không tìm thấy Nhãn này.", "tag_id", id),
            E::SectionsMismatch => ApiError {
                code: C::ValidationError,
                message: "Danh sách Mục không khớp với Sách. Hãy mở lại Sách rồi thử lại.".into(),
                details: None,
            },
            E::ItemInTrash => plain(C::ItemInTrash, "Mục này đang ở trong Thùng rác."),
            E::TooManyFiles { max, count } => ApiError {
                code: C::TooManyFiles,
                message: format!("Mỗi lần thêm tối đa {max} file. Bạn đang chọn {count} file."),
                details: Some(json!({ "max": max, "count": count })),
            },
            E::FolderTooBig { max } => ApiError {
                code: C::TooManyFiles,
                message: format!("Thư mục này có hơn {max} file. Hãy chọn từng thư mục con bên trong."),
                details: Some(json!({ "max": max })),
            },
            E::FileTypeUnsupported { ext } => ApiError {
                code: C::FileTypeUnsupported,
                message: if ext.is_empty() {
                    "BokStorage chưa đọc được loại file này.".into()
                } else {
                    format!("BokStorage chưa đọc được loại file .{ext}.")
                },
                details: Some(json!({ "ext": ext })),
            },
            E::FolderNotAccepted => {
                plain(C::FileTypeUnsupported, "Mỗi lần thêm được một thư mục. Hãy thêm riêng thư mục này.")
            }
            E::TextNotUtf8 => plain(
                C::FileTypeUnsupported,
                "BokStorage chưa đọc được file SVG không dùng mã UTF-8. Hãy lưu lại bằng UTF-8 rồi thêm lại.",
            ),
            E::FileTypeMismatch { expected } => plain(C::FileTypeMismatch, &format!("File này không phải {expected}.")),
            E::FileTooLarge { size_mb, max_mb } => ApiError {
                code: C::FileTooLarge,
                message: format!("File nặng {size_mb} MB, tối đa {max_mb} MB."),
                details: Some(json!({ "size_mb": size_mb, "max_mb": max_mb })),
            },
            E::FileEmpty => plain(C::FileEmpty, "File không có nội dung."),
            E::FilePassword => plain(C::FilePassword, "File này có password. Hãy bỏ password rồi thêm lại."),
            E::FileDrm => plain(C::FileDrm, "File EPUB này có khóa bản quyền, app không mở được."),
            E::MediaUnsupported => plain(
                C::MediaUnsupported,
                "App không phát được file này. Hãy đổi sang MP4 (H.264) hoặc MP3.",
            ),
            E::OfficeRequired { app, ext } => {
                plain(C::OfficeRequired, &format!("Cần cài {} trên máy này để thêm file .{ext}.", app_name(app)))
            }
            E::OfficeFailed(app) => plain(C::OfficeFailed, &format!("{} không chuyển được file này.", app_name(app))),
            E::ViewModeInvalid => plain(C::ValidationError, "Tài liệu này không có chế độ xem đó."),
            E::FileCorrupt => plain(C::FileCorrupt, "Không mở được file, có thể file đã hỏng."),
            E::ZipContentInvalid => plain(C::ZipContentInvalid, "File .zip phải có đúng một file .md hoặc .html."),
            E::ZipTooLarge { max_files, max_mb } => ApiError {
                code: C::ZipTooLarge,
                message: "File .zip quá lớn.".into(),
                details: Some(json!({ "max_files": max_files, "max_mb": max_mb })),
            },
            E::FileUnreadable { reason } => ApiError {
                code: C::FileUnreadable,
                message: "Không đọc được file. Hãy đóng app đang mở file này rồi thử lại.".into(),
                details: Some(json!({ "reason": reason })),
            },
            E::DiskLow { free_bytes, min_gb } => ApiError {
                code: C::DiskLow,
                message: format!("Ổ đĩa sắp đầy, còn {} GB. Cần chừa lại ít nhất {min_gb} GB.", gigabytes(free_bytes)),
                details: Some(json!({ "free_bytes": free_bytes, "min_gb": min_gb })),
            },
            E::NoRoom { need_bytes, free_bytes } => ApiError {
                code: C::DiskLow,
                message: format!(
                    "Không đủ chỗ. Cần {} MB, còn {} MB.",
                    thousands(need_bytes.div_ceil(1 << 20)),
                    thousands(free_bytes >> 20)
                ),
                details: Some(json!({ "need_bytes": need_bytes, "free_bytes": free_bytes })),
            },
            E::BackupFolderNotSet => plain(C::BackupFolderNotSet, "Bạn chưa chọn thư mục backup."),
            E::BackupFolderMissing(p) => about(
                C::BackupFolderMissing,
                &format!("Không thấy thư mục {}. Hãy cắm ổ đĩa rồi thử lại.", p.display()),
                p,
            ),
            E::BackupFolderInvalid(p) => about(C::BackupFolderInvalid, "Thư mục backup không được nằm trong Thư viện.", p),
            E::BackupRunning => plain(C::BackupRunning, "Đang có một lần backup chạy. Hãy chờ xong rồi thử lại."),
            E::BackupNotFound(p) => about(C::BackupNotFound, "Không thấy bản backup nào trong thư mục này.", p),
            E::BackupDamaged(p) => about(C::BackupDamaged, "Bản backup này bị hỏng. Hãy chọn bản khác.", p),
            E::SameFile => plain(C::SameFile, "File này giống hệt bản đang dùng."),
            E::DuplicateFile => plain(C::DuplicateFile, "File này đã có trong Thư viện. Hãy chọn Bỏ qua hoặc Vẫn thêm."),
            E::ImportItemInvalid(item_id) => ApiError {
                code: C::ImportItemInvalid,
                message: "File này không còn trong danh sách đang thêm. Hãy thêm lại.".into(),
                details: Some(json!({ "item_id": item_id })),
            },
            E::DocumentNotFound(id) => not_found("Không tìm thấy Tài liệu này.", "document_id", id),
            E::RevisionNotFound(id) => not_found("Không tìm thấy bản này. Có thể nó vừa được dùng lại hoặc đã bị xóa hẳn.", "revision_id", id),
            E::TrashItemNotFound(id) => not_found("Không còn mục này trong Thùng rác.", "trash_id", id),
            E::DocumentEditing(None) => {
                plain(C::DocumentEditing, "Tài liệu này đang được sửa. Hãy bấm Xong hoặc Bỏ thay đổi trước.")
            }
            E::DocumentEditing(Some(app)) => {
                let app = app_name(app);
                plain(C::DocumentEditing, &format!("Tài liệu đang được sửa bằng {app}. Hãy đóng file trong {app} trước."))
            }
            E::OfficeMissing(app) => plain(C::OfficeRequired, &format!("Máy này không có {}.", app_name(app))),
            E::OfficeNotOpened(app) => plain(C::OfficeFailed, &format!("Không mở được {}. Hãy thử lại.", app_name(app))),
            E::DocumentInTrash => plain(C::ItemInTrash, "Tài liệu này đang ở trong Thùng rác."),
            E::OriginalDamaged(revision_id) => ApiError {
                code: C::OriginalDamaged,
                message: "File gốc bị hỏng. Hãy khôi phục từ backup.".into(),
                details: Some(json!({ "revision_id": revision_id })),
            },
            E::NotEditable => plain(C::NotEditable, "Loại Tài liệu này không sửa được trong app."),
            E::EditSessionInvalid => plain(C::EditSessionInvalid, "Lần sửa này đã đóng. Hãy bấm Sửa lại."),
            E::NoteTooLong { max } => field(C::ValidationError, format!("Ghi chú có tối đa {max} ký tự."), "note", max),
            E::BookmarkNotFound(id) => not_found("Không còn Bookmark này.", "bookmark_id", id),
            E::QuoteTooLong { max } => field(C::ValidationError, format!("Mỗi lần tô tối đa {max} ký tự."), "quote", max),
            E::OcrMissing => plain(C::OcrUnavailable, OCR_MISSING),
            E::OcrFailed(_) => plain(C::OcrFailed, "Không đọc được chữ ở Trang này. Hãy thử lại."),
            E::StrokeNotFound(id) => not_found("Không còn nét bút này.", "stroke_id", id),
            E::HighlightNotFound(id) => not_found("Không còn Đoạn tô này.", "highlight_id", id),
            E::NotBookmarkable => plain(C::ValidationError, "Ảnh và bảng tính không đánh dấu hay tô được."),
            E::SearchTooShort { min } => field(C::ValidationError, format!("Hãy gõ ít nhất {min} ký tự."), "q", min),
            E::PositionInvalid => plain(C::ValidationError, "Chỗ đang đọc không hợp lệ."),
            E::LinkBlocked => plain(C::LinkBlocked, "Link này không mở được."),
            E::FontSizeInvalid => plain(C::ValidationError, "Cỡ chữ phải là 14, 16, 18, 20 hoặc 24."),
            E::PlayRateInvalid => plain(C::ValidationError, "Tốc độ phát phải là 0,75; 1; 1,25; 1,5 hoặc 2."),
            E::PdfZoomInvalid => plain(C::ValidationError, "Cỡ PDF phải từ 50% đến 300%."),
            E::ConvertedInvalid(reason) => ApiError {
                code: C::ValidationError,
                message: "Không đọc được nội dung file. Hãy thử lại.".into(),
                details: Some(json!({ "reason": reason })),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::OfficeApp;

    fn to_json(e: services::Error) -> Value {
        serde_json::to_value(ApiError::from(e)).unwrap()
    }

    #[test]
    fn khong_thay_thu_vien() {
        let e = services::Error::LibraryNotFound(PathBuf::from(r"E:\BokStorage"));
        assert_eq!(
            to_json(e),
            json!({
                "code": "LIBRARY_NOT_FOUND",
                "message": r"Không tìm thấy Thư viện ở E:\BokStorage.",
                "details": { "path": r"E:\BokStorage" }
            })
        );
    }

    #[test]
    fn khong_phai_thu_vien() {
        let e = services::Error::NotALibrary(PathBuf::from(r"D:\Tai"));
        assert_eq!(
            to_json(e),
            json!({
                "code": "NOT_A_LIBRARY",
                "message": "Thư mục này không có Thư viện BokStorage.",
                "details": { "path": r"D:\Tai" }
            })
        );
    }

    /// Câu báo chép nguyên văn từ US-01, US-02, US-03, US-36 của spec.
    #[test]
    fn cau_bao_khi_tao_va_mo_thu_vien() {
        use services::Error as E;
        let p = || PathBuf::from(r"D:\Tai");
        for (error, code, message) in [
            (E::LibraryDamaged(p()), "LIBRARY_DAMAGED", "Thư viện bị hỏng, không mở được. Hãy khôi phục từ backup."),
            (E::LibraryNewer(p()), "LIBRARY_NEWER", "Thư viện này cần bản BokStorage mới hơn."),
            (E::LibraryLocked(p()), "LIBRARY_LOCKED", "Thư viện đang được mở ở nơi khác. Hãy đóng ở đó trước."),
            (E::DirNotEmpty(p()), "DIR_NOT_EMPTY", "Thư mục này đang có file khác. Hãy chọn thư mục trống."),
            (E::DirNotWritable(p()), "DIR_NOT_WRITABLE", "Không ghi được vào thư mục này. Hãy chọn thư mục khác."),
            (
                E::MigrationFailed { path: p(), reason: "no such table".into() },
                "MIGRATION_FAILED",
                "Không nâng cấp được Thư viện.",
            ),
        ] {
            let json = to_json(error);
            assert_eq!(json["code"], code);
            assert_eq!(json["message"], message);
            assert_eq!(json["details"]["path"], r"D:\Tai");
        }
    }

    /// Câu báo chép nguyên văn từ US-05 tới US-08 và bảng Lỗi của spec.
    #[test]
    fn cau_bao_khi_sua_sach_muc_nhan() {
        use services::Error as E;
        for (error, code, message) in [
            (E::TitleInvalid { max: 200 }, "VALIDATION_ERROR", "Tên phải có từ 1 đến 200 ký tự."),
            (E::DescriptionTooLong { max: 500 }, "VALIDATION_ERROR", "Mô tả có tối đa 500 ký tự."),
            (E::TagNameInvalid { max: 30 }, "VALIDATION_ERROR", "Nhãn phải có từ 1 đến 30 ký tự."),
            (E::TooManyTags { max: 10 }, "TOO_MANY_TAGS", "Mỗi Sách có tối đa 10 Nhãn."),
            (E::TagExists("Học".into()), "TAG_EXISTS", "Đã có Nhãn này."),
            (E::LastSection, "LAST_SECTION", "Sách phải còn ít nhất một Mục."),
            (E::CoverInvalid { max_mb: 10 }, "COVER_INVALID", "Ảnh bìa phải là PNG, JPG hoặc WEBP, tối đa 10 MB."),
            (E::BookNotFound(4), "NOT_FOUND", "Không tìm thấy Sách này."),
        ] {
            let json = to_json(error);
            assert_eq!(json["code"], code);
            assert_eq!(json["message"], message);
        }
        assert_eq!(to_json(E::TitleInvalid { max: 200 })["details"], json!({ "field": "title", "max": 200 }));
        assert_eq!(to_json(E::SectionNotFound(7))["details"], json!({ "section_id": 7 }));
    }

    /// Câu báo chép nguyên văn từ US-09, US-10, US-11, US-13 và ví dụ API của spec.
    #[test]
    fn cau_bao_khi_them_file() {
        use services::Error as E;
        let [word, excel, ppt] = [OfficeApp::Word, OfficeApp::Excel, OfficeApp::PowerPoint].map(app_name);
        for (error, code, message) in [
            (
                E::TooManyFiles { max: 100, count: 140 },
                "TOO_MANY_FILES",
                "Mỗi lần thêm tối đa 100 file. Bạn đang chọn 140 file.",
            ),
            (E::FileTypeMismatch { expected: "PDF" }, "FILE_TYPE_MISMATCH", "File này không phải PDF."),
            (E::FileTypeUnsupported { ext: "exe".into() }, "FILE_TYPE_UNSUPPORTED", "BokStorage chưa đọc được loại file .exe."),
            (E::FileTypeUnsupported { ext: String::new() }, "FILE_TYPE_UNSUPPORTED", "BokStorage chưa đọc được loại file này."),
            (E::FileTooLarge { size_mb: 312, max_mb: 300 }, "FILE_TOO_LARGE", "File nặng 312 MB, tối đa 300 MB."),
            (E::FileEmpty, "FILE_EMPTY", "File không có nội dung."),
            (E::FilePassword, "FILE_PASSWORD", "File này có password. Hãy bỏ password rồi thêm lại."),
            (
                E::MediaUnsupported,
                "MEDIA_UNSUPPORTED",
                "App không phát được file này. Hãy đổi sang MP4 (H.264) hoặc MP3.",
            ),
            (E::FileDrm, "FILE_DRM", "File EPUB này có khóa bản quyền, app không mở được."),
            (
                E::OfficeRequired { app: OfficeApp::PowerPoint, ext: "pptx" },
                "OFFICE_REQUIRED",
                &format!("Cần cài {ppt} trên máy này để thêm file .pptx."),
            ),
            (E::OfficeFailed(OfficeApp::Word), "OFFICE_FAILED", &format!("{word} không chuyển được file này.")),
            (E::FileCorrupt, "FILE_CORRUPT", "Không mở được file, có thể file đã hỏng."),
            (
                E::FileUnreadable { reason: "sharing violation".into() },
                "FILE_UNREADABLE",
                "Không đọc được file. Hãy đóng app đang mở file này rồi thử lại.",
            ),
            (
                E::DiskLow { free_bytes: 1_520_000_000, min_gb: 2 },
                "DISK_LOW",
                "Ổ đĩa sắp đầy, còn 1,4 GB. Cần chừa lại ít nhất 2 GB.",
            ),
            (
                E::NoRoom { need_bytes: 1_234 * (1 << 20) + 1, free_bytes: 41 * (1 << 20) + 9 },
                "DISK_LOW",
                "Không đủ chỗ. Cần 1.235 MB, còn 41 MB.",
            ),
            (E::ItemInTrash, "ITEM_IN_TRASH", "Mục này đang ở trong Thùng rác."),
            (E::BackupFolderNotSet, "BACKUP_FOLDER_NOT_SET", "Bạn chưa chọn thư mục backup."),
            (
                E::BackupFolderMissing(r"E:\Backup".into()),
                "BACKUP_FOLDER_MISSING",
                r"Không thấy thư mục E:\Backup. Hãy cắm ổ đĩa rồi thử lại.",
            ),
            (E::BackupFolderInvalid("x".into()), "BACKUP_FOLDER_INVALID", "Thư mục backup không được nằm trong Thư viện."),
            (E::BackupRunning, "BACKUP_RUNNING", "Đang có một lần backup chạy. Hãy chờ xong rồi thử lại."),
            (E::BackupNotFound("x".into()), "BACKUP_NOT_FOUND", "Không thấy bản backup nào trong thư mục này."),
            (E::BackupDamaged("x".into()), "BACKUP_DAMAGED", "Bản backup này bị hỏng. Hãy chọn bản khác."),
            (E::SameFile, "SAME_FILE", "File này giống hệt bản đang dùng."),
            (E::DocumentEditing(None), "DOCUMENT_EDITING", "Tài liệu này đang được sửa. Hãy bấm Xong hoặc Bỏ thay đổi trước."),
            (
                E::DocumentEditing(Some(OfficeApp::Word)),
                "DOCUMENT_EDITING",
                &format!("Tài liệu đang được sửa bằng {word}. Hãy đóng file trong {word} trước."),
            ),
            (E::OfficeMissing(OfficeApp::Excel), "OFFICE_REQUIRED", &format!("Máy này không có {excel}.")),
            (
                E::FolderTooBig { max: 2000 },
                "TOO_MANY_FILES",
                "Thư mục này có hơn 2000 file. Hãy chọn từng thư mục con bên trong.",
            ),
            (E::FolderNotAccepted, "FILE_TYPE_UNSUPPORTED", "Mỗi lần thêm được một thư mục. Hãy thêm riêng thư mục này."),
            (E::OfficeNotOpened(OfficeApp::Word), "OFFICE_FAILED", &format!("Không mở được {word}. Hãy thử lại.")),
            (E::DuplicateFile, "DUPLICATE_FILE", "File này đã có trong Thư viện. Hãy chọn Bỏ qua hoặc Vẫn thêm."),
            (E::ImportItemInvalid("x".into()), "IMPORT_ITEM_INVALID", "File này không còn trong danh sách đang thêm. Hãy thêm lại."),
        ] {
            let json = to_json(error);
            assert_eq!(json["code"], code);
            assert_eq!(json["message"], message);
        }
        assert_eq!(to_json(E::TooManyFiles { max: 100, count: 140 })["details"], json!({ "max": 100, "count": 140 }));
    }

    /// Câu báo của màn hình Đọc (US-22, US-23).
    #[test]
    fn cau_bao_khi_doc() {
        use services::Error as E;
        for (error, code, message) in [
            (E::LinkBlocked, "LINK_BLOCKED", "Link này không mở được."),
            (E::DocumentNotFound(4), "NOT_FOUND", "Không tìm thấy Tài liệu này."),
            (E::DocumentInTrash, "ITEM_IN_TRASH", "Tài liệu này đang ở trong Thùng rác."),
            (
                E::OriginalDamaged(88),
                "ORIGINAL_DAMAGED",
                "File gốc bị hỏng. Hãy khôi phục từ backup.",
            ),
            (E::FontSizeInvalid, "VALIDATION_ERROR", "Cỡ chữ phải là 14, 16, 18, 20 hoặc 24."),
            (E::PdfZoomInvalid, "VALIDATION_ERROR", "Cỡ PDF phải từ 50% đến 300%."),
        ] {
            let json = to_json(error);
            assert_eq!(json["code"], code);
            assert_eq!(json["message"], message);
        }
    }

    #[test]
    fn khong_co_thu_muc_cau_hinh() {
        let e = std::io::Error::new(std::io::ErrorKind::NotFound, "không có biến APPDATA");
        assert_eq!(
            serde_json::to_value(ApiError::config_dir_unavailable(&e)).unwrap(),
            json!({
                "code": "IO_ERROR",
                "message": "Không tìm thấy thư mục cấu hình của app.",
                "details": { "reason": "không có biến APPDATA" }
            })
        );
    }

    #[test]
    fn loi_doc_ghi() {
        let e = services::Error::Io {
            path: PathBuf::from(r"C:\Users\u\AppData\Roaming\BokStorage\config.json"),
            reason: "expected value at line 1 column 3".into(),
        };
        assert_eq!(
            to_json(e),
            json!({
                "code": "IO_ERROR",
                "message": r"Không đọc ghi được C:\Users\u\AppData\Roaming\BokStorage\config.json.",
                "details": {
                    "path": r"C:\Users\u\AppData\Roaming\BokStorage\config.json",
                    "reason": "expected value at line 1 column 3"
                }
            })
        );
    }
}
