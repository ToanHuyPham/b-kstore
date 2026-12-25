//! Toàn bộ quy tắc và giao dịch. Không biết gì về Tauri nên test được bằng `cargo test`.

mod app;
mod error;

pub use app::{AppState, app_state};
pub use error::Error;
