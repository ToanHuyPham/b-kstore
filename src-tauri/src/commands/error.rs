use serde::Serialize;
use serde_json::{Value, json};

use crate::services;

/// Lỗi trả cho giao diện, dạng `{code, message, details}` của spec.
/// `message` hiện thẳng cho người dùng; `details` chứa dữ liệu thêm, hoặc `null`.
#[derive(Debug, Serialize)]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
    pub details: Option<Value>,
}

impl ApiError {
    /// Hệ điều hành không cho biết thư mục cấu hình (lỗi từ `platform`).
    pub fn config_dir_unavailable(e: &std::io::Error) -> Self {
        ApiError {
            code: "IO_ERROR",
            message: "Không tìm thấy thư mục cấu hình của app.".into(),
            details: Some(json!({ "reason": e.to_string() })),
        }
    }
}

impl From<services::Error> for ApiError {
    fn from(e: services::Error) -> Self {
        use services::Error as E;
        match e {
            E::LibraryNotFound(path) => ApiError {
                code: "LIBRARY_NOT_FOUND",
                message: format!("Không tìm thấy Thư viện ở {}.", path.display()),
                details: Some(json!({ "path": path })),
            },
            E::NotALibrary(path) => ApiError {
                code: "NOT_A_LIBRARY",
                message: "Thư mục này không có Thư viện BookStore.".into(),
                details: Some(json!({ "path": path })),
            },
            E::Io { path, reason } => ApiError {
                code: "IO_ERROR",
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
