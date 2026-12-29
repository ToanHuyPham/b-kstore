//! Nhận lời gọi từ giao diện, kiểm dạng dữ liệu, gọi services, đổi lỗi thành mã và câu báo.

pub mod bookdoc;
mod error;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

use error::ErrorCode;
pub use error::ApiError;

use crate::files;
use crate::platform::{Backdrop, LinkOpener, Ocr, OcrError, OfficeApp, OfficeEditor, OfficeError, OfficePdf, Platform, WindowBackdrop};
use crate::services::backup::BackupStatus;
use crate::services::bookmarks::{Added, Bookmark};
use crate::services::search::SearchPage;
use crate::services::edit::{DraftImage, EditSession, Finished, NoteTarget};
use crate::services::export::Exported;
use crate::services::folder::{self, FolderPlan};
use crate::services::highlights::{AddedHighlight, Color, DocumentHighlights, Highlight};
use crate::services::import::{self as import, Committed, ConvertFailure, Converted, ImportItem, ImportTarget, ItemState};
use crate::services::layout::{Layout, ViewMode};
use crate::services::office_edit::{self, Change, Watcher};
use crate::services::restore::{self, RestoreReport, Snapshot};
use crate::services::strokes::{Anchor, DraftStroke, Pen, Stroke, StrokePlace};
use crate::services::revisions::{OldVersion, Restored};
use crate::services::trash::{Purged, TrashLine};
use crate::services::reader::{self, OpenedDocument, Position};
use crate::services::{
    self, BookDetail, BookInput, BookSummary, Cell, Home, Library, LibrarySession, ReadStatus, Settings, SettingsChange,
    Surroundings, Tag, TagSummary, Theme,
};
use bookdoc::{Found, Original, Resource};

/// Dữ liệu dùng chung của mọi command.
pub struct AppContext {
    backdrop: Box<dyn WindowBackdrop>,
    links: Box<dyn LinkOpener>,
    office: Arc<dyn OfficePdf>,
    editor: Box<dyn OfficeEditor>,
    ocr: Box<dyn Ocr>,
    /// Các bản làm việc đang mở trong Office.
    watcher: Mutex<Watcher>,
    /// Đang backup hay đang khôi phục từ backup. Mỗi lúc chỉ một việc.
    backing_up: AtomicBool,
    /// Thư viện và lúc xem lần cuối đã tới lúc backup chưa.
    backup_checked: Mutex<Option<(PathBuf, Instant)>>,
    /// Lỗi khi hệ điều hành không cho biết thư mục cấu hình.
    session: std::io::Result<Mutex<LibrarySession>>,
}

impl AppContext {
    pub fn new(platform: Platform) -> Self {
        let Platform { backdrop, webview: _, config, office, editor, web, lock, cloud, disk, links, region, ocr } = platform;
        let session = config.config_dir().map(|config_dir| {
            let home_dir = std::env::home_dir();
            Mutex::new(LibrarySession::new(Surroundings { config_dir, home_dir, lock, cloud, disk, region, web }))
        });
        AppContext { backdrop, links, office, editor, ocr, watcher: Mutex::default(), backing_up: AtomicBool::new(false), backup_checked: Mutex::default(), session }
    }

    pub fn apply_backdrop(&self, window: &tauri::WebviewWindow) {
        self.backdrop.apply(window);
    }

    /// Đóng database và nhả khóa Thư viện lúc tắt app.
    pub fn close_library(&self) {
        if let Ok(mut session) = self.session() {
            session.close();
        }
    }

    /// Dừng việc đang nhờ Office làm, để không để lại Office chạy ẩn. Gọi lúc tắt app.
    pub fn close_office(&self) {
        self.office.shutdown();
    }

    /// Nhìn các bản làm việc đang mở trong Office một lượt. Gọi mỗi giây ở luồng riêng.
    pub fn watch_office(&self) -> Vec<DocumentChanged> {
        let Ok(files) = self.with_library(|lib| lib.office_work_files()) else { return Vec::new() };
        let seen = self.watcher().look(&files, |path| self.editor.is_open(path), Instant::now());
        let changed = seen.into_iter().map(|(work, change)| {
            let mut dto = DocumentChanged { document_id: work.document_id, app: work.app, change: "saved", kept_dir: None };
            if change == Change::Closed {
                dto.change = "closed";
                match self.with_library(|lib| lib.end_office_edit(&work.session_id)) {
                    Ok(kept) => dto.kept_dir = kept,
                    // Lần nhìn sau làm lại.
                    Err(e) => eprintln!("Chưa đóng được lần sửa bằng Office: {e:?}"),
                }
            }
            dto
        });
        changed.collect()
    }

    /// Vừa mở Thư viện, hoặc đã qua 60 phút: hôm nay chưa backup được thì backup (US-33). Gọi vài giây một lần ở luồng riêng.
    pub fn backup_if_due(&self, app: &AppHandle) {
        let look = self.with_library(|lib| {
            let every = Duration::from_secs(lib.backup_check_minutes()?.max(1) * 60);
            let mut checked = self.backup_checked.lock().unwrap_or_else(PoisonError::into_inner);
            if checked.as_ref().is_some_and(|(path, at)| path == lib.path() && at.elapsed() < every) {
                return Ok(false);
            }
            *checked = Some((lib.path().to_owned(), Instant::now()));
            lib.backup_due()
        });
        if matches!(look, Ok(true))
            && let Err(e) = start_backup(app)
            // Người dùng vừa bấm Backup ngay: để lần đó chạy, đừng báo là nó hỏng.
            && !matches!(e.code, ErrorCode::BackupRunning)
        {
            eprintln!("Chưa backup được: {}", e.message);
            backup_done(app, Some(e));
        }
    }

    fn watcher(&self) -> MutexGuard<'_, Watcher> {
        self.watcher.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Làm một việc với Thư viện đang mở.
    fn with_library<T>(&self, f: impl FnOnce(&mut Library) -> Result<T, services::Error>) -> Result<T, ApiError> {
        let mut session = self.session()?;
        Ok(f(session.library()?)?)
    }

