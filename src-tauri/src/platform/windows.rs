mod com;
mod office;
mod process;

use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::window::{Effect, EffectsBuilder};

use super::{
    Backdrop, CloudFolders, ConfigDir, DiskSpace, LibraryLock, LibraryLockGuard, LinkOpener, Platform, Region, RegionFormat,
    WindowBackdrop,
};

pub fn platform() -> Platform {
    Platform {
        backdrop: Box::new(Mica { applied: AtomicBool::new(false) }),
        config: Box::new(AppData),
        office: std::sync::Arc::new(office::ComOffice::default()),
        lock: Box::new(ExclusiveFile),
        cloud: Box::new(OneDrive),
        disk: std::sync::Arc::new(Volume),
        links: Box::new(DefaultApp),
        region: std::sync::Arc::new(ControlPanel),
    }
}

/// Settings > Time & language > Region > Regional format. Excel hiện số và ngày theo chỗ này.
struct ControlPanel;

impl RegionFormat for ControlPanel {
    fn region(&self) -> Region {
        let default = Region::vietnamese();
        let Ok(key) = windows_registry::CURRENT_USER.open(r"Control Panel\International") else { return default };
        let one = |name: &str| key.get_string(name).ok().and_then(|s| s.chars().next());
        Region {
            decimal: one("sDecimal").unwrap_or(default.decimal),
            thousand: one("sThousand").unwrap_or(default.thousand),
            // Windows viết tháng bằng `M`, Excel bằng `m`; ngày ngắn không có phút nên không lẫn.
            short_date: key.get_string("sShortDate").map_or(default.short_date, |s| s.replace('M', "m").replace('\'', "\"")),
        }
    }
}

/// App mặc định của Windows cho từng loại địa chỉ: trình duyệt, app mail.
struct DefaultApp;

impl LinkOpener for DefaultApp {
    fn open(&self, url: &str) -> std::io::Result<()> {
        use windows::Win32::System::Com::{
            COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
        };
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::{HSTRING, PCWSTR, w};

        let url = HSTRING::from(url);
        // ShellExecute cần COM kiểu STA, nên chạy ở luồng riêng để không đụng luồng của Tauri.
        let code = std::thread::spawn(move || {
            // SAFETY: `url` sống tới hết lời gọi; CoUninitialize chỉ chạy khi CoInitializeEx thành công.
            unsafe {
                let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
                let r = ShellExecuteW(None, w!("open"), &url, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
                if com.is_ok() {
                    CoUninitialize();
                }
                r.0 as isize
            }
        })
        .join()
        .map_err(|_| std::io::Error::other("ShellExecute dừng đột ngột"))?;
        // Lớn hơn 32 là thành công, theo tài liệu của ShellExecute.
        if code > 32 { Ok(()) } else { Err(std::io::Error::other(format!("ShellExecute trả về {code}"))) }
    }
}

/// Chỗ trống trên ổ đĩa, tính theo hạn mức của tài khoản Windows đang dùng.
struct Volume;

impl DiskSpace for Volume {
    fn free_bytes(&self, path: &Path) -> std::io::Result<u64> {
        use std::os::windows::ffi::OsStrExt;
        use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
        use windows::core::PCWSTR;
        // Thư mục chưa có thì hỏi thư mục cha gần nhất đang có.
        let dir = crate::files::nearest_existing(path).unwrap_or(path);
        let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut free = 0u64;
        // SAFETY: `wide` kết thúc bằng 0 và sống tới hết lời gọi; con trỏ ra trỏ vào biến cục bộ.
        unsafe { GetDiskFreeSpaceExW(PCWSTR(wide.as_ptr()), Some(&mut free), None, None) }
            .map_err(|e| std::io::Error::from_raw_os_error(e.code().0 & 0xFFFF))?;
        Ok(free)
    }
}

/// Mica của Windows 11. Khi Transparency effects tắt, Windows tự vẽ Mica thành nền đặc;
/// `current` báo cho giao diện biết để dùng màu nền đặc.
struct Mica {
    /// Bật Mica không được thì giao diện phải dùng nền đặc, kẻo cửa sổ trong suốt hẳn.
    applied: AtomicBool,
}

impl WindowBackdrop for Mica {
    fn apply(&self, window: &tauri::WebviewWindow) {
        let effects = EffectsBuilder::new().effect(Effect::Mica).build();
        match window.set_effects(effects) {
            Ok(()) => self.applied.store(true, Ordering::Relaxed),
            Err(e) => eprintln!("Không bật được Mica: {e}"),
        }
    }

