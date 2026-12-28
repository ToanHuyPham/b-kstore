mod commands;
mod files;
mod fold;
mod platform;
mod services;
mod store;

use tauri::{Emitter, Manager};
use tauri_plugin_window_state::StateFlags;

pub fn run() {
    let platform = platform::current();
    let window_state = tauri_plugin_window_state::Builder::new()
        .with_state_flags(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED)
        .with_filename(window_state_file(&platform))
        .build();
    let webview = platform.webview.clone();
    let separate_gpu = platform.config.config_dir().ok().map(|dir| dir.join(SEPARATE_GPU));
    tauri::Builder::default()
        // Phải đứng đầu: app đang chạy sẵn thì lần mở này dừng ở đây, chưa đụng tới Thư viện hay cửa sổ.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| bring_to_front(app)))
        .plugin(window_state)
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::AppContext::new(platform))
        .setup(move |app| {
            let window = open_window(app.handle(), webview, separate_gpu)?;
            app.state::<commands::AppContext>().apply_backdrop(&window);
            watch_office(app.handle().clone());
            watch_backup(app.handle().clone());
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("bookdoc", |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            let label = ctx.webview_label().to_owned();
            // Đọc file ở luồng riêng để không chặn luồng giao diện.
            tauri::async_runtime::spawn_blocking(move || {
                let app_origin = app
                    .get_webview_window(&label)
                    .and_then(|w| w.url().ok())
                    .map(|u| u.origin().ascii_serialization())
                    .unwrap_or_default();
                let ctx = app.state::<commands::AppContext>();
                let res = commands::bookdoc::respond(&req, &app_origin, |r| ctx.find_file(r));
                responder.respond(res);
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_state,
            commands::library_check_path,
            commands::library_create,
            commands::library_open,
            commands::folder_pick,
            commands::window_backdrop,
            commands::home_get,
            commands::books_list,
            commands::book_get,
            commands::book_create,
            commands::book_update,
            commands::book_set_cover,
            commands::cover_pick,
            commands::tags_list,
            commands::tag_rename,
            commands::tag_delete,
            commands::section_create,
            commands::section_rename,
            commands::sections_reorder,
            commands::section_delete,
            commands::book_delete,
            commands::documents_delete,
            commands::document_rename,
            commands::documents_move,
            commands::folder_scan,
            commands::import_begin,
            commands::import_layout,
            commands::import_commit,
            commands::import_cancel,
            commands::import_pick,
            commands::settings_get,
            commands::settings_update,
            commands::document_open,
            commands::sheet_rows,
            commands::reading_save,
            commands::reading_set_status,
            commands::reading_set_view,
            commands::bookmark_add,
            commands::bookmark_update,
            commands::bookmark_delete,
            commands::bookmark_restore,
            commands::highlight_add,
            commands::highlight_update,
            commands::highlight_delete,
            commands::highlight_restore,
            commands::book_highlights,
            commands::strokes_list,
            commands::stroke_add,
            commands::stroke_delete,
            commands::picture_add,
            commands::ocr_pending,
            commands::ocr_page,
            commands::search,
            commands::link_open,
            commands::note_create,
            commands::edit_begin,
            commands::edit_save_draft,
            commands::edit_add_image,
            commands::edit_finish,
            commands::edit_discard,
            commands::office_status,
            commands::office_take,
            commands::revisions_list,
            commands::trash_list,
            commands::trash_restore,
            commands::trash_purge_preview,
            commands::trash_purge,
            commands::document_save_pick,
            commands::document_save_original,
            commands::book_export,
            commands::backup_run,
            commands::backup_status,
            commands::backup_snapshots,
            commands::backup_restore
        ])
        .build(tauri::generate_context!())
        .expect("không mở được app")
        .run(|app, event| {
            // Tauri thoát thẳng, không drop state. Không đóng ở đây thì mỗi lần tắt để lại library.db-wal.
            if let tauri::RunEvent::Exit = event {
                let ctx = app.state::<commands::AppContext>();
                ctx.close_library();
                ctx.close_office();
            }
        });
}

/// File đánh dấu cạnh config.json: đồ họa từng sập trên máy này, nên từ nay chạy ở tiến trình riêng.
const SEPARATE_GPU: &str = "gpu-rieng";

/// Mở cửa sổ chính với cờ WebView tốn ít RAM. WebView sập thì tự nạp lại trang hay mở lại app, vì cửa sổ chết không bấm được gì.
fn open_window(
    app: &tauri::AppHandle,
    webview: std::sync::Arc<dyn platform::Webview>,
    separate_gpu: Option<std::path::PathBuf>,
) -> tauri::Result<tauri::WebviewWindow> {
    let separate = separate_gpu.as_deref().is_none_or(files::is_file);
    let window = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
        .additional_browser_args(&webview.args(separate))
        .build()?;
    let shown = window.clone();
    let on_crash = move |crash| match crash {
        platform::Crash::Page => {
            if let Err(e) = shown.reload() {
                eprintln!("Không nạp lại được trang: {e}");
            }
        }
        // Đã để đồ họa riêng mà vẫn sập thì không tự mở lại, kẻo lặp mãi.
        platform::Crash::Whole if separate => {}
        platform::Crash::Whole => {
            if let Some(mark) = &separate_gpu
                && std::fs::write(mark, "").is_ok()
            {
                shown.app_handle().request_restart();
            }
        }
    };
    webview.on_crash(&window, Box::new(on_crash));
    let (watched, idle) = (window.clone(), std::sync::atomic::AtomicBool::new(false));
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Resized(_) = event {
            let now = watched.is_minimized().unwrap_or(false);
            if idle.swap(now, std::sync::atomic::Ordering::Relaxed) != now {
                webview.set_idle(&watched, now);
            }
        }
    });
    Ok(window)
}

/// Báo cho giao diện khi người dùng lưu hay đóng file đang sửa bằng Office (US-40).
fn watch_office(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(services::office_edit::WATCH_EVERY);
            for changed in app.state::<commands::AppContext>().watch_office() {
                if let Err(e) = app.emit("document:changed", changed) {
                    eprintln!("Không báo được cho giao diện: {e}");
                }
            }
        }
    });
}

/// Backup mỗi ngày một lần ở nền (US-33). Nhìn vài giây một lần để bắt đầu ngay sau khi mở Thư viện.
fn watch_backup(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            app.state::<commands::AppContext>().backup_if_due(&app);
        }
    });
}

/// Đưa cửa sổ đang có lên trước, kể cả khi đang thu nhỏ (US-03).
fn bring_to_front(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let shown = window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus());
        if let Err(e) = shown {
            eprintln!("Không đưa được cửa sổ lên trước: {e}");
        }
    }
}

/// Vị trí cửa sổ nằm cạnh config.json. Plugin nối tên file vào thư mục cấu hình của Tauri,
/// đường dẫn tuyệt đối thì thay luôn thư mục đó.
fn window_state_file(platform: &platform::Platform) -> String {
    const NAME: &str = "window.json";
    match platform.config.config_dir() {
        Ok(dir) => {
            // Plugin không tự tạo thư mục này. Tạo không được thì app vẫn chạy, chỉ không nhớ vị trí.
            if let Err(e) = files::create_dir(&dir) {
                eprintln!("Không nhớ được vị trí cửa sổ: {e}");
            }
            dir.join(NAME).to_string_lossy().into_owned()
        }
        Err(_) => NAME.into(),
    }
}
