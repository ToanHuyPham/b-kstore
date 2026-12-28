//! Cài đặt của Thư viện, nằm trong bảng `settings`. Mỗi key có giá trị mặc định ở spec.

use std::path::PathBuf;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::backup::check_backup_folder;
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

/// Giao diện sáng, tối (US-22).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    Light,
    Dark,
    /// Theo Windows.
    #[default]
    System,
}

/// 5 mức cỡ chữ khi đọc (US-22).
pub const FONT_SIZES: [u8; 5] = [14, 16, 18, 20, 24];

/// Cỡ hiện PDF (US-15): `"fit-page"` là Vừa khung, hoặc số phần trăm.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PdfZoom {
    Fit(FitPage),
    Percent(u16),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FitPage {
    #[serde(rename = "fit-page")]
    FitPage,
}

impl PdfZoom {
    fn is_valid(self) -> bool {
        match self {
            PdfZoom::Fit(_) => true,
            PdfZoom::Percent(n) => (50..=300).contains(&n),
        }
    }
}

/// Các tốc độ phát âm thanh, video (US-45).
pub const PLAY_RATES: [f64; 5] = [0.75, 1.0, 1.25, 1.5, 2.0];

/// Các cài đặt giao diện đổi được.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Settings {
    pub books_sort: BooksSort,
    pub theme: Theme,
    pub font_size: u8,
    pub pdf_zoom: PdfZoom,
    pub play_rate: f64,
    /// Người dùng đã ẩn cột trái (US-14).
    pub side_hidden: bool,
    /// Thư mục backup (US-33). `None` là chưa chọn.
    pub backup_folder: Option<PathBuf>,
}

/// Những cài đặt muốn đổi. Key lạ thì báo lỗi dạng dữ liệu, không lưu.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsChange {
    pub books_sort: Option<BooksSort>,
    pub theme: Option<Theme>,
    pub font_size: Option<u8>,
    pub pdf_zoom: Option<PdfZoom>,
    pub play_rate: Option<f64>,
    pub side_hidden: Option<bool>,
    pub backup_folder: Option<PathBuf>,
}

/// Số ngày một thứ nằm trong Thùng rác.
pub(super) const TRASH_DAYS: (&str, u32) = ("trash_days", 30);
/// Ảnh bìa tối đa bao nhiêu MB.
pub(super) const MAX_COVER_MB: (&str, u64) = ("max_cover_mb", 10);
/// Mỗi lần Thêm file tối đa bao nhiêu file (US-09).
pub(super) const MAX_FILES_PER_IMPORT: (&str, usize) = ("max_files_per_import", 100);
/// File thêm vào tối đa bao nhiêu MB, trừ âm thanh và video (US-10).
pub(super) const MAX_FILE_MB: (&str, u64) = ("max_file_mb", 300);
/// Âm thanh, video tối đa bao nhiêu MB (US-10).
pub(super) const MAX_MEDIA_MB: (&str, u64) = ("max_media_mb", 2048);
/// File .zip chứa tối đa bao nhiêu file (US-12).
pub(super) const MAX_ZIP_ENTRIES: (&str, usize) = ("max_zip_entries", 500);
/// Mỗi sheet hiện tối đa bao nhiêu dòng (US-42).
pub(super) const MAX_SHEET_ROWS: (&str, u32) = ("max_sheet_rows", 50_000);
/// Office có tối đa bấy nhiêu giây để tạo PDF cho một file (US-46).
pub(super) const OFFICE_TIMEOUT_SECONDS: (&str, u64) = ("office_timeout_seconds", 60);
/// Thêm file xong phải còn ít nhất bấy nhiêu GB trống (US-13).
pub(super) const MIN_FREE_GB: (&str, u64) = ("min_free_gb", 2);
/// Ngừng gõ bao nhiêu giây thì ghi bản nháp (US-39).
pub(super) const DRAFT_SAVE_SECONDS: (&str, u64) = ("draft_save_seconds", 2);
/// Giữ bao nhiêu bản backup gần nhất (US-33).
pub(super) const BACKUP_KEEP: (&str, usize) = ("backup_keep", 7);
/// Bao nhiêu phút thì xem lại đã sang ngày mới chưa (US-33).
pub(super) const BACKUP_CHECK_MINUTES: (&str, u64) = ("backup_check_minutes", 60);
/// Quá bao nhiêu ngày chưa backup được thì cảnh báo (US-34).
pub(super) const BACKUP_WARN_DAYS: (&str, u32) = ("backup_warn_days", 7);
pub(super) const BACKUP_FOLDER: (&str, Option<PathBuf>) = ("backup_folder", None);
const BOOKS_SORT: &str = "books_sort";
const THEME: &str = "theme";
const FONT_SIZE: (&str, u8) = ("font_size", 18);
const PDF_ZOOM: (&str, PdfZoom) = ("pdf_zoom", PdfZoom::Fit(FitPage::FitPage));
const PLAY_RATE: (&str, f64) = ("play_rate", 1.0);
const SIDE_HIDDEN: (&str, bool) = ("side_hidden", false);

