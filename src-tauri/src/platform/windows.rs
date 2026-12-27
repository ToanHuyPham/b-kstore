mod com;
mod ocr;
mod office;
mod process;
mod webview;

use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::window::{Effect, EffectsBuilder};

use super::{
    Backdrop, CloudFolders, ConfigDir, DiskSpace, LibraryLock, LibraryLockGuard, LinkOpener, OfficeApp, OfficeEditor, Platform,
    Region, RegionFormat, WebMark, WindowBackdrop,
};

pub fn platform() -> Platform {
    Platform {
        backdrop: Box::new(Mica { applied: AtomicBool::new(false) }),
        webview: std::sync::Arc::new(webview::WebView2),
        config: Box::new(AppData),
        office: std::sync::Arc::new(office::ComOffice::default()),
        editor: Box::new(OfficeExe),
        web: std::sync::Arc::new(ZoneIdentifier),
        lock: Box::new(ExclusiveFile),
        cloud: Box::new(OneDrive),
        disk: std::sync::Arc::new(Volume),
        links: Box::new(DefaultApp),
        region: std::sync::Arc::new(ControlPanel),
        ocr: Box::new(ocr::WindowsOcr),
    }
}

/// Tên app Office trong câu báo.
pub fn app_name(app: OfficeApp) -> &'static str {
    match app {
        OfficeApp::Word => "Word",
        OfficeApp::Excel => "Excel",
        OfficeApp::PowerPoint => "PowerPoint",
    }
}

pub const SYSTEM: &str = "Windows";
pub const OCR_MISSING: &str = "Windows trên máy này chưa có bộ đọc chữ trong ảnh. Thêm English trong Settings > Time & language > Language & region rồi thử lại.";
pub const NO_PRINTER: &str = "Không có Đúng bố cục: Excel cần một máy in trong Windows để tạo bản này. \
     Hãy bật Print Spooler hoặc thêm Microsoft Print to PDF.";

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
        shell_open(url, None)
    }
}

/// Word, Excel, PowerPoint mà người dùng thấy, khác với bản chạy ẩn để tạo PDF.
struct OfficeExe;

impl OfficeEditor for OfficeExe {
    fn is_installed(&self, app: OfficeApp) -> bool {
        office::is_installed(app)
    }

    fn open(&self, app: OfficeApp, path: &Path) -> std::io::Result<()> {
        // Windows tìm .exe theo App Paths trong registry. Tên file không chứa được dấu nháy nên bọc nháy là đủ.
        shell_open(office::image(app), Some(&format!("\"{}\"", path.display())))
    }

    fn is_open(&self, path: &Path) -> bool {
        // Office cho người khác đọc nhưng không cho ghi, nên mở để ghi sẽ bị từ chối. Mở xong đóng ngay, không ghi gì.
        std::fs::OpenOptions::new().write(true).open(path).is_err_and(|e| is_sharing_violation(&e))
    }
}

/// Luồng `Zone.Identifier` của NTFS: 3 là Internet, 4 là trang bị chặn.
struct ZoneIdentifier;

impl ZoneIdentifier {
    fn stream(path: &Path) -> PathBuf {
        let mut name = path.as_os_str().to_owned();
        name.push(":Zone.Identifier");
        name.into()
    }
}

impl WebMark for ZoneIdentifier {
    fn is_marked(&self, path: &Path) -> bool {
        let Ok(text) = std::fs::read(ZoneIdentifier::stream(path)) else { return false };
        let text = String::from_utf8_lossy(&text);
        text.lines().filter_map(|l| l.trim().strip_prefix("ZoneId=")).any(|zone| zone.parse::<u8>().is_ok_and(|n| n >= 3))
    }

    fn mark(&self, path: &Path) -> std::io::Result<()> {
        std::fs::write(ZoneIdentifier::stream(path), "[ZoneTransfer]\r\nZoneId=3\r\n")
    }
}

