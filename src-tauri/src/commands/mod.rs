//! Nhận lời gọi từ giao diện, kiểm dạng dữ liệu, gọi services, đổi lỗi thành mã và câu báo.

mod error;

use std::path::PathBuf;

use serde::Serialize;
use tauri::State;

pub use error::ApiError;

use crate::platform::{Backdrop, Platform};
use crate::services;

/// Dữ liệu dùng chung của mọi command.
pub struct AppContext {
    pub platform: Platform,
}

#[derive(Debug, Serialize)]
#[serde(tag = "screen", rename_all = "snake_case")]
pub enum AppStateDto {
    Start,
    Home { library_path: PathBuf },
    LibraryError { library_path: PathBuf, error: ApiError },
}

impl From<services::AppState> for AppStateDto {
    fn from(s: services::AppState) -> Self {
        match s {
            services::AppState::Start => AppStateDto::Start,
            services::AppState::Home { library_path } => AppStateDto::Home { library_path },
            services::AppState::LibraryError { library_path, error } => {
                AppStateDto::LibraryError { library_path, error: error.into() }
            }
        }
    }
}

/// Màn hình mở ra lúc khởi động: Bắt đầu, lỗi Thư viện hay màn hình chính.
#[tauri::command]
pub fn app_state(ctx: State<'_, AppContext>) -> Result<AppStateDto, ApiError> {
    let config_dir = ctx
        .platform
        .config
        .config_dir()
        .map_err(|e| services::Error::Io { path: PathBuf::from("APPDATA"), reason: e.to_string() })?;
    Ok(services::app_state(&config_dir)?.into())
}

/// Nền cửa sổ đang thấy: `mica`, hay `solid` khi Windows tắt Transparency effects.
#[tauri::command]
pub fn window_backdrop(ctx: State<'_, AppContext>) -> Backdrop {
    ctx.platform.backdrop.current()
}