    /// File cho protocol `bookdoc://`. Không có, hay chưa mở Thư viện nào, thì `None`.
    pub fn find_file(&self, resource: Resource) -> Option<Found> {
        let found = match resource {
            Resource::View(revision_id) => {
                return match self.with_library(|lib| lib.view_html(revision_id)) {
                    Ok(html) => html.map(|h| Found::Bytes("text/html; charset=utf-8", h.into_bytes())),
                    Err(e) => Some(Found::Failed(e)),
                };
            }
            Resource::Attached(revision_id, path) => {
                // Giải nén khi đã nhả khóa, để ảnh lớn không làm đứng các việc khác.
                let image = self.with_library(|lib| lib.attached_image(revision_id, &path)).ok().flatten()?;
                return match image.read() {
                    Ok(found) => found.map(|(mime, bytes)| Found::Bytes(mime, bytes)),
                    Err(e) => Some(Found::Failed(e.into())),
                };
            }
            Resource::Draft(session_id, address) => {
                let image = self.with_library(|lib| lib.draft_image(&session_id.to_string(), &address)).ok().flatten()?;
                return match DraftImage::read(&image) {
                    Ok(found) => found.map(|(mime, bytes)| Found::Bytes(mime, bytes)),
                    Err(e) => Some(Found::Failed(e.into())),
                };
            }
            Resource::Original(revision_id) => {
                self.with_library(|lib| lib.original_file(revision_id)).ok().flatten()
            }
            Resource::Layout(revision_id) => {
                self.with_library(|lib| lib.layout_file(revision_id)).ok().flatten().map(|p| (p, "application/pdf"))
            }
            Resource::ImportLayout(item_id) => self
                .with_library(|lib| Ok(lib.import_layout_file(&item_id.to_string())))
                .ok()
                .flatten()
                .map(|p| (p, "application/pdf")),
            Resource::Cover(book_id) => self.with_library(|lib| lib.cover_file(book_id)).ok().flatten(),
            Resource::Picture(hash) => self.with_library(|lib| lib.picture_file(&hash)).ok().flatten(),
            Resource::Import(item_id) => self.with_library(|lib| Ok(lib.import_file(&item_id.to_string()))).ok().flatten(),
        };
        found.map(|(path, mime)| Original { path, mime: mime.into() }.into())
    }

    /// Đặt sáng hay tối cho cửa sổ: thanh tiêu đề, Mica và `prefers-color-scheme` của WebView2 đổi theo.
    /// Chưa mở Thư viện nào thì theo Windows. Không đặt được thì chỉ lệch màu, app vẫn chạy.
    fn apply_theme(&self, window: &tauri::WebviewWindow) {
        let theme = match self.with_library(|lib| lib.settings()).map(|s| s.theme) {
            Ok(Theme::Light) => Some(tauri::Theme::Light),
            Ok(Theme::Dark) => Some(tauri::Theme::Dark),
            Ok(Theme::System) | Err(_) => None,
        };
        if let Err(e) = window.set_theme(theme) {
            eprintln!("Không đổi được sáng tối của cửa sổ: {e}");
        }
    }

    fn session(&self) -> Result<MutexGuard<'_, LibrarySession>, ApiError> {
        let session = self.session.as_ref().map_err(ApiError::config_dir_unavailable)?;
        // Một command panic giữa chừng không được làm mọi command sau hỏng theo.
        Ok(session.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

#[derive(Debug, Serialize)]
#[serde(tag = "screen", rename_all = "snake_case")]
pub enum AppStateDto {
    Start { suggested_path: Option<PathBuf> },
    Home { library_path: PathBuf },
    LibraryError { library_path: PathBuf, error: ApiError, suggested_path: Option<PathBuf> },
}

impl From<services::AppState> for AppStateDto {
    fn from(s: services::AppState) -> Self {
        match s {
            services::AppState::Start { suggested_path } => AppStateDto::Start { suggested_path },
            services::AppState::Home { library_path } => AppStateDto::Home { library_path },
            services::AppState::LibraryError { library_path, error, suggested_path } => {
                AppStateDto::LibraryError { library_path, error: error.into(), suggested_path }
            }
        }
    }
}

#[derive(Debug, Serialize)]
pub struct PathCheckDto {
    onedrive: bool,
    error: Option<ApiError>,
}

// Các command dưới đây đọc ghi đĩa nên chạy ngoài luồng giao diện: `command(async)`.

/// Màn hình mở ra lúc khởi động: Bắt đầu, lỗi Thư viện hay màn hình chính.
/// Lần gọi đầu tự mở Thư viện đã dùng gần nhất; gọi lại khi đang lỗi là thử mở lại.
#[tauri::command(async)]
pub fn app_state(ctx: State<'_, AppContext>, window: tauri::WebviewWindow) -> Result<AppStateDto, ApiError> {
    let state = ctx.session()?.state()?;
    ctx.apply_theme(&window);
    Ok(state.into())
}

/// Kiểm thư mục định đặt Thư viện mới.
#[tauri::command(async)]
pub fn library_check_path(ctx: State<'_, AppContext>, path: PathBuf) -> Result<PathCheckDto, ApiError> {
    let check = ctx.session()?.check_path(&path);
    Ok(PathCheckDto { onedrive: check.onedrive, error: check.error.map(Into::into) })
}

/// Tạo Thư viện mới rồi mở luôn.
#[tauri::command(async)]
pub fn library_create(
    ctx: State<'_, AppContext>,
    window: tauri::WebviewWindow,
    path: PathBuf,
) -> Result<AppStateDto, ApiError> {
    let state = ctx.session()?.create(&path)?;
    ctx.apply_theme(&window);
    Ok(state.into())
}

/// Mở Thư viện có sẵn và nhớ cho lần sau.
#[tauri::command(async)]
pub fn library_open(
    ctx: State<'_, AppContext>,
    window: tauri::WebviewWindow,
    path: PathBuf,
) -> Result<AppStateDto, ApiError> {
    let state = ctx.session()?.open(&path)?;
    ctx.apply_theme(&window);
    Ok(state.into())
}

/// Hộp thoại chọn thư mục của Windows, mở sẵn ở `start`. `None` là người dùng bấm Hủy.
#[tauri::command(async)]
pub fn folder_pick(window: tauri::WebviewWindow, start: Option<PathBuf>) -> Option<PathBuf> {
    let mut dialog = window.dialog().file().set_parent(&window);
    if let Some(dir) = start.as_deref().and_then(files::nearest_existing) {
        dialog = dialog.set_directory(dir);
    }
    dialog.blocking_pick_folder()?.into_path().ok()
}

/// Nền cửa sổ đang thấy: `mica`, hay `solid` khi Windows tắt Transparency effects.
#[tauri::command]
pub fn window_backdrop(ctx: State<'_, AppContext>) -> Backdrop {
    ctx.backdrop.current()
}

// Sách, Mục, Nhãn (US-04 tới US-08). Tên tham số giữ snake_case như spec.

/// Màn hình chính: Tài liệu để Đọc tiếp.
#[tauri::command(async)]
pub fn home_get(ctx: State<'_, AppContext>) -> Result<Home, ApiError> {
    ctx.with_library(|lib| lib.home())
}

/// Danh sách Sách theo cách xếp đã lưu; `tag_id` để lọc theo Nhãn.
#[tauri::command(async, rename_all = "snake_case")]
pub fn books_list(ctx: State<'_, AppContext>, tag_id: Option<i64>) -> Result<Vec<BookSummary>, ApiError> {
    ctx.with_library(|lib| lib.books(tag_id))
}

/// Thông tin Sách và Mục lục.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_get(ctx: State<'_, AppContext>, book_id: i64) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.book(book_id))
}

/// Tạo Sách kèm Mục "Nội dung". Gửi lại cùng `request_id` thì nhận lại Sách vừa tạo.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_create(
    ctx: State<'_, AppContext>,
    request_id: String,
    title: String,
    description: String,
    tags: Vec<String>,
) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.create_book(&request_id, &BookInput { title, description, tags }))
}