    fn current(&self) -> Backdrop {
        if self.applied.load(Ordering::Relaxed) && transparency_enabled() {
            Backdrop::Mica
        } else {
            Backdrop::Solid
        }
    }
}

/// Settings > Personalization > Colors > Transparency effects. Không đọc được thì coi như bật, mặc định của Windows.
fn transparency_enabled() -> bool {
    windows_registry::CURRENT_USER
        .open(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|key| key.get_u32("EnableTransparency"))
        .map(|v| v != 0)
        .unwrap_or(true)
}

/// `%APPDATA%\BookStore`
struct AppData;

impl ConfigDir for AppData {
    fn config_dir(&self) -> std::io::Result<PathBuf> {
        let appdata = std::env::var_os("APPDATA")
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "không có biến APPDATA"))?;
        Ok(PathBuf::from(appdata).join("BookStore"))
    }
}

/// File `library.lock` mở riêng: khi còn mở thì không ai khác mở được, kể cả tài khoản Windows khác.
/// Windows tự xóa file này lúc đóng, nên thư mục Thư viện không dư gì.
struct ExclusiveFile;

const LOCK_FILE: &str = "library.lock";
const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
const ERROR_SHARING_VIOLATION: i32 = 32;

impl LibraryLock for ExclusiveFile {
    fn try_lock(&self, library_dir: &Path) -> std::io::Result<Option<LibraryLockGuard>> {
        let opened = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .share_mode(0)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE)
            .open(library_dir.join(LOCK_FILE));
        match opened {
            Ok(file) => Ok(Some(Box::new(file))),
            Err(e) if is_sharing_violation(&e) => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn is_locked(&self, library_dir: &Path) -> bool {
        std::fs::File::open(library_dir.join(LOCK_FILE)).is_err_and(|e| is_sharing_violation(&e))
    }
}

fn is_sharing_violation(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(ERROR_SHARING_VIOLATION)
}

/// OneDrive báo thư mục của nó qua biến môi trường, và qua registry cho từng tài khoản (cá nhân, công ty).
/// Có máy chỉ có một trong hai, nên đọc cả hai.
struct OneDrive;

impl CloudFolders for OneDrive {
    fn onedrive_roots(&self) -> Vec<PathBuf> {
        let from_env = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(PathBuf::from);
        from_env
            .chain(onedrive_accounts().unwrap_or_default())
            .filter(|root| !root.as_os_str().is_empty())
            .collect()
    }
}

fn onedrive_accounts() -> windows_registry::Result<Vec<PathBuf>> {
    let accounts = windows_registry::CURRENT_USER.open(r"Software\Microsoft\OneDrive\Accounts")?;
    let folders = accounts.keys()?.filter_map(|name| accounts.open(name).ok()?.get_string("UserFolder").ok());
    Ok(folders.map(PathBuf::from).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cho_trong_tren_o_dia_doc_duoc_ca_khi_thu_muc_chua_co() {
        let dir = tempfile::tempdir().unwrap();
        let free = Volume.free_bytes(dir.path()).unwrap();
        assert!(free > 0);
        let later = Volume.free_bytes(&dir.path().join("chua-co/BookStore")).unwrap();
        // Hai lần đọc cách nhau rất ngắn, chỗ trống chỉ lệch chút ít.
        assert!(later.abs_diff(free) < 1 << 30);
    }

    #[test]
    fn khoa_thu_vien_chi_mot_noi_giu_duoc_va_nha_ra_thi_khong_de_lai_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!ExclusiveFile.is_locked(dir.path()));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0, "chỉ xem thì không tạo file");

        let first = ExclusiveFile.try_lock(dir.path()).unwrap();
        assert!(first.is_some());
        assert!(ExclusiveFile.is_locked(dir.path()));
        assert!(ExclusiveFile.try_lock(dir.path()).unwrap().is_none(), "đang có nơi khác giữ");

        drop(first);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(ExclusiveFile.try_lock(dir.path()).unwrap().is_some());
    }
}
