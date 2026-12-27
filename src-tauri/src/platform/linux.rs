//! Phần cài cho Linux: WebKitGTK, LibreOffice, Tesseract, các thư mục theo chuẩn XDG.

mod ocr;
mod office;
mod webview;

use std::ffi::{OsStr, OsString};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::{
    Backdrop, CloudFolders, ConfigDir, DiskSpace, LibraryLock, LibraryLockGuard, LinkOpener, OfficeApp, Platform, Region,
    RegionFormat, WebMark, WindowBackdrop,
};

pub fn platform() -> Platform {
    webview::prepare();
    Platform {
        backdrop: Box::new(Opaque),
        webview: std::sync::Arc::new(webview::WebKitGtk),
        config: Box::new(XdgConfig),
        office: std::sync::Arc::new(office::LibreOffice::default()),
        editor: Box::new(office::Soffice),
        web: std::sync::Arc::new(NoWebMark),
        lock: Box::new(FileLock),
        cloud: Box::new(OneDriveClient),
        disk: std::sync::Arc::new(Volume),
        links: Box::new(XdgOpen),
        region: std::sync::Arc::new(Locale),
        ocr: Box::new(ocr::Tesseract),
    }
}

/// Ba loại file Office đều do LibreOffice mở.
pub fn app_name(_: OfficeApp) -> &'static str {
    "LibreOffice"
}

pub const SYSTEM: &str = "Linux";
pub const OCR_MISSING: &str =
    "Máy này chưa có bộ đọc chữ trong ảnh. Hãy cài gói tesseract-ocr và tesseract-ocr-vie rồi thử lại.";
/// Chỉ Excel trên Windows mới cần máy in.
pub const NO_PRINTER: &str = "Không có Đúng bố cục: máy này không có máy in nào.";

/// Lệnh gọi chương trình có sẵn trên máy. Bản AppImage đặt biến môi trường trỏ vào thư viện của riêng nó, chương trình
/// ngoài mà theo các biến đó thì nạp nhầm thư viện và không chạy, nên gỡ phần của AppImage ra.
fn command(program: impl AsRef<OsStr>) -> Command {
    let mut cmd = Command::new(program);
    if let Some(appdir) = std::env::var_os("APPDIR").filter(|dir| !dir.is_empty()) {
        for (name, value) in std::env::vars_os() {
            match outside(&value, Path::new(&appdir)) {
                Some(rest) if rest.is_empty() => cmd.env_remove(name),
                Some(rest) => cmd.env(name, rest),
                None => continue,
            };
        }
    }
    cmd
}

/// Danh sách đường dẫn `value` bỏ những chỗ nằm trong `appdir`. `None` là không có chỗ nào như vậy.
fn outside(value: &OsStr, appdir: &Path) -> Option<OsString> {
    let all: Vec<PathBuf> = std::env::split_paths(value).collect();
    let rest: Vec<&PathBuf> = all.iter().filter(|p| !p.starts_with(appdir)).collect();
    if rest.len() == all.len() { None } else { std::env::join_paths(rest).ok() }
}

/// Chữ chương trình in ra. `None` khi không có chương trình, hay nó báo lỗi.
fn output_of(cmd: &mut Command) -> Option<String> {
    let out = cmd.stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Chạy chương trình mà không chờ. Một luồng nhỏ chờ nó thoát, để không để lại tiến trình zombie.
fn launch(cmd: &mut Command) -> std::io::Result<()> {
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// File chạy được tên `name` trong PATH.
fn in_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join(name)).find(|p| p.is_file())
}

/// Linux không có nền trong như Mica, nên giao diện vẽ nền đặc.
struct Opaque;

impl WindowBackdrop for Opaque {
    fn apply(&self, _: &tauri::WebviewWindow) {}

    fn current(&self) -> Backdrop {
        Backdrop::Solid
    }
}

/// `$XDG_CONFIG_HOME/BokStorage`, thường là `~/.config/BokStorage`.
struct XdgConfig;

impl ConfigDir for XdgConfig {
    fn config_dir(&self) -> std::io::Result<PathBuf> {
        // Chuẩn XDG: đường dẫn tương đối thì bỏ qua.
        let set = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|p| p.is_absolute());
        let config = set.or_else(|| Some(std::env::home_dir()?.join(".config")));
        let config = config.ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "không có biến HOME"))?;
        Ok(config.join("BokStorage"))
    }
}

/// Trình duyệt trên Linux không gắn dấu nào mà LibreOffice hiểu. LibreOffice tự chặn macro không ký ở mọi file.
struct NoWebMark;

impl WebMark for NoWebMark {
    fn is_marked(&self, _: &Path) -> bool {
        false
    }