/// Sửa tên, mô tả và toàn bộ Nhãn của Sách.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_update(
    ctx: State<'_, AppContext>,
    book_id: i64,
    title: String,
    description: String,
    tags: Vec<String>,
) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.update_book(book_id, &BookInput { title, description, tags }))
}

/// Đặt ảnh bìa từ file `path`, hoặc bỏ ảnh bìa khi `path` là `null`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_set_cover(ctx: State<'_, AppContext>, book_id: i64, path: Option<PathBuf>) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.set_cover(book_id, path.as_deref()))
}

/// Hộp thoại chọn ảnh bìa của Windows, chỉ hiện PNG, JPG, WEBP. `None` là người dùng bấm Hủy.
#[tauri::command(async)]
pub fn cover_pick(window: tauri::WebviewWindow) -> Option<PathBuf> {
    let dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("Ảnh PNG, JPG, WEBP", &["png", "jpg", "jpeg", "webp"]);
    dialog.blocking_pick_file()?.into_path().ok()
}

/// Mọi Nhãn kèm số Sách.
#[tauri::command(async)]
pub fn tags_list(ctx: State<'_, AppContext>) -> Result<Vec<TagSummary>, ApiError> {
    ctx.with_library(|lib| lib.tags())
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn tag_rename(ctx: State<'_, AppContext>, tag_id: i64, name: String) -> Result<Tag, ApiError> {
    ctx.with_library(|lib| lib.rename_tag(tag_id, &name))
}

/// Xóa Nhãn: chỉ gỡ khỏi các Sách, không qua Thùng rác.
#[tauri::command(async, rename_all = "snake_case")]
pub fn tag_delete(ctx: State<'_, AppContext>, tag_id: i64) -> Result<(), ApiError> {
    ctx.with_library(|lib| lib.delete_tag(tag_id))
}

/// Thêm Mục vào cuối Sách.
#[tauri::command(async, rename_all = "snake_case")]
pub fn section_create(ctx: State<'_, AppContext>, book_id: i64, title: String) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.create_section(book_id, &title))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn section_rename(ctx: State<'_, AppContext>, section_id: i64, title: String) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.rename_section(section_id, &title))
}

/// Lưu thứ tự Mục: `section_ids` là mọi Mục của Sách theo thứ tự mới.
#[tauri::command(async, rename_all = "snake_case")]
pub fn sections_reorder(
    ctx: State<'_, AppContext>,
    book_id: i64,
    section_ids: Vec<i64>,
) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.reorder_sections(book_id, &section_ids))
}

/// Mục và các Tài liệu trong đó vào Thùng rác. Không xóa được Mục cuối cùng của Sách. Trả về dòng Thùng rác, để Khôi phục ngay.
#[tauri::command(async, rename_all = "snake_case")]
pub fn section_delete(ctx: State<'_, AppContext>, section_id: i64) -> Result<i64, ApiError> {
    ctx.with_library(|lib| lib.delete_section(section_id))
}

/// Sách và mọi thứ bên trong vào Thùng rác. Trả về dòng Thùng rác, để Khôi phục ngay.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_delete(ctx: State<'_, AppContext>, book_id: i64) -> Result<i64, ApiError> {
    ctx.with_library(|lib| lib.delete_book(book_id))
}

/// Một hay nhiều Tài liệu vào Thùng rác trong một lượt. Trả về dòng Thùng rác, để Khôi phục ngay.
#[tauri::command(async, rename_all = "snake_case")]
pub fn documents_delete(ctx: State<'_, AppContext>, document_ids: Vec<i64>) -> Result<i64, ApiError> {
    ctx.with_library(|lib| lib.delete_documents(&document_ids))
}

/// Đổi tên Tài liệu. File gốc và tên file không đổi.
#[tauri::command(async, rename_all = "snake_case")]
pub fn document_rename(ctx: State<'_, AppContext>, document_id: i64, title: String) -> Result<BookDetail, ApiError> {
    ctx.with_library(|lib| lib.rename_document(document_id, &title))
}

/// Đưa các Tài liệu, theo đúng thứ tự gửi lên, vào một Mục: trước `before_id`, hoặc cuối Mục khi không có.
#[tauri::command(async, rename_all = "snake_case")]
pub fn documents_move(ctx: State<'_, AppContext>, document_ids: Vec<i64>, section_id: i64, before_id: Option<i64>) -> Result<(), ApiError> {
    ctx.with_library(|lib| lib.move_documents(&document_ids, section_id, before_id))
}

#[tauri::command(async)]
pub fn settings_get(ctx: State<'_, AppContext>) -> Result<Settings, ApiError> {
    ctx.with_library(|lib| lib.settings())
}

/// Đổi những cài đặt có trong `changes`. Key lạ hay giá trị sai thì Tauri báo lỗi, không lưu gì.
#[tauri::command(async)]
pub fn settings_update(
    ctx: State<'_, AppContext>,
    window: tauri::WebviewWindow,
    changes: SettingsChange,
) -> Result<Settings, ApiError> {
    let settings = ctx.with_library(|lib| lib.update_settings(changes))?;
    ctx.apply_theme(&window);
    Ok(settings)
}

// Đọc (US-14 tới US-23).

/// Mở Tài liệu để đọc: thông tin, Chỗ đang đọc, Trước và Tiếp. Trạng thái đọc thành Đang đọc.
/// Có `revision_id` là đọc thử Bản cũ đó: không đổi Trạng thái đọc hay Chỗ đang đọc.
#[tauri::command(async, rename_all = "snake_case")]
pub fn document_open(
    ctx: State<'_, AppContext>,
    document_id: i64,
    revision_id: Option<i64>,
) -> Result<OpenedDocument, ApiError> {
    ctx.with_library(|lib| match revision_id {
        None => lib.open_document(document_id),
        Some(id) => lib.open_old_version(document_id, id),
    })
}