/// Giá trị của `key`, hoặc `default` khi chưa lưu. Giá trị lưu sai dạng cũng coi như chưa lưu.
pub(super) fn read<T: DeserializeOwned>(c: &Conn, (key, default): (&str, T)) -> Result<T, Error> {
    let stored = store::settings::get(c, key)?;
    Ok(stored.and_then(|json| serde_json::from_str(&json).ok()).unwrap_or(default))
}

fn write(c: &Conn, key: &str, value: &impl Serialize) -> Result<(), Error> {
    let json = serde_json::to_string(value).expect("cài đặt luôn đổi được ra JSON");
    Ok(store::settings::set(c, key, &json)?)
}

impl Library {
    pub fn settings(&self) -> Result<Settings, Error> {
        let c = self.db.conn();
        let font_size = read(c, FONT_SIZE)?;
        let pdf_zoom = read(c, PDF_ZOOM)?;
        let play_rate = read(c, PLAY_RATE)?;
        Ok(Settings {
            books_sort: read(c, (BOOKS_SORT, BooksSort::default()))?,
            theme: read(c, (THEME, Theme::default()))?,
            font_size: if FONT_SIZES.contains(&font_size) { font_size } else { FONT_SIZE.1 },
            pdf_zoom: if pdf_zoom.is_valid() { pdf_zoom } else { PDF_ZOOM.1 },
            play_rate: if PLAY_RATES.contains(&play_rate) { play_rate } else { PLAY_RATE.1 },
            side_hidden: read(c, SIDE_HIDDEN)?,
            backup_folder: read(c, BACKUP_FOLDER)?,
        })
    }

