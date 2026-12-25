use std::path::PathBuf;

use serde::Serialize;
use serde_json::{Value, json};

use crate::services;

/// Lỗi trả cho giao diện, dạng `{code, message, details}` của spec.
/// `message` hiện thẳng cho người dùng; `details` chứa dữ liệu thêm, hoặc `null`.
#[derive(Debug, Serialize)]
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

fn not_found(message: &str, key: &str, id: i64) -> ApiError {
    ApiError { code: ErrorCode::NotFound, message: message.into(), details: Some(json!({ key: id })) }
}

impl ApiError {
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
            E::NotALibrary(p) => about(C::NotALibrary, "Thư mục này không có Thư viện BookStore.", p),
            E::LibraryDamaged(p) => {
                about(C::LibraryDamaged, "Thư viện bị hỏng, không mở được. Hãy khôi phục từ backup.", p)
            }
            E::LibraryNewer(p) => about(C::LibraryNewer, "Thư viện này cần bản BookStore mới hơn.", p),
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
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to_json(e: services::Error) -> Value {
        serde_json::to_value(ApiError::from(e)).unwrap()
    }

    #[test]
    fn khong_thay_thu_vien() {
        let e = services::Error::LibraryNotFound(PathBuf::from(r"E:\BookStore"));
        assert_eq!(
            to_json(e),
            json!({
                "code": "LIBRARY_NOT_FOUND",
                "message": r"Không tìm thấy Thư viện ở E:\BookStore.",
                "details": { "path": r"E:\BookStore" }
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
                "message": "Thư mục này không có Thư viện BookStore.",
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
            (E::LibraryNewer(p()), "LIBRARY_NEWER", "Thư viện này cần bản BookStore mới hơn."),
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
            path: PathBuf::from(r"C:\Users\u\AppData\Roaming\BookStore\config.json"),
            reason: "expected value at line 1 column 3".into(),
        };
        assert_eq!(
            to_json(e),
            json!({
                "code": "IO_ERROR",
                "message": r"Không đọc ghi được C:\Users\u\AppData\Roaming\BookStore\config.json.",
                "details": {
                    "path": r"C:\Users\u\AppData\Roaming\BookStore\config.json",
                    "reason": "expected value at line 1 column 3"
                }
            })
        );
    }
}