/// Ghi Chỗ đang đọc của bản `revision_id`; bản đó vừa bị thay thì không ghi gì. `finished` là đã ở cuối Tài liệu đủ lâu. Trả về Trạng thái đọc sau khi ghi.
#[tauri::command(async, rename_all = "snake_case")]
pub fn reading_save(
    ctx: State<'_, AppContext>,
    document_id: i64,
    revision_id: i64,
    position: Option<Position>,
    finished: bool,
) -> Result<ReadStatus, ApiError> {
    ctx.with_library(|lib| lib.save_reading(document_id, revision_id, position, finished))
}

/// Đọc một khoảng dòng của một sheet (US-42): từ dòng `from`, đếm từ 0. `sheet` đếm từ 1.
/// Mỗi dòng là danh sách ô có chữ, dạng `[cột, chữ, là số]`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn sheet_rows(
    ctx: State<'_, AppContext>,
    revision_id: i64,
    sheet: u32,
    from: u32,
    count: u32,
) -> Result<Vec<Vec<Cell>>, ApiError> {
    ctx.with_library(|lib| lib.sheet_rows(revision_id, sheet, from, count))
}

/// Đổi Trạng thái đọc bằng tay.
#[tauri::command(async, rename_all = "snake_case")]
pub fn reading_set_status(
    ctx: State<'_, AppContext>,
    document_id: i64,
    status: ReadStatus,
) -> Result<ReadStatus, ApiError> {
    ctx.with_library(|lib| lib.set_read_status(document_id, status))
}

/// Đánh dấu chỗ `position` của bản `revision_id`. Chỗ đó có Bookmark rồi thì trả về Bookmark đó.
#[tauri::command(async, rename_all = "snake_case")]
pub fn bookmark_add(ctx: State<'_, AppContext>, document_id: i64, revision_id: i64, position: Position) -> Result<Added, ApiError> {
    ctx.with_library(|lib| lib.add_bookmark(document_id, revision_id, position))
}

/// Sửa ghi chú của Bookmark. Trả về cả danh sách, như hai command dưới.
#[tauri::command(async, rename_all = "snake_case")]
pub fn bookmark_update(ctx: State<'_, AppContext>, bookmark_id: i64, note: String) -> Result<Vec<Bookmark>, ApiError> {
    ctx.with_library(|lib| lib.set_bookmark_note(bookmark_id, &note))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn bookmark_delete(ctx: State<'_, AppContext>, bookmark_id: i64) -> Result<Vec<Bookmark>, ApiError> {
    ctx.with_library(|lib| lib.delete_bookmark(bookmark_id))
}

/// Hoàn tác lần xóa Bookmark gần nhất.
#[tauri::command(async, rename_all = "snake_case")]
pub fn bookmark_restore(ctx: State<'_, AppContext>, bookmark_id: i64) -> Result<Vec<Bookmark>, ApiError> {
    ctx.with_library(|lib| lib.restore_bookmark(bookmark_id))
}

/// Tô đoạn `quote` ở chỗ `position` của bản `revision_id` (US-48). Tô lại đúng đoạn đó thì chỉ đổi màu.
#[tauri::command(async, rename_all = "snake_case")]
pub fn highlight_add(
    ctx: State<'_, AppContext>,
    document_id: i64,
    revision_id: i64,
    position: Position,
    quote: String,
    color: Color,
) -> Result<AddedHighlight, ApiError> {
    ctx.with_library(|lib| lib.add_highlight(document_id, revision_id, position, &quote, color))
}

/// Đổi màu, đổi ghi chú của Đoạn tô. `null` là giữ nguyên. Trả về cả danh sách, như hai command dưới.
#[tauri::command(async, rename_all = "snake_case")]
pub fn highlight_update(
    ctx: State<'_, AppContext>,
    highlight_id: i64,
    color: Option<Color>,
    note: Option<String>,
) -> Result<Vec<Highlight>, ApiError> {
    ctx.with_library(|lib| lib.update_highlight(highlight_id, color, note.as_deref()))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn highlight_delete(ctx: State<'_, AppContext>, highlight_id: i64) -> Result<Vec<Highlight>, ApiError> {
    ctx.with_library(|lib| lib.delete_highlight(highlight_id))
}

/// Hoàn tác lần bỏ tô gần nhất.
#[tauri::command(async, rename_all = "snake_case")]
pub fn highlight_restore(ctx: State<'_, AppContext>, highlight_id: i64) -> Result<Vec<Highlight>, ApiError> {
    ctx.with_library(|lib| lib.restore_highlight(highlight_id))
}

/// Mọi Đoạn tô trong Sách, theo thứ tự Mục lục.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_highlights(ctx: State<'_, AppContext>, book_id: i64) -> Result<Vec<DocumentHighlights>, ApiError> {
    ctx.with_library(|lib| lib.book_highlights(book_id))
}

// ---------- Nét bút (US-49) ----------

/// Nét bút của Tài liệu, theo thứ tự vẽ.
#[tauri::command(async, rename_all = "snake_case")]
pub fn strokes_list(ctx: State<'_, AppContext>, document_id: i64) -> Result<Vec<Stroke>, ApiError> {
    ctx.with_library(|lib| lib.strokes(document_id))
}

/// Thêm một nét, hay một Ảnh dán khi có `picture`, lên một Trang (`page_no`) hay lên chữ (`anchor`) của bản đang mở. Trả về mã của
/// nó.
#[tauri::command(async, rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)]
pub fn stroke_add(
    ctx: State<'_, AppContext>,
    document_id: i64,
    revision_id: i64,
    page_no: Option<i64>,
    anchor: Option<Anchor>,
    color: Pen,
    points: Vec<i64>,
    picture: Option<String>,
) -> Result<i64, ApiError> {
    let place = StrokePlace { page_no, anchor };
    ctx.with_library(|lib| lib.add_stroke(document_id, revision_id, place, color, &points, picture.as_deref()))
}

/// Tẩy một nét.
#[tauri::command(async, rename_all = "snake_case")]
pub fn stroke_delete(ctx: State<'_, AppContext>, stroke_id: i64) -> Result<(), ApiError> {
    ctx.with_library(|lib| lib.delete_stroke(stroke_id))
}

/// Ảnh vừa cất để dán, `hash` dùng cho `stroke_add`.
#[derive(Serialize)]
pub struct AddedPicture {
    hash: String,
}

/// Cất một ảnh để dán lên Tài liệu (US-54). Ảnh kéo từ File Explorer gửi `{path}`; ảnh dán hay chọn bằng nút thì gửi thẳng byte.
#[tauri::command(async)]
pub fn picture_add(ctx: State<'_, AppContext>, request: tauri::ipc::Request<'_>) -> Result<AddedPicture, ApiError> {
    #[derive(Deserialize)]
    struct FromFile {
        path: PathBuf,
    }
    let hash = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => ctx.with_library(|lib| lib.add_picture(bytes))?,
        tauri::ipc::InvokeBody::Json(value) => {
            let from: FromFile = serde_json::from_value(value.clone()).map_err(|_| services::Error::FileEmpty)?;
            let max = ctx.with_library(|lib| lib.picture_limit())?;
            let bytes = services::edit::read_image(&from.path, max)?;
            ctx.with_library(|lib| lib.add_picture(&bytes))?
        }
    };
    Ok(AddedPicture { hash })
}

