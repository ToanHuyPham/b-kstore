//! Toàn bộ quy tắc và giao dịch. Không biết gì về Tauri nên test được bằng `cargo test`.

mod error;
mod library;

pub use error::Error;
pub use library::{AppState, LibrarySession, Surroundings};
