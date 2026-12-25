use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::Error;
use crate::{files, store};

/// Màn hình app mở ra lúc khởi động.
#[derive(Debug)]
pub enum AppState {
    /// Chưa có Thư viện nào: màn hình Bắt đầu (US-01).
    Start,
    /// Có Thư viện: màn hình chính.
    Home { library_path: PathBuf },
    /// Thư viện đã dùng lần trước không mở được (US-02).
    LibraryError { library_path: PathBuf, error: Error },
}

/// Đọc config.json trong `config_dir` để biết mở màn hình nào.
pub fn app_state(config_dir: &Path) -> Result<AppState, Error> {
    let Some(config) = files::read_json::<Config>(&config_dir.join(CONFIG_FILE))? else {
        return Ok(AppState::Start);
    };
    let library_path = config.library_path;
    if files::is_file(&store::db_path(&library_path)) {
        return Ok(AppState::Home { library_path });
    }
    let error = if files::is_dir(&library_path) {
        Error::NotALibrary(library_path.clone())
    } else {
        Error::LibraryNotFound(library_path.clone())
    };
    Ok(AppState::LibraryError { library_path, error })
}

const CONFIG_FILE: &str = "config.json";

/// `config.json`: đường dẫn Thư viện phải biết trước khi mở database.
#[derive(Debug, Deserialize)]
struct Config {
    library_path: PathBuf,
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    /// Thư mục cấu hình và chỗ đặt Thư viện, nằm trong %TEMP%, ngoài OneDrive.
    fn dirs() -> (TempDir, TempDir) {
        (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap())
    }

    fn write_config(config_dir: &Path, library_path: &Path) {
        let json = serde_json::json!({ "library_path": library_path });
        std::fs::write(config_dir.join("config.json"), json.to_string()).unwrap();
    }

    #[test]
    fn chua_co_config_thi_mo_man_hinh_bat_dau() {
        let (config, _) = dirs();
        assert!(matches!(app_state(config.path()).unwrap(), AppState::Start));
    }

    #[test]
    fn thu_vien_co_database_thi_mo_man_hinh_chinh() {
        let (config, library) = dirs();
        std::fs::write(library.path().join("library.db"), b"").unwrap();
        write_config(config.path(), library.path());

        match app_state(config.path()).unwrap() {
            AppState::Home { library_path } => assert_eq!(library_path, library.path()),
            other => panic!("cần Home, nhận {other:?}"),
        }
    }

    #[test]
    fn khong_thay_thu_muc_thu_vien_thi_bao_loi_va_khong_tu_tao() {
        let (config, parent) = dirs();
        let gone = parent.path().join("o-ngoai-da-rut");
        write_config(config.path(), &gone);

        match app_state(config.path()).unwrap() {
            AppState::LibraryError { library_path, error: Error::LibraryNotFound(p) } => {
                assert_eq!(library_path, gone);
                assert_eq!(p, gone);
            }
            other => panic!("cần LibraryNotFound, nhận {other:?}"),
        }
        assert!(!gone.exists(), "không được tự tạo Thư viện trống thay vào");
    }

    #[test]
    fn thu_muc_khong_co_database_thi_khong_phai_thu_vien() {
        let (config, library) = dirs();
        std::fs::write(library.path().join("ghi-chu.txt"), b"file khac").unwrap();
        write_config(config.path(), library.path());

        assert!(matches!(
            app_state(config.path()).unwrap(),
            AppState::LibraryError { error: Error::NotALibrary(_), .. }
        ));
    }

    #[test]
    fn config_hong_thi_tra_loi_doc_ghi() {
        let (config, _) = dirs();
        let file = config.path().join("config.json");
        std::fs::write(&file, b"{ library_path: ").unwrap();

        match app_state(config.path()) {
            Err(Error::Io { path, .. }) => assert_eq!(path, file),
            other => panic!("cần Error::Io, nhận {other:?}"),
        }
    }
}
