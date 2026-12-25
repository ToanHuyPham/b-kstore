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

impl From<services::Error> for ApiError {
    fn from(e: services::Error) -> Self {
        use services::Error as E;
        match e {
            E::LibraryNotFound(path) => ApiError {
                code: ErrorCode::LibraryNotFound,
                message: format!("Không tìm thấy Thư viện ở {}.", path.display()),
                details: Some(json!({ "path": path })),
            },
            E::NotALibrary(path) => ApiError {
                code: ErrorCode::NotALibrary,
                message: "Thư mục này không có Thư viện BookStore.".into(),
                details: Some(json!({ "path": path })),
            },
            E::LibraryDamaged(path) => ApiError {
                code: ErrorCode::LibraryDamaged,
                message: "Thư viện bị hỏng, không mở được. Hãy khôi phục từ backup.".into(),
                details: Some(json!({ "path": path })),
            },
            E::LibraryNewer(path) => ApiError {
                code: ErrorCode::LibraryNewer,
                message: "Thư viện này cần bản BookStore mới hơn.".into(),
                details: Some(json!({ "path": path })),
            },
            E::LibraryLocked(path) => ApiError {
                code: ErrorCode::LibraryLocked,
                message: "Thư viện đang được mở ở nơi khác. Hãy đóng ở đó trước.".into(),
                details: Some(json!({ "path": path })),
            },
            E::MigrationFailed { path, reason } => ApiError {
                code: ErrorCode::MigrationFailed,
                message: "Không nâng cấp được Thư viện.".into(),
                details: Some(json!({ "path": path, "reason": reason })),
            },
            E::DirNotEmpty(path) => ApiError {
                code: ErrorCode::DirNotEmpty,
                message: "Thư mục này đang có file khác. Hãy chọn thư mục trống.".into(),
                details: Some(json!({ "path": path })),
            },
            E::DirNotWritable(path) => ApiError {
                code: ErrorCode::DirNotWritable,
                message: "Không ghi được vào thư mục này. Hãy chọn thư mục khác.".into(),
                details: Some(json!({ "path": path })),
            },
            E::Io { path, reason } => ApiError {
                code: ErrorCode::IoError,
                message: format!("Không đọc ghi được {}.", path.display()),
                details: Some(json!({ "path": path, "reason": reason })),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use serde_json::json;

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