/// Mở `file` như khi bấm đúp trong File Explorer, kèm `parameters` khi `file` là app.
fn shell_open(file: &str, parameters: Option<&str>) -> std::io::Result<()> {
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{HSTRING, PCWSTR, w};

    let file = HSTRING::from(file);
    let parameters = parameters.map(HSTRING::from);
    // ShellExecute cần COM kiểu STA, nên chạy ở luồng riêng để không đụng luồng của Tauri.
    let code = std::thread::spawn(move || {
        let parameters = parameters.as_ref().map_or(PCWSTR::null(), |p| PCWSTR(p.as_ptr()));
        // SAFETY: `file` và `parameters` sống tới hết lời gọi; CoUninitialize chỉ chạy khi CoInitializeEx thành công.
        unsafe {
            let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            let r = ShellExecuteW(None, w!("open"), &file, parameters, PCWSTR::null(), SW_SHOWNORMAL);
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

    /// So phần ổ của đường dẫn, ví dụ `C:`.
    fn same_drive(&self, a: &Path, b: &Path) -> bool {
        let drive = |p: &Path| {
            let real = crate::files::nearest_existing(p)?.canonicalize().ok()?;
            real.components().next().map(|c| c.as_os_str().to_owned())
        };
        drive(a).is_some_and(|d| drive(b) == Some(d))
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

/// `%APPDATA%\BokStorage`
struct AppData;

impl ConfigDir for AppData {
    fn config_dir(&self) -> std::io::Result<PathBuf> {
        let appdata = std::env::var_os("APPDATA")
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "không có biến APPDATA"))?;
        Ok(config_in(Path::new(&appdata)))
    }
}

/// Trước ticket 34 app tên là BookStore: lần mở đầu sau khi đổi tên thì chuyển cả thư mục cũ sang. Chưa chuyển được thì
/// dùng tiếp thư mục cũ, để app không quên Thư viện nằm ở đâu.
fn config_in(appdata: &Path) -> PathBuf {
    let (new, old) = (appdata.join("BokStorage"), appdata.join("BookStore"));
    if new.exists() || !old.join("config.json").is_file() || std::fs::rename(&old, &new).is_ok() { new } else { old }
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
    fn doi_ten_app_thi_mang_theo_cai_dat_cu() {
        let dir = tempfile::tempdir().unwrap();
        let (old, new) = (dir.path().join("BookStore"), dir.path().join("BokStorage"));
        assert_eq!(config_in(dir.path()), new);
        // Thư mục trùng tên mà không phải của app thì để yên.
        std::fs::create_dir(&old).unwrap();
        assert_eq!(config_in(dir.path()), new);
        assert!(old.exists() && !new.exists());
        for name in ["config.json", "window.json"] {
            std::fs::write(old.join(name), name).unwrap();
        }
        // Đang có chương trình giữ một file thì chưa chuyển được: dùng tiếp chỗ cũ.
        let held = std::fs::OpenOptions::new().read(true).share_mode(0).open(old.join("window.json")).unwrap();
        assert_eq!(config_in(dir.path()), old);
        drop(held);
        assert_eq!(config_in(dir.path()), new);
        assert!(!old.exists());
        assert_eq!(std::fs::read_to_string(new.join("config.json")).unwrap(), "config.json");
        assert_eq!(config_in(dir.path()), new);
    }

    #[test]
    fn cho_trong_tren_o_dia_doc_duoc_ca_khi_thu_muc_chua_co() {
        let dir = tempfile::tempdir().unwrap();
        let free = Volume.free_bytes(dir.path()).unwrap();
        assert!(free > 0);
        let later = Volume.free_bytes(&dir.path().join("chua-co/BokStorage")).unwrap();
        // Hai lần đọc cách nhau rất ngắn, chỗ trống chỉ lệch chút ít.
        assert!(later.abs_diff(free) < 1 << 30);
        assert!(Volume.same_drive(dir.path(), &dir.path().join("chua-co")));
    }

    #[test]
    fn dau_tai_tu_mang_dat_duoc_va_doc_lai_duoc() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Tải về.docx");
        std::fs::write(&file, "chữ").unwrap();
        assert!(!ZoneIdentifier.is_marked(&file));
        // Zone 0 tới 2 là máy này, mạng nội bộ, trang tin cậy: Office không coi là file từ mạng.
        std::fs::write(ZoneIdentifier::stream(&file), "[ZoneTransfer]\r\nZoneId=1\r\n").unwrap();
        assert!(!ZoneIdentifier.is_marked(&file));
        ZoneIdentifier.mark(&file).unwrap();
        assert!(ZoneIdentifier.is_marked(&file));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "chữ");
    }

    #[test]
    fn file_bi_app_khac_giu_quyen_ghi_thi_la_dang_mo() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.docx");
        assert!(!OfficeExe.is_open(&file), "không có file");
        std::fs::write(&file, "chữ").unwrap();
        assert!(!OfficeExe.is_open(&file));
        // Office cho đọc, không cho ghi: FILE_SHARE_READ.
        let held = std::fs::OpenOptions::new().read(true).write(true).share_mode(1).open(&file).unwrap();
        assert!(OfficeExe.is_open(&file));
        drop(held);
        assert!(!OfficeExe.is_open(&file));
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