    fn mark(&self, _: &Path) -> std::io::Result<()> {
        Ok(())
    }
}

/// Khóa `flock` trên `library.lock`. App tắt, kể cả tắt đột ngột, thì hệ điều hành nhả khóa; file còn lại không sao.
struct FileLock;

const LOCK_FILE: &str = "library.lock";

struct Held {
    file: std::fs::File,
    path: PathBuf,
}

impl Drop for Held {
    fn drop(&mut self) {
        // Xóa lúc còn giữ khóa, nên không xóa nhầm file của app vừa mở sau.
        let _ = std::fs::remove_file(&self.path);
        let _ = self.file.unlock();
    }
}

impl LibraryLock for FileLock {
    fn try_lock(&self, library_dir: &Path) -> std::io::Result<Option<LibraryLockGuard>> {
        let path = library_dir.join(LOCK_FILE);
        loop {
            let file = std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(&path)?;
            match file.try_lock() {
                Ok(()) => {}
                Err(std::fs::TryLockError::WouldBlock) => return Ok(None),
                Err(std::fs::TryLockError::Error(e)) => return Err(e),
            }
            // App kia vừa xóa file này ngay trước khi nhả khóa: khóa trên file đã xóa không giữ được ai, làm lại.
            let mine = file.metadata()?;
            if std::fs::metadata(&path).is_ok_and(|now| (now.dev(), now.ino()) == (mine.dev(), mine.ino())) {
                return Ok(Some(Box::new(Held { file, path })));
            }
        }
    }

    fn is_locked(&self, library_dir: &Path) -> bool {
        std::fs::File::open(library_dir.join(LOCK_FILE))
            .is_ok_and(|file| matches!(file.try_lock_shared(), Err(std::fs::TryLockError::WouldBlock)))
    }
}

/// OneDrive không có app chính thức cho Linux. App `onedrive` thường dùng thì sync `~/OneDrive`, trừ khi người dùng
/// đặt `sync_dir` trong cấu hình của nó.
struct OneDriveClient;

impl CloudFolders for OneDriveClient {
    fn onedrive_roots(&self) -> Vec<PathBuf> {
        let Some(home) = std::env::home_dir() else { return Vec::new() };
        let config = std::fs::read_to_string(home.join(".config/onedrive/config")).unwrap_or_default();
        let chosen = sync_dir(&config, &home);
        [Some(home.join("OneDrive")), chosen].into_iter().flatten().filter(|dir| dir.is_dir()).collect()
    }
}

/// Dòng `sync_dir = "~/OneDrive"` trong cấu hình của app `onedrive`.
fn sync_dir(config: &str, home: &Path) -> Option<PathBuf> {
    let value = config.lines().find_map(|l| l.trim().strip_prefix("sync_dir")?.trim_start().strip_prefix('='))?;
    let dir = value.trim().trim_matches('"');
    match dir.strip_prefix("~/") {
        Some(rest) => Some(home.join(rest)),
        None => Some(PathBuf::from(dir)).filter(|p| p.is_absolute()),
    }
}

struct Volume;

impl DiskSpace for Volume {
    fn free_bytes(&self, path: &Path) -> std::io::Result<u64> {
        // Thư mục chưa có thì hỏi thư mục cha gần nhất đang có.
        let stat = rustix::fs::statvfs(crate::files::nearest_existing(path).unwrap_or(path))?;
        // `f_bavail` đã trừ phần chỉ root dùng được.
        Ok(stat.f_bavail.saturating_mul(stat.f_frsize))
    }

    fn same_drive(&self, a: &Path, b: &Path) -> bool {
        let device = |p: &Path| Some(std::fs::metadata(crate::files::nearest_existing(p)?).ok()?.dev());
        device(a).is_some_and(|d| device(b) == Some(d))
    }
}

/// App mặc định của máy cho từng loại địa chỉ.
struct XdgOpen;

impl LinkOpener for XdgOpen {
    fn open(&self, url: &str) -> std::io::Result<()> {
        launch(command("xdg-open").arg(url))
    }
}

/// Cách viết số và ngày theo locale của tài khoản, hỏi lệnh `locale` có sẵn trên mọi máy dùng glibc.
struct Locale;

impl RegionFormat for Locale {
    fn region(&self) -> Region {
        let asked = output_of(command("locale").args(["-k", "decimal_point", "thousands_sep", "d_fmt"]));
        region_from(&asked.unwrap_or_default())
    }
}

