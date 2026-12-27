//! Chỗ mỗi hệ điều hành làm một cách. Mỗi việc là một trait, có phần cài cho Windows và cho Linux.
//! Ngoài thư mục này không dùng `#[cfg(windows)]` và không gọi API riêng của hệ điều hành nào. Xem docs/adr/0003.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

/// Nền cửa sổ mà người dùng đang thấy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Backdrop {
    /// Nền trong trong do hệ điều hành vẽ.
    #[cfg_attr(not(windows), expect(dead_code, reason = "chỉ Windows có"))]
    Mica,
    /// Nền đặc, khi hệ điều hành tắt hiệu ứng trong suốt.
    Solid,
}

pub trait WindowBackdrop: Send + Sync {
    /// Gắn nền cho cửa sổ, gọi một lần lúc mở app.
    fn apply(&self, window: &tauri::WebviewWindow);
    /// Nền đang thấy lúc này. Người dùng đổi cài đặt hệ điều hành thì giá trị đổi theo.
    fn current(&self) -> Backdrop;
}

/// WebView vừa sập ở mức nào.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Crash {
    /// Chỉ trang đang hiện, ví dụ hết RAM. Nạp lại trang là được.
    Page,
    /// Cả WebView. Chỉ còn cách mở lại app.
    #[cfg_attr(not(windows), expect(dead_code, reason = "chỉ Windows có"))]
    Whole,
}

/// WebView hiện giao diện.
pub trait Webview: Send + Sync {
    /// Cờ mở WebView sao cho tốn ít RAM. `separate_gpu`: để đồ họa ở tiến trình riêng, tốn RAM hơn nhưng sập thì tự hồi phục.
    fn args(&self, separate_gpu: bool) -> String;
    /// Gọi `act` ở luồng giao diện mỗi khi WebView sập.
    fn on_crash(&self, window: &tauri::WebviewWindow, act: Box<dyn Fn(Crash) + Send>);
    /// Trình phát của khung web đọc được âm thanh, video thẳng từ `bookdoc://`.
    fn plays_bookdoc(&self) -> bool;
    /// Cửa sổ đang thu nhỏ (`idle`) thì trả bớt RAM cho máy.
    fn set_idle(&self, window: &tauri::WebviewWindow, idle: bool);
}

pub trait ConfigDir: Send + Sync {
    /// Thư mục chứa config.json, nằm ngoài Thư viện.
    fn config_dir(&self) -> std::io::Result<PathBuf>;
}

/// App Office đọc được một loại file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum OfficeApp {
    Word,
    Excel,
    PowerPoint,
}

/// Loại file Office mà app nhận. Không có loại chứa macro theo đuôi (.docm, .xlsm, .pptm).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfficeFormat {
    Docx,
    Doc,
    Xlsx,
    Xls,
    Pptx,
    Ppt,
}

impl OfficeFormat {
    pub fn app(self) -> OfficeApp {
        match self {
            OfficeFormat::Docx | OfficeFormat::Doc => OfficeApp::Word,
            OfficeFormat::Xlsx | OfficeFormat::Xls => OfficeApp::Excel,
            OfficeFormat::Pptx | OfficeFormat::Ppt => OfficeApp::PowerPoint,
        }
    }

    /// Theo đuôi file viết thường. `None` khi không phải file Office mà app nhận.
    pub fn from_extension(ext: &str) -> Option<Self> {
        use OfficeFormat::*;
        [Docx, Doc, Xlsx, Xls, Pptx, Ppt].into_iter().find(|f| f.extension() == ext)
    }