    pub fn update_settings(&mut self, change: SettingsChange) -> Result<Settings, Error> {
        if change.font_size.is_some_and(|n| !FONT_SIZES.contains(&n)) {
            return Err(Error::FontSizeInvalid);
        }
        if change.pdf_zoom.is_some_and(|z| !z.is_valid()) {
            return Err(Error::PdfZoomInvalid);
        }
        if change.play_rate.is_some_and(|r| !PLAY_RATES.contains(&r)) {
            return Err(Error::PlayRateInvalid);
        }
        if let Some(folder) = &change.backup_folder {
            check_backup_folder(folder, &self.path)?;
        }
        let tx = self.db.transaction()?;
        if let Some(sort) = change.books_sort {
            write(&tx, BOOKS_SORT, &sort)?;
        }
        if let Some(theme) = change.theme {
            write(&tx, THEME, &theme)?;
        }
        if let Some(size) = change.font_size {
            write(&tx, FONT_SIZE.0, &size)?;
        }
        if let Some(zoom) = change.pdf_zoom {
            write(&tx, PDF_ZOOM.0, &zoom)?;
        }
        if let Some(rate) = change.play_rate {
            write(&tx, PLAY_RATE.0, &rate)?;
        }
        if let Some(hidden) = change.side_hidden {
            write(&tx, SIDE_HIDDEN.0, &hidden)?;
        }
        if let Some(folder) = change.backup_folder {
            write(&tx, BACKUP_FOLDER.0, &folder)?;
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

        let s = lib.update_settings(SettingsChange { books_sort: Some(BooksSort::Title), ..Default::default() }).unwrap();
        assert_eq!(s.books_sort, BooksSort::Title);
        drop(lib);

        let lib = Library::reopen_for_test(dir.path());
        assert_eq!(lib.settings().unwrap().books_sort, BooksSort::Title);
    }

    #[test]
    fn sang_toi_va_co_chu_duoc_nho_co_chu_la_thi_khong_luu() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        let s = lib.settings().unwrap();
        assert_eq!((s.theme, s.font_size), (Theme::System, 18));

        lib.update_settings(SettingsChange { theme: Some(Theme::Dark), font_size: Some(24), ..Default::default() }).unwrap();
        let wrong = SettingsChange { theme: Some(Theme::Light), font_size: Some(17), ..Default::default() };
        assert!(matches!(lib.update_settings(wrong), Err(Error::FontSizeInvalid)));
        drop(lib);

        let s = Library::reopen_for_test(dir.path()).settings().unwrap();
        assert_eq!((s.theme, s.font_size), (Theme::Dark, 24));
    }

    #[test]
    fn co_pdf_mac_dinh_vua_khung_nhan_tu_50_toi_300() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        let json = |s: Settings| serde_json::to_value(s).unwrap()["pdf_zoom"].clone();
        let change = |v: serde_json::Value| -> SettingsChange {
            serde_json::from_value(serde_json::json!({ "pdf_zoom": v })).unwrap()
        };
        assert_eq!(json(lib.settings().unwrap()), "fit-page");
        for ok in [50, 125, 300] {
            assert_eq!(json(lib.update_settings(change(ok.into())).unwrap()), ok);
        }
        for wrong in [49, 301] {
            assert!(matches!(lib.update_settings(change(wrong.into())), Err(Error::PdfZoomInvalid)));
        }
        assert_eq!(json(lib.settings().unwrap()), 300);
        assert_eq!(json(lib.update_settings(change("fit-page".into())).unwrap()), "fit-page");
        assert!(serde_json::from_str::<SettingsChange>(r#"{"pdf_zoom": "to"}"#).is_err());
    }

    #[test]
    fn toc_do_phat_mac_dinh_1_chi_nhan_nam_muc() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        assert_eq!(lib.settings().unwrap().play_rate, 1.0);
        let change = |r| SettingsChange { play_rate: Some(r), ..Default::default() };
        for ok in PLAY_RATES {
            assert_eq!(lib.update_settings(change(ok)).unwrap().play_rate, ok);
        }
        for wrong in [0.0, 1.1, 3.0, f64::NAN] {
            assert!(matches!(lib.update_settings(change(wrong)), Err(Error::PlayRateInvalid)));
        }
        assert_eq!(lib.settings().unwrap().play_rate, 2.0);
    }

    #[test]
    fn cot_trai_mac_dinh_hien_an_roi_thi_nho_qua_lan_mo_sau() {
        let dir = tempfile::tempdir().unwrap();
        let mut lib = Library::create_for_test(dir.path());
        assert!(!lib.settings().unwrap().side_hidden);
        let change = |hidden| SettingsChange { side_hidden: Some(hidden), ..Default::default() };
        assert!(lib.update_settings(change(true)).unwrap().side_hidden);
        drop(lib);

        let mut lib = Library::reopen_for_test(dir.path());
        assert!(lib.settings().unwrap().side_hidden);
        assert!(!lib.update_settings(change(false)).unwrap().side_hidden);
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