/// Đọc `decimal_point=","`, `thousands_sep="."`, `d_fmt="%d/%m/%Y"`. Locale `C` không có dấu tách hàng nghìn: coi như
/// chưa chọn, dùng kiểu Việt Nam.
fn region_from(text: &str) -> Region {
    let value = |key: &str| {
        text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix('=')).map(|v| v.trim_matches('"'))
    };
    let one = |key: &str| value(key).and_then(|v| v.chars().next());
    let default = Region::vietnamese();
    let (Some(decimal), Some(thousand)) = (one("decimal_point"), one("thousands_sep")) else { return default };
    Region { decimal, thousand, short_date: value("d_fmt").and_then(excel_date).unwrap_or(default.short_date) }
}

/// Đổi mã ngày của `strftime` sang mã của Excel. `None` khi gặp mã không phải ngày, tháng, năm.
fn excel_date(format: &str) -> Option<String> {
    let mut out = String::new();
    let mut chars = format.chars();
    while let Some(c) = chars.next() {
        if c != '%' {
            out.push(c);
            continue;
        }
        // `%-d`, `%Od`: cùng là ngày, chỉ khác cách viết.
        let code = chars.by_ref().find(|c| !matches!(c, '-' | '_' | '0' | 'E' | 'O'))?;
        out.push_str(match code {
            'd' => "dd",
            'e' => "d",
            'm' => "mm",
            'b' | 'h' => "mmm",
            'B' => "mmmm",
            'y' => "yy",
            'Y' => "yyyy",
            'D' => "mm/dd/yy",
            'F' => "yyyy-mm-dd",
            _ => return None,
        });
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn khoa_thu_vien_chi_mot_noi_giu_duoc_va_nha_ra_thi_khong_de_lai_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!FileLock.is_locked(dir.path()));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0, "chỉ xem thì không tạo file");

        let first = FileLock.try_lock(dir.path()).unwrap();
        assert!(first.is_some());
        assert!(FileLock.is_locked(dir.path()));
        assert!(FileLock.try_lock(dir.path()).unwrap().is_none(), "đang có nơi khác giữ");

        drop(first);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        // App bị tắt ngang để lại file mà không ai giữ khóa.
        std::fs::write(dir.path().join(LOCK_FILE), "").unwrap();
        assert!(!FileLock.is_locked(dir.path()));
        assert!(FileLock.try_lock(dir.path()).unwrap().is_some());
    }

    #[test]
    fn cho_trong_tren_o_dia_doc_duoc_ca_khi_thu_muc_chua_co() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Volume.free_bytes(dir.path()).unwrap() > 0);
        assert!(Volume.free_bytes(&dir.path().join("chua-co/BokStorage")).unwrap() > 0);
    }

    #[test]
    fn hai_thu_muc_cung_o_hay_khac_o() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Volume.same_drive(dir.path(), &dir.path().join("chua-co")));
        // /proc luôn là một hệ file riêng.
        assert!(!Volume.same_drive(dir.path(), Path::new("/proc")));
    }

    #[test]
    fn so_va_ngay_theo_locale() {
        let vi = "decimal_point=\",\"\nthousands_sep=\".\"\nd_fmt=\"%d/%m/%Y\"\n";
        assert_eq!(region_from(vi), Region::vietnamese());
        let us = "decimal_point=\".\"\nthousands_sep=\",\"\nd_fmt=\"%m/%d/%Y\"\n";
        assert_eq!(region_from(us), Region { decimal: '.', thousand: ',', short_date: "mm/dd/yyyy".into() });
        let c = "decimal_point=\".\"\nthousands_sep=\"\"\nd_fmt=\"%m/%d/%y\"\n";
        assert_eq!(region_from(c), Region::vietnamese());
        assert_eq!(region_from(""), Region::vietnamese());
        assert_eq!(excel_date("%-d.%-m.%Y").as_deref(), Some("dd.mm.yyyy"));
        assert_eq!(excel_date("%A"), None);
    }

    #[test]
    fn chuong_trinh_ngoai_khong_theo_bien_cua_appimage() {
        let app = Path::new("/tmp/.mount_Bok1");
        let split = |v: &str| outside(OsStr::new(v), app);
        assert_eq!(split("/usr/lib:/opt"), None);
        assert_eq!(split("/tmp/.mount_Bok1/usr/lib"), Some("".into()));
        assert_eq!(split("/tmp/.mount_Bok1/usr/bin:/usr/bin:/bin"), Some("/usr/bin:/bin".into()));
    }

    #[test]
    fn thu_muc_cua_app_onedrive() {
        let home = Path::new("/home/an");
        assert_eq!(sync_dir("# x\nsync_dir = \"~/Mây\"\n", home), Some(home.join("Mây")));
        assert_eq!(sync_dir("sync_dir=\"/data/od\"", home), Some("/data/od".into()));
        assert_eq!(sync_dir("skip_dir = \"a\"", home), None);
    }
}