// ---------- Đọc chữ trong ảnh (US-50) ----------

/// Các Trang chỉ có ảnh mà chưa đọc chữ.
#[tauri::command(async, rename_all = "snake_case")]
pub fn ocr_pending(ctx: State<'_, AppContext>, document_id: i64, revision_id: i64) -> Result<Vec<i64>, ApiError> {
    ctx.with_library(|lib| lib.ocr_pending(document_id, revision_id))
}

/// Đọc chữ của một Trang rồi ghi vào Thư viện. Nội dung gửi sang là ảnh xám, mỗi điểm một byte; các số còn lại nằm
/// trong header. Lúc đọc chữ không giữ khóa Thư viện, nên vẫn đọc và bấm chỗ khác được.
#[tauri::command(async)]
pub fn ocr_page(ctx: State<'_, AppContext>, request: tauri::ipc::Request<'_>) -> Result<(), ApiError> {
    let number = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()?.parse::<i64>().ok());
    let numbers = ["x-document-id", "x-revision-id", "x-page-no", "x-width", "x-height"].map(number);
    let ([Some(document_id), Some(revision_id), Some(page_no), Some(width), Some(height)], tauri::ipc::InvokeBody::Raw(gray)) =
        (numbers, request.body())
    else {
        return Err(services::Error::PositionInvalid.into());
    };
    let side = 1..=MAX_OCR_SIDE;
    if !side.contains(&width) || !side.contains(&height) || gray.len() as i64 != width * height {
        return Err(services::Error::PositionInvalid.into());
    }
    let text = ctx.ocr.read(width as u32, height as u32, gray).map_err(|e| match e {
        OcrError::Missing => services::Error::OcrMissing,
        OcrError::Failed(reason) => services::Error::OcrFailed(reason),
    })?;
    ctx.with_library(|lib| lib.add_ocr_text(document_id, revision_id, page_no, &text))
}

/// Tìm theo tên và nội dung (US-24). `cursor` là `next_cursor` của lượt trước.
#[tauri::command(async, rename_all = "snake_case")]
pub fn search(ctx: State<'_, AppContext>, q: String, limit: usize, cursor: Option<usize>) -> Result<SearchPage, ApiError> {
    ctx.with_library(|lib| lib.search(&q, limit, cursor.unwrap_or(0)))
}

/// Đổi giữa Dễ đọc và Đúng bố cục, nhớ cho từng Tài liệu.
#[tauri::command(async, rename_all = "snake_case")]
pub fn reading_set_view(ctx: State<'_, AppContext>, document_id: i64, mode: ViewMode) -> Result<(), ApiError> {
    ctx.with_library(|lib| lib.set_view_mode(document_id, mode))
}

/// Mở link người dùng vừa bấm trong Tài liệu bằng trình duyệt hay app mail của Windows.
#[tauri::command(async)]
pub fn link_open(ctx: State<'_, AppContext>, url: String) -> Result<(), ApiError> {
    let url = reader::check_link(&url)?;
    ctx.links.open(&url).map_err(|e| ApiError::link_failed(&e))
}

// Thêm file (US-09 tới US-13). Giao diện gửi từng file một, để hiện tiến độ và dừng được giữa hai file.

/// Một file sau `import_begin`: `ready`, `duplicate` (kèm chỗ đã có) hay `rejected` (kèm lỗi).
#[derive(Debug, Serialize)]
pub struct ImportItemDto {
    item_id: Option<String>,
    file_name: String,
    kind: Option<import::Kind>,
    state: &'static str,
    /// File trùng: chỗ của một Tài liệu đang dùng có cùng nội dung.
    found_in: Option<FoundInDto>,
    /// File trùng chỉ còn trong Thùng rác, khôi phục được bằng `trash_restore`.
    in_trash: Option<InTrashDto>,
    error: Option<ApiError>,
}

#[derive(Debug, Serialize)]
pub struct FoundInDto {
    book: String,
    section: String,
}

#[derive(Debug, Serialize)]
pub struct InTrashDto {
    trash_id: i64,
    /// Tài liệu trong Thùng rác. Trống khi file là Bản cũ của Tài liệu `old_version_of` đang dùng.
    document_id: Option<i64>,
    old_version_of: Option<String>,
}

impl From<ImportItem> for ImportItemDto {
    fn from(i: ImportItem) -> Self {
        let mut dto = ImportItemDto {
            item_id: i.item_id,
            file_name: i.file_name,
            kind: i.kind,
            state: "ready",
            found_in: None,
            in_trash: None,
            error: None,
        };
        match i.state {
            ItemState::Ready => {}
            ItemState::Duplicate { found_in } => {
                dto.state = "duplicate";
                dto.found_in = Some(FoundInDto { book: found_in.book, section: found_in.section });
            }
            ItemState::InTrash(copy) => {
                dto.state = "duplicate";
                dto.in_trash = copy.map(|c| InTrashDto {
                    trash_id: c.trash_id,
                    document_id: c.document_id,
                    old_version_of: c.document_id.is_none().then_some(c.title),
                });
            }
            ItemState::Rejected(e) => {
                dto.state = "rejected";
                dto.error = Some(e.into());
            }
        }
        dto
    }
}

#[derive(Debug, Serialize)]
pub struct ImportBeginDto {
    items: Vec<ImportItemDto>,
}

/// Xem một thư mục có những file nào thêm được, để thêm cả thư mục. `None` là `path` không phải thư mục.
#[tauri::command(async)]
pub fn folder_scan(ctx: State<'_, AppContext>, path: PathBuf) -> Result<Option<FolderPlan>, ApiError> {
    let library = ctx.with_library(|lib| Ok(lib.path().to_owned()))?;
    Ok(folder::scan(&path, &library)?)
}

/// Kiểm và nhận file vào một Mục. Phần chép file vào `tmp/` chạy khi đã nhả khóa Thư viện,
/// nên trong lúc đó vẫn đọc và bấm chỗ khác được.
#[tauri::command(async, rename_all = "snake_case")]
pub fn import_begin(ctx: State<'_, AppContext>, target: ImportTarget, paths: Vec<PathBuf>) -> Result<ImportBeginDto, ApiError> {
    let plan = ctx.with_library(|lib| lib.import_plan(target, paths.len()))?;
    let staged = paths.iter().map(|p| import::stage(&plan, p)).collect();
    let items = ctx.with_library(|lib| lib.import_accept(plan, staged))?;
    Ok(ImportBeginDto { items: items.into_iter().map(Into::into).collect() })
}