    /// Đuôi file, không có dấu chấm.
    pub fn extension(self) -> &'static str {
        match self {
            OfficeFormat::Docx => "docx",
            OfficeFormat::Doc => "doc",
            OfficeFormat::Xlsx => "xlsx",
            OfficeFormat::Xls => "xls",
            OfficeFormat::Pptx => "pptx",
            OfficeFormat::Ppt => "ppt",
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum OfficeError {
    /// Máy không có app Office cần dùng.
    #[error("máy không có {0:?}")]
    NotInstalled(OfficeApp),
    /// Excel chỉ tạo được PDF khi hệ điều hành có ít nhất một máy in, kể cả máy in ảo.
    #[error("hệ điều hành không có máy in nào")]
    #[cfg_attr(not(windows), allow(dead_code, reason = "chỉ Windows có"))]
    NoPrinter,
    /// Quá giờ. Việc đã dừng, file người dùng đang mở trong Office không bị ảnh hưởng.
    #[error("{0:?} chưa làm xong trong thời gian cho phép")]
    TimedOut(OfficeApp),
    /// Office không mở hoặc không chuyển được file: file hỏng, có password, không có gì để in.
    #[error("{app:?} không chuyển được file: {reason}")]
    Failed { app: OfficeApp, reason: String },
    #[error("lỗi đọc ghi {path}: {source}")]
    Io { path: PathBuf, source: std::io::Error },
}

pub trait OfficePdf: Send + Sync {
    /// Nhờ Office trên máy tạo bản PDF `pdf` từ file `source`, chạy ẩn, mỗi lúc một file.
    ///
    /// Office chỉ thấy một bản chép tạm, đặt cạnh `pdf` và xóa khi xong, nên `source` là File gốc
    /// (không có đuôi, chỉ đọc) hay file đang mở trong Office đều được. Macro không chạy, link ngoài
    /// không cập nhật.
    ///
    /// Hàm chặn luồng gọi: chờ những file xếp hàng trước, rồi tối đa `timeout` cộng khoảng 15 giây dọn dẹp.
    ///
    /// `pdf` phải là đường dẫn tuyệt đối, nằm trong `tmp/` của thư viện; xong thì nơi gọi chuyển nó về chỗ
    /// chính thức. Có lỗi thì không để lại `pdf` dở dang, nhưng app bị tắt ngang thì bản chép tạm còn lại cạnh `pdf`.
    fn export_pdf(
        &self,
        source: &Path,
        format: OfficeFormat,
        pdf: &Path,
        timeout: Duration,
    ) -> Result<(), OfficeError>;

    /// App sắp tắt: dừng file đang chuyển, chờ Office do app mở thoát, tối đa khoảng 15 giây.
    /// Không gọi thì Office ẩn còn chạy tiếp sau khi app tắt.
    fn shutdown(&self);
}

/// Mở file bằng Office cho người dùng sửa (US-40).
pub trait OfficeEditor: Send + Sync {
    /// Máy có app này không.
    fn is_installed(&self, app: OfficeApp) -> bool;
    /// Mở `path` bằng đúng `app`, dù app mặc định của loại file là app khác. Không chờ mở xong.
    fn open(&self, app: OfficeApp, path: &Path) -> std::io::Result<()>;
    /// File có đang mở trong Office không. Office giữ khóa file suốt lúc mở, chỉ nhả vài chục mili giây lúc lưu.
    fn is_open(&self, path: &Path) -> bool;
}

/// Dấu "tải từ mạng" mà hệ điều hành gắn vào file tải về. Office thấy dấu này thì mở ở Protected View và chặn macro.
pub trait WebMark: Send + Sync {
    fn is_marked(&self, path: &Path) -> bool;
    fn mark(&self, path: &Path) -> std::io::Result<()>;
}

pub trait LibraryLock: Send + Sync {
    /// Giữ riêng thư mục Thư viện, để hai bản app không cùng mở. Bỏ giá trị trả về là nhả khóa.
    /// `None` là Thư viện đang được mở ở nơi khác, kể cả ở tài khoản khác trên cùng máy.
    fn try_lock(&self, library_dir: &Path) -> std::io::Result<Option<LibraryLockGuard>>;
    /// Có ai đang giữ khóa không. Chỉ xem, không ghi gì vào thư mục.
    fn is_locked(&self, library_dir: &Path) -> bool;
}

/// Đang giữ khóa Thư viện. App tắt, kể cả tắt đột ngột, thì hệ điều hành tự nhả.
pub type LibraryLockGuard = Box<dyn Send>;

pub trait CloudFolders: Send + Sync {
    /// Các thư mục gốc mà OneDrive đang sync. SQLite nằm trong đó dễ hỏng.
    fn onedrive_roots(&self) -> Vec<PathBuf>;
}

pub trait LinkOpener: Send + Sync {
    /// Mở `url` bằng app mặc định của hệ điều hành. Bên gọi đã kiểm loại địa chỉ.
    fn open(&self, url: &str) -> std::io::Result<()>;
}

pub trait DiskSpace: Send + Sync {
    /// Số byte còn trống mà tài khoản này dùng được trên ổ đĩa chứa `path`.
    fn free_bytes(&self, path: &Path) -> std::io::Result<u64>;
    /// Hai đường dẫn nằm trên cùng một ổ. Đường dẫn chưa có thì tính theo thư mục cha gần nhất. Không biết thì trả `false`.
    fn same_drive(&self, a: &Path, b: &Path) -> bool;
}

#[derive(Debug, thiserror::Error)]
pub enum OcrError {
    /// Hệ điều hành không có bộ đọc chữ cho ngôn ngữ nào của người dùng.
    #[error("hệ điều hành không có bộ đọc chữ trong ảnh")]
    Missing,
    #[error("không đọc được chữ trong ảnh: {0}")]
    Failed(String),
}

/// Đọc chữ trong ảnh, chạy trên máy.
pub trait Ocr: Send + Sync {
    /// `gray` là ảnh xám, mỗi điểm một byte, đủ `width * height` byte. Mỗi dòng chữ một dòng. Hàm chặn luồng gọi.
    fn read(&self, width: u32, height: u32, gray: &[u8]) -> Result<String, OcrError>;
}

/// Cách viết số và ngày của tài khoản này trong hệ điều hành.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Region {
    pub decimal: char,
    pub thousand: char,
    /// Ngày ngắn, theo mã định dạng của Excel, ví dụ `dd/mm/yyyy`.
    pub short_date: String,
}

impl Region {
    /// Kiểu Việt Nam: `1.234,5` và `26/12/2026`.
    pub fn vietnamese() -> Region {
        Region { decimal: ',', thousand: '.', short_date: "dd/mm/yyyy".into() }
    }
}

pub trait RegionFormat: Send + Sync {
    /// Đọc lại mỗi lần gọi, vì người dùng đổi được trong lúc app chạy. Không đọc được thì theo kiểu Việt Nam.
    fn region(&self) -> Region;
}

pub struct Platform {
    pub backdrop: Box<dyn WindowBackdrop>,
    pub webview: std::sync::Arc<dyn Webview>,
    pub config: Box<dyn ConfigDir>,
    pub office: std::sync::Arc<dyn OfficePdf>,
    pub editor: Box<dyn OfficeEditor>,
    pub web: std::sync::Arc<dyn WebMark>,
    pub lock: Box<dyn LibraryLock>,
    pub cloud: Box<dyn CloudFolders>,
    pub disk: std::sync::Arc<dyn DiskSpace>,
    pub links: Box<dyn LinkOpener>,
    pub region: std::sync::Arc<dyn RegionFormat>,
    pub ocr: Box<dyn Ocr>,
}

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as system;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux as system;

#[cfg(not(any(windows, target_os = "linux")))]
compile_error!("Chỉ có phần cài cho Windows và Linux. Thêm macOS thì viết thêm trong platform/.");

/// Phần cài của hệ điều hành đang chạy. Gọi một lần, ngay đầu chương trình.
pub fn current() -> Platform {
    system::platform()
}

/// Chữ trong câu báo mà mỗi hệ điều hành một khác: tên app Office, tên hệ điều hành, cách sửa khi thiếu thứ gì.
pub use system::{NO_PRINTER, OCR_MISSING, SYSTEM, app_name};
