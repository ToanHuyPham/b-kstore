//! Toàn bộ quy tắc và giao dịch. Không biết gì về Tauri nên test được bằng `cargo test`.

mod books;
mod error;
pub mod import;
mod library;
mod settings;
mod text;

pub use books::{BookDetail, BookInput, BookSummary, Home, Tag, TagSummary};
pub use error::Error;
pub use library::{AppState, Library, LibrarySession, Surroundings};
pub use settings::{Settings, SettingsChange};
