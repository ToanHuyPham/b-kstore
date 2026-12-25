//! Câu SQL và migration. Hiện mới có tên file database; mở và nâng cấp database ở ticket 08.

use std::path::{Path, PathBuf};

/// File database nằm ngay trong thư mục Thư viện.
pub const DB_FILE: &str = "library.db";

pub fn db_path(library_dir: &Path) -> PathBuf {
    library_dir.join(DB_FILE)
}
