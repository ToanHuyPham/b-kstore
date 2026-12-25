//! Cài đặt của Thư viện, nằm trong bảng `settings`. Mỗi key có giá trị mặc định ở spec.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::{Error, Library};
use crate::store::{self, Conn};

/// Cách xếp Sách ở màn hình chính (US-04).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BooksSort {
    /// Mới đọc gần đây.
    #[default]
    Recent,
    /// Tên A–Z.
    Title,
}

/// Các cài đặt giao diện đổi được. Ticket sau thêm `theme`, `font_size`, `pdf_zoom`, `backup_folder`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Settings {
    pub books_sort: BooksSort,
}

/// Những cài đặt muốn đổi. Key lạ thì báo lỗi dạng dữ liệu, không lưu.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsChange {
    pub books_sort: Option<BooksSort>,
}

/// Số ngày một thứ nằm trong Thùng rác.
pub(super) const TRASH_DAYS: (&str, u32) = ("trash_days", 30);
/// Ảnh bìa tối đa bao nhiêu MB.
pub(super) const MAX_COVER_MB: (&str, u64) = ("max_cover_mb", 10);
/// Mỗi lần Thêm file tối đa bao nhiêu file (US-09).
pub(super) const MAX_FILES_PER_IMPORT: (&str, usize) = ("max_files_per_import", 100);
/// File thêm vào tối đa bao nhiêu MB, trừ âm thanh và video (US-10).
pub(super) const MAX_FILE_MB: (&str, u64) = ("max_file_mb", 300);
/// Thêm file xong phải còn ít nhất bấy nhiêu GB trống (US-13).
pub(super) const MIN_FREE_GB: (&str, u64) = ("min_free_gb", 2);
const BOOKS_SORT: &str = "books_sort";

/// Giá trị của `key`, hoặc `default` khi chưa lưu. Giá trị lưu sai dạng cũng coi như chưa lưu.
pub(super) fn read<T: DeserializeOwned>(c: &Conn, (key, default): (&str, T)) -> Result<T, Error> {
    let stored = store::settings::get(c, key)?;
    Ok(stored.and_then(|json| serde_json::from_str(&json).ok()).unwrap_or(default))
}

impl Library {
    pub fn settings(&self) -> Result<Settings, Error> {
        Ok(Settings { books_sort: read(self.db.conn(), (BOOKS_SORT, BooksSort::default()))? })
    }

    pub fn update_settings(&mut self, change: SettingsChange) -> Result<Settings, Error> {
        let tx = self.db.transaction()?;
        if let Some(sort) = change.books_sort {
            store::settings::set(&tx, BOOKS_SORT, &serde_json::to_string(&sort).expect("enum luôn đổi được ra JSON"))?;
        }
        tx.commit()?;
        self.settings()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chua_luu_thi_dung_mac_dinh_luu_roi_thi_nho_qua_lan_mo_sau() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        assert_eq!(lib.settings().unwrap().books_sort, BooksSort::Recent);

        let s = lib.update_settings(SettingsChange { books_sort: Some(BooksSort::Title) }).unwrap();
        assert_eq!(s.books_sort, BooksSort::Title);
        drop(lib);

        let lib = Library::reopen_for_test(dir.path());
        assert_eq!(lib.settings().unwrap().books_sort, BooksSort::Title);
    }

    #[test]
    fn gia_tri_luu_sai_dang_thi_dung_mac_dinh() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        let tx = lib.db.transaction().unwrap();
        store::settings::set(&tx, BOOKS_SORT, "\"theo-mau\"").unwrap();
        store::settings::set(&tx, TRASH_DAYS.0, "\"ba muoi\"").unwrap();
        tx.commit().unwrap();

        assert_eq!(lib.settings().unwrap().books_sort, BooksSort::Recent);
        assert_eq!(read(lib.db.conn(), TRASH_DAYS).unwrap(), 30);
    }

    #[test]
    fn key_la_thi_khong_nhan() {
        let change: Result<SettingsChange, _> = serde_json::from_str(r#"{"library_id": "x"}"#);
        assert!(change.is_err());
        let change: Result<SettingsChange, _> = serde_json::from_str(r#"{"books_sort": "mau"}"#);
        assert!(change.is_err());
    }
}
