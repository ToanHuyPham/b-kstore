//! Toàn bộ quy tắc và giao dịch. Không biết gì về Tauri nên test được bằng `cargo test`.

mod books;
mod bundle;
mod error;
mod html;
pub mod import;
mod library;
pub mod reader;
mod settings;
mod text;
mod view;

pub use books::{BookDetail, BookInput, BookSummary, Home, ReadStatus, Tag, TagSummary};
pub use error::Error;
pub use library::{AppState, Library, LibrarySession, Surroundings};
pub use settings::{Settings, SettingsChange, Theme};
