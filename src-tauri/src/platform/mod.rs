//! Chỗ chỉ Windows mới có. Mỗi việc là một trait, bản đầu chỉ có phần cài cho Windows.
//! Ngoài thư mục này không dùng `#[cfg(windows)]` và không gọi API của Windows. Xem docs/adr/0003.

use std::path::PathBuf;

use serde::Serialize;

/// Nền cửa sổ mà người dùng đang thấy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Backdrop {
    /// Nền trong trong do hệ điều hành vẽ.
    Mica,
    /// Nền đặc, khi hệ điều hành tắt hiệu ứng trong suốt.
    Solid,
}

pub trait WindowBackdrop: Send + Sync {
    /// Gắn nền cho cửa sổ, gọi một lần lúc mở app.
    fn apply(&self, window: &tauri::WebviewWindow);
    /// Nền đang thấy lúc này. Người dùng đổi cài đặt hệ điều hành thì giá trị đổi theo.
    fn current(&self) -> Backdrop;
}

pub trait ConfigDir: Send + Sync {
    /// Thư mục chứa config.json, nằm ngoài Thư viện.
    fn config_dir(&self) -> std::io::Result<PathBuf>;
}

pub struct Platform {
    pub backdrop: Box<dyn WindowBackdrop>,
    pub config: Box<dyn ConfigDir>,
}

#[cfg(windows)]
mod windows;

#[cfg(windows)]
pub fn current() -> Platform {
    windows::platform()
}

#[cfg(not(windows))]
compile_error!("Bản đầu chỉ có phần cài cho Windows. Thêm macOS, Linux thì viết thêm trong platform/.");