/// Kết quả của `import_layout`.
#[derive(Debug, Serialize)]
pub struct ImportLayoutDto {
    /// Đã có bản PDF, đọc được ở `bookdoc://import/{item_id}/layout`.
    ready: bool,
    /// Vì sao không có Đúng bố cục, để ghi dưới tên file. File vẫn thêm được.
    note: Option<String>,
}

impl From<Layout> for ImportLayoutDto {
    fn from(l: Layout) -> Self {
        let note = match l {
            Layout::Ready | Layout::NotNeeded => None,
            Layout::NotInstalled(app) => {
                Some(format!("Không có Đúng bố cục vì máy này không có {}.", error::app_name(app)))
            }
            Layout::NoPrinter => Some(
                "Không có Đúng bố cục: Excel cần một máy in trong Windows để tạo bản này. \
                 Hãy bật Print Spooler hoặc thêm Microsoft Print to PDF."
                    .into(),
            ),
            Layout::Failed(app) => {
                Some(format!("Không có Đúng bố cục: {} không chuyển được file này.", error::app_name(app)))
            }
        };
        ImportLayoutDto { ready: l == Layout::Ready, note }
    }
}

/// Nhờ Office trên máy tạo bản PDF của một file đã nhận. Mỗi lúc một file, tối đa 60 giây.
/// .doc, .pptx, .ppt mà không tạo được thì file bị bỏ và lỗi trả về là lý do.
#[tauri::command(rename_all = "snake_case")]
pub async fn import_layout(ctx: State<'_, AppContext>, item_id: String) -> Result<ImportLayoutDto, ApiError> {
    let Some(plan) = ctx.with_library(|lib| lib.layout_plan(&item_id))? else {
        return Ok(Layout::NotNeeded.into());
    };
    let (office, work) = (Arc::clone(&ctx.office), plan.clone());
    let made = tauri::async_runtime::spawn_blocking(move || work.make(&*office)).await;
    let made = made.unwrap_or_else(|e| Err(OfficeError::Failed { app: plan.app(), reason: e.to_string() }));
    Ok(ctx.with_library(|lib| lib.layout_accept(&plan, made))?.into())
}

/// Ghi một file đã nhận. `converted` là số Trang và chữ của PDF do pdf.js đọc, hoặc HTML của .docx do mammoth.js đổi;
/// `failure` là không mở được file (có password, hỏng), lúc đó file bị bỏ và lỗi trả về là lý do.
#[tauri::command(async, rename_all = "snake_case")]
pub fn import_commit(
    ctx: State<'_, AppContext>,
    item_id: String,
    allow_duplicate: bool,
    converted: Option<Converted>,
    failure: Option<ConvertFailure>,
) -> Result<Committed, ApiError> {
    ctx.with_library(|lib| lib.import_commit(&item_id, allow_duplicate, converted.as_ref(), failure))
}

/// Dừng: bỏ các file đã nhận mà chưa ghi.
#[tauri::command(async, rename_all = "snake_case")]
pub fn import_cancel(ctx: State<'_, AppContext>, item_ids: Vec<String>) -> Result<(), ApiError> {
    ctx.with_library(|lib| {
        lib.import_cancel(&item_ids);
        Ok(())
    })
}

/// Hộp thoại chọn file của Windows, chỉ hiện các loại app đọc được. `multiple` là chọn được nhiều file;
/// Thay file thì chỉ chọn một.
/// Bấm Hủy thì trả về danh sách trống.
#[tauri::command(async, rename_all = "snake_case")]
pub fn import_pick(window: tauri::WebviewWindow, multiple: bool) -> Vec<PathBuf> {
    let dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("File BokStorage đọc được", import::ACCEPTED_EXTENSIONS);
    let picked = if multiple {
        dialog.blocking_pick_files().unwrap_or_default()
    } else {
        dialog.blocking_pick_file().into_iter().collect()
    };
    picked.into_iter().filter_map(|f| f.into_path().ok()).collect()
}

// Lấy ra (US-31, US-32). Chép khi đã nhả khóa Thư viện, để file lớn không làm đứng các việc khác.

/// Hộp lưu file của Windows, điền sẵn tên file lúc thêm vào. `None` là người dùng bấm Hủy.
#[tauri::command(async, rename_all = "snake_case")]
pub fn document_save_pick(
    ctx: State<'_, AppContext>,
    window: tauri::WebviewWindow,
    document_id: i64,
) -> Result<Option<PathBuf>, ApiError> {
    let name = ctx.with_library(|lib| lib.original_name(document_id))?;
    let mut dialog = window.dialog().file().set_parent(&window).set_file_name(&name);
    if let Some((_, ext)) = name.rsplit_once('.') {
        // Có loại file thì Windows tự thêm lại đuôi khi người dùng xóa mất.
        dialog = dialog.add_filter(format!("File .{ext}"), &[ext]);
    }
    Ok(dialog.blocking_save_file().and_then(|f| f.into_path().ok()))
}

/// Chép File gốc của bản đang dùng thành file `path`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn document_save_original(ctx: State<'_, AppContext>, document_id: i64, path: PathBuf) -> Result<(), ApiError> {
    let plan = ctx.with_library(|lib| lib.save_plan(document_id))?;
    Ok(plan.run(&path)?)
}

/// Tiến độ của một việc dài, gửi qua event `job:progress`. `job` là `export`, `backup` hoặc `restore`.
#[derive(Debug, Clone, Serialize)]
struct JobProgress {
    job: &'static str,
    done: usize,
    total: usize,
}

fn report_progress(app: &AppHandle, job: &'static str, done: usize, total: usize) {
    if let Err(e) = app.emit("job:progress", JobProgress { job, done, total }) {
        eprintln!("Không báo được tiến độ: {e}");
    }
}

/// Xuất sách thành một folder mới trong `folder`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn book_export(
    ctx: State<'_, AppContext>,
    app: AppHandle,
    book_id: i64,
    folder: PathBuf,
) -> Result<Exported, ApiError> {
    let plan = ctx.with_library(|lib| lib.export_plan(book_id))?;
    Ok(plan.run(&folder, |done, total| report_progress(&app, "export", done, total))?)
}

// Backup (US-33 tới US-35).

/// Giữ quyền backup hay khôi phục. Bỏ giá trị này là xong việc, kể cả khi panic giữa chừng.
struct BackupTurn(AppHandle);

impl BackupTurn {
    fn take(app: &AppHandle) -> Result<Self, ApiError> {
        if app.state::<AppContext>().backing_up.swap(true, Ordering::AcqRel) {
            return Err(services::Error::BackupRunning.into());
        }
        Ok(BackupTurn(app.clone()))
    }
}

