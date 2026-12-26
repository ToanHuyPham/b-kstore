//! Toàn bộ quy tắc và giao dịch. Không biết gì về Tauri nên test được bằng `cargo test`.

mod archive;
pub mod backup;
pub mod bookmarks;
mod books;
mod bundle;
mod diagram;
mod documents;
pub mod edit;
mod epub;
mod error;
pub mod folder;
pub mod export;
pub mod highlights;
pub mod strokes;
pub mod ocr;
mod html;
pub mod import;
pub mod layout;
mod library;
mod media;
mod numfmt;
pub mod office_edit;
pub mod reader;
pub mod restore;
pub mod revisions;
pub mod search;
mod settings;
mod sheet;
mod text;
pub mod trash;
mod view;

pub use books::{BookDetail, BookInput, BookSummary, Home, ReadStatus, Tag, TagSummary};
pub use error::Error;
pub use library::{AppState, Library, LibrarySession, Surroundings};
pub use sheet::Cell;
pub use settings::{Settings, SettingsChange, Theme};
