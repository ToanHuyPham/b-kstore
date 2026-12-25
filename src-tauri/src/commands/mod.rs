//! Nhận lời gọi từ giao diện, kiểm dạng dữ liệu, gọi services, đổi lỗi thành mã và câu báo.

pub mod bookdoc;
mod error;

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

pub use error::ApiError;

use crate::files;
use crate::platform::{Backdrop, Platform, WindowBackdrop};
use crate::services::{self, LibrarySession, Surroundings};

/// Dữ liệu dùng chung của mọi command.
pub struct AppContext {
    backdrop: Box<dyn WindowBackdrop>,
    /// Lỗi khi hệ điều hành không cho biết thư mục cấu hình.
    session: std::io::Result<Mutex<LibrarySession>>,
}

impl AppContext {
    pub fn new(platform: Platform) -> Self {
        let Platform { backdrop, config, lock, cloud, .. } = platform;
        let session = config.config_dir().map(|config_dir| {
            Mutex::new(LibrarySession::new(Surroundings { config_dir, home_dir: std::env::home_dir(), lock, cloud }))
        });
        AppContext { backdrop, session }
    }

    pub fn apply_backdrop(&self, window: &tauri::WebviewWindow) {
        self.backdrop.apply(window);
    }

    /// Đóng database và nhả khóa Thư viện lúc tắt app.
    pub fn close_library(&self) {
        if let Ok(mut session) = self.session() {
            session.close();
        }
    }

    fn session(&self) -> Result<MutexGuard<'_, LibrarySession>, ApiError> {
        let session = self.session.as_ref().map_err(ApiError::config_dir_unavailable)?;
        // Một command panic giữa chừng không được làm mọi command sau hỏng theo.
        Ok(session.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "screen", rename_all = "snake_case")]
pub enum AppStateDto {
    Start { suggested_path: Option<PathBuf> },
    Home { library_path: PathBuf },
    LibraryError { library_path: PathBuf, error: ApiError, suggested_path: Option<PathBuf> },
}

impl From<services::AppState> for AppStateDto {
    fn from(s: services::AppState) -> Self {
        match s {
            services::AppState::Start { suggested_path } => AppStateDto::Start { suggested_path },
            services::AppState::Home { library_path } => AppStateDto::Home { library_path },
            services::AppState::LibraryError { library_path, error, suggested_path } => {
                AppStateDto::LibraryError { library_path, error: error.into(), suggested_path }
            }
        }
    }
}

#[derive(Debug, Serialize)]
pub struct PathCheckDto {
    onedrive: bool,
    error: Option<ApiError>,
}

// Các command dưới đây đọc ghi đĩa nên chạy ngoài luồng giao diện: `command(async)`.

/// Màn hình mở ra lúc khởi động: Bắt đầu, lỗi Thư viện hay màn hình chính.
/// Lần gọi đầu tự mở Thư viện đã dùng gần nhất; gọi lại khi đang lỗi là thử mở lại.
#[tauri::command(async)]
pub fn app_state(ctx: State<'_, AppContext>) -> Result<AppStateDto, ApiError> {
    Ok(ctx.session()?.state()?.into())
}

/// Kiểm thư mục định đặt Thư viện mới.
#[tauri::command(async)]
pub fn library_check_path(ctx: State<'_, AppContext>, path: PathBuf) -> Result<PathCheckDto, ApiError> {
    let check = ctx.session()?.check_path(&path);
    Ok(PathCheckDto { onedrive: check.onedrive, error: check.error.map(Into::into) })
}

/// Tạo Thư viện mới rồi mở luôn.
#[tauri::command(async)]
pub fn library_create(ctx: State<'_, AppContext>, path: PathBuf) -> Result<AppStateDto, ApiError> {
    Ok(ctx.session()?.create(&path)?.into())
}

/// Mở Thư viện có sẵn và nhớ cho lần sau.
#[tauri::command(async)]
pub fn library_open(ctx: State<'_, AppContext>, path: PathBuf) -> Result<AppStateDto, ApiError> {
    Ok(ctx.session()?.open(&path)?.into())
}

/// Hộp thoại chọn thư mục của Windows, mở sẵn ở `start`. `None` là người dùng bấm Hủy.
#[tauri::command(async)]
pub fn folder_pick(window: tauri::WebviewWindow, start: Option<PathBuf>) -> Option<PathBuf> {
    let mut dialog = window.dialog().file().set_parent(&window);
    if let Some(dir) = start.as_deref().and_then(files::nearest_existing) {
        dialog = dialog.set_directory(dir);
    }
    dialog.blocking_pick_folder()?.into_path().ok()
}

/// Nền cửa sổ đang thấy: `mica`, hay `solid` khi Windows tắt Transparency effects.
#[tauri::command]
pub fn window_backdrop(ctx: State<'_, AppContext>) -> Backdrop {
    ctx.backdrop.current()
}