impl Drop for BackupTurn {
    fn drop(&mut self) {
        self.0.state::<AppContext>().backing_up.store(false, Ordering::Release);
    }
}

/// Backup ở luồng riêng. Kiểm xong thư mục backup là trả về; xong hẳn thì gửi event `backup:done`.
fn start_backup(app: &AppHandle) -> Result<(), ApiError> {
    let turn = BackupTurn::take(app)?;
    let plan = app.state::<AppContext>().with_library(|lib| lib.begin_backup())?;
    std::thread::spawn(move || {
        let app = turn.0.clone();
        let result = plan.run(|done, total| report_progress(&app, "backup", done, total));
        if let Err(e) = app.state::<AppContext>().with_library(|lib| lib.end_backup(&plan, &result)) {
            eprintln!("Chưa ghi được kết quả backup: {e:?}");
        }
        drop(turn);
        backup_done(&app, result.err().map(Into::into));
    });
    Ok(())
}

/// Báo giao diện đọc lại tình trạng backup.
fn backup_done(app: &AppHandle, error: Option<ApiError>) {
    if let Err(e) = app.emit("backup:done", error) {
        eprintln!("Không báo được cho giao diện: {e}");
    }
}

/// Backup ngay. Trả về lúc vừa bắt đầu; xong thì có event `backup:done`.
#[tauri::command(async)]
pub fn backup_run(app: AppHandle) -> Result<(), ApiError> {
    start_backup(&app)
}

/// Thư mục backup, lần gần nhất, lần thành công cuối và có cần cảnh báo không.
#[tauri::command(async)]
pub fn backup_status(ctx: State<'_, AppContext>) -> Result<BackupStatus, ApiError> {
    ctx.with_library(|lib| lib.backup_status())
}

/// Các bản trong thư mục backup `folder`, mới nhất đứng đầu. Không cần đang mở Thư viện nào.
#[tauri::command(async)]
pub fn backup_snapshots(folder: PathBuf) -> Result<Vec<Snapshot>, ApiError> {
    Ok(restore::snapshots(&folder)?)
}

/// Kết quả `backup_restore`.
#[derive(Debug, Serialize)]
pub struct BackupRestoreDto {
    state: AppStateDto,
    #[serde(flatten)]
    report: RestoreReport,
}

/// Dựng Thư viện từ bản `snapshot` ở thư mục trống `path`, rồi mở nó. Thư viện đang dùng vẫn nằm nguyên chỗ cũ.
#[tauri::command(async)]
pub fn backup_restore(
    app: AppHandle,
    ctx: State<'_, AppContext>,
    window: tauri::WebviewWindow,
    snapshot: PathBuf,
    path: PathBuf,
) -> Result<BackupRestoreDto, ApiError> {
    let _turn = BackupTurn::take(&app)?;
    let disk = {
        let mut session = ctx.session()?;
        // Đổi Thư viện thì app thôi trông file đang mở trong Office, bản lưu sau đó sẽ không về Sách.
        if let Ok(lib) = session.library()
            && let Some(work) = lib.office_work_files()?.first()
        {
            return Err(services::Error::DocumentEditing(Some(work.app)).into());
        }
        session.disk()
    };
    let report = restore::restore(&snapshot, &path, &*disk, |done, total| report_progress(&app, "restore", done, total))?;
    let state = ctx.session()?.open_restored(&path)?;
    ctx.apply_theme(&window);
    Ok(BackupRestoreDto { state: state.into(), report })
}

// Viết và sửa (US-37 tới US-39).

/// Viết mới: Bài viết trống (hay Sơ đồ trống khi `diagram`) ở cuối một Mục, hoặc ngay sau một Tài liệu, và lần sửa đầu tiên của nó.
#[tauri::command(async, rename_all = "snake_case")]
pub fn note_create(ctx: State<'_, AppContext>, target: NoteTarget, diagram: Option<bool>) -> Result<EditSession, ApiError> {
    ctx.with_library(|lib| if diagram == Some(true) { lib.create_diagram(target) } else { lib.create_note(target) })
}

/// Sửa Bài viết, .md, .txt trong app. Còn bản nháp của lần viết dở thì mở lại bản nháp đó.
/// Word, Excel, PowerPoint thì mở bản làm việc bằng app Office của nó (US-40); đang sửa dở thì mở lại đúng bản đó.
#[tauri::command(async, rename_all = "snake_case")]
pub fn edit_begin(ctx: State<'_, AppContext>, document_id: i64) -> Result<EditBegun, ApiError> {
    let Some(app) = ctx.with_library(|lib| lib.office_app(document_id))? else {
        return Ok(EditBegun::App(Box::new(ctx.with_library(|lib| lib.begin_edit(document_id))?)));
    };
    if !ctx.editor.is_installed(app) {
        return Err(services::Error::OfficeMissing(app).into());
    }
    let work = ctx.with_library(|lib| lib.begin_office_edit(document_id))?;
    // Mở không được thì không báo `opening`: vài giây sau `watch_office` thấy file không mở và tự đóng lần sửa.
    ctx.editor.open(app, &work.path).map_err(|e| {
        eprintln!("Không mở được {app:?}: {e}");
        services::Error::OfficeNotOpened(app)
    })?;
    ctx.watcher().opening(&work.session_id, Instant::now());
    Ok(EditBegun::Office { app, session_id: work.session_id })
}

/// Kết quả `edit_begin`: khung soạn trong app, hoặc app Office vừa mở.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum EditBegun {
    App(Box<EditSession>),
    Office { app: OfficeApp, session_id: String },
}

/// Nội dung event `document:changed`.
#[derive(Debug, Clone, Serialize)]
pub struct DocumentChanged {
    document_id: i64,
    app: OfficeApp,
    /// `saved`: có bản vừa lưu, giao diện gọi `office_take`; báo lại mỗi giây tới khi lấy. `closed`: hết lần sửa.
    change: &'static str,
    /// Thư mục có file người dùng lưu thành tên khác ngay trong `drafts/`, được giữ lại.
    kept_dir: Option<PathBuf>,
}

/// Máy có Word, Excel, PowerPoint không.
#[derive(Debug, Serialize)]
pub struct OfficeStatus {
    word: bool,
    excel: bool,
    powerpoint: bool,
}

#[tauri::command(async)]
pub fn office_status(ctx: State<'_, AppContext>) -> OfficeStatus {
    let has = |app| ctx.editor.is_installed(app);
    OfficeStatus { word: has(OfficeApp::Word), excel: has(OfficeApp::Excel), powerpoint: has(OfficeApp::PowerPoint) }
}

/// Lấy bản vừa lưu trong Office: kiểm và chép vào `tmp/` như `import_begin`, rồi giao diện đi tiếp bằng
/// `import_layout` và `import_commit`. `null` là file đang bị giữ, lần báo sau thử lại.
#[tauri::command(async, rename_all = "snake_case")]
pub fn office_take(ctx: State<'_, AppContext>, document_id: i64) -> Result<Option<ImportItemDto>, ApiError> {
    let (work, plan) = ctx.with_library(|lib| lib.office_take_plan(document_id))?;
    let staged = import::stage(&plan, &work.path);
    let item = ctx.with_library(|lib| lib.import_accept(plan, vec![staged]))?.pop();
    let item = item.filter(|i| !office_edit::is_passing(&i.state));
    if item.is_some() {
        ctx.watcher().tried(&work.session_id);
    }
    Ok(item.map(Into::into))
}

#[derive(Debug, Serialize)]
pub struct SavedDraft {
    saved_at: String,
}

/// Ghi bản nháp. `body` là `null` khi chữ đang giống hệt bản trước.
#[tauri::command(async, rename_all = "snake_case")]
pub fn edit_save_draft(
    ctx: State<'_, AppContext>,
    session_id: String,
    title: String,
    body: Option<String>,
    strokes: Option<Vec<DraftStroke>>,
) -> Result<SavedDraft, ApiError> {
    let saved_at = ctx.with_library(|lib| {
        lib.save_draft_strokes(&session_id, strokes.as_deref())?;
        lib.save_draft(&session_id, &title, body.as_deref())
    })?;
    Ok(SavedDraft { saved_at })
}

#[derive(Debug, Serialize)]
pub struct AddedImage {
    /// Địa chỉ để viết trong bài.
    src: String,
}

/// Cạnh dài nhất của ảnh gửi đi đọc chữ. Bộ đọc của Windows nhận tới 10.000.
const MAX_OCR_SIDE: i64 = 10_000;

/// Header mang mã lần sửa, khi ảnh được gửi thẳng thành byte.
const SESSION_HEADER: &str = "x-session-id";

#[derive(Debug, Deserialize)]
struct ImageFromFile {
    session_id: String,
    path: PathBuf,
}

/// Chèn ảnh vào bài đang viết. Ảnh kéo từ File Explorer gửi `{session_id, path}`; ảnh dán hay chọn bằng nút
/// thì gửi thẳng byte của ảnh, mã lần sửa nằm trong header `x-session-id`.
#[tauri::command(async)]
pub fn edit_add_image(ctx: State<'_, AppContext>, request: tauri::ipc::Request<'_>) -> Result<AddedImage, ApiError> {
    let src = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            let id = request.headers().get(SESSION_HEADER).and_then(|v| v.to_str().ok()).unwrap_or_default();
            ctx.with_library(|lib| lib.add_edit_image(id, bytes))?
        }
        tauri::ipc::InvokeBody::Json(value) => {
            let from: ImageFromFile =
                serde_json::from_value(value.clone()).map_err(|_| services::Error::EditSessionInvalid)?;
            let max = ctx.with_library(|lib| lib.edit_image_limit())?;
            let bytes = services::edit::read_image(&from.path, max)?;
            ctx.with_library(|lib| lib.add_edit_image(&from.session_id, &bytes))?
        }
    };
    Ok(AddedImage { src })
}

/// Bấm Xong: tạo bản mới, bản trước thành Bản cũ. `body` là `null` khi không đổi chữ nào.
#[tauri::command(async, rename_all = "snake_case")]
pub fn edit_finish(
    ctx: State<'_, AppContext>,
    session_id: String,
    title: String,
    body: Option<String>,
    char_offset: Option<u64>,
    strokes: Option<Vec<DraftStroke>>,
) -> Result<Finished, ApiError> {
    ctx.with_library(|lib| {
        lib.save_draft_strokes(&session_id, strokes.as_deref())?;
        lib.finish_edit(&session_id, &title, body.as_deref(), char_offset)
    })
}

/// Bỏ thay đổi của lần sửa. Bài viết chưa bấm Xong lần nào thì mất hẳn.
/// Lần sửa bằng Office thì bỏ bản vừa lưu mà chưa lấy về được; file còn mở trong Office thì chưa bỏ được.
#[tauri::command(async, rename_all = "snake_case")]
pub fn edit_discard(ctx: State<'_, AppContext>, session_id: String) -> Result<(), ApiError> {
    let works = ctx.with_library(|lib| lib.office_work_files())?;
    if let Some(work) = works.iter().find(|w| w.session_id == session_id) {
        if ctx.editor.is_open(&work.path) {
            return Err(services::Error::DocumentEditing(Some(work.app)).into());
        }
        ctx.with_library(|lib| lib.end_office_edit(&session_id))?;
        return Ok(());
    }
    ctx.with_library(|lib| lib.discard_edit(&session_id))
}

// Bản cũ (US-41).

/// Danh sách Bản cũ của một Tài liệu, bản vừa bị thay đứng đầu.
#[tauri::command(async, rename_all = "snake_case")]
pub fn revisions_list(ctx: State<'_, AppContext>, document_id: i64) -> Result<Vec<OldVersion>, ApiError> {
    ctx.with_library(|lib| lib.old_versions(document_id))
}

// Thùng rác (US-28 tới US-30).

#[tauri::command(async)]
pub fn trash_list(ctx: State<'_, AppContext>) -> Result<Vec<TrashLine>, ApiError> {
    ctx.with_library(|lib| lib.trash_lines())
}

/// Khôi phục một dòng, hoặc chỉ Tài liệu `document_id` của dòng đó. Dòng Bản cũ thì bản đó lên thay bản đang dùng.
#[tauri::command(async, rename_all = "snake_case")]
pub fn trash_restore(ctx: State<'_, AppContext>, trash_id: i64, document_id: Option<i64>) -> Result<Restored, ApiError> {
    ctx.with_library(|lib| lib.restore_trash(trash_id, document_id))
}

/// Xóa hẳn các dòng này thì mất bao nhiêu Tài liệu, lấy lại được bao nhiêu chỗ. Không đổi gì.
#[tauri::command(async, rename_all = "snake_case")]
pub fn trash_purge_preview(ctx: State<'_, AppContext>, trash_ids: Vec<i64>) -> Result<Purged, ApiError> {
    ctx.with_library(|lib| lib.purge_preview(&trash_ids))
}

/// Xóa hẳn các dòng này. Giao diện luôn gửi đúng những dòng đã hỏi, nên thứ vừa xóa thêm sau câu hỏi vẫn còn.
#[tauri::command(async, rename_all = "snake_case")]
pub fn trash_purge(ctx: State<'_, AppContext>, trash_ids: Vec<i64>) -> Result<Purged, ApiError> {
    ctx.with_library(|lib| lib.purge(&trash_ids))
}
