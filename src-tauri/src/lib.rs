mod commands;
mod files;
mod platform;
mod services;
mod store;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .manage(commands::AppContext { platform: platform::current() })
        .setup(|app| {
            let window = app.get_webview_window("main").expect("không có cửa sổ main");
            app.state::<commands::AppContext>().platform.backdrop.apply(&window);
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
                let res = commands::bookdoc::respond(&req, &app_origin, commands::bookdoc::find_original);
                responder.respond(res);
            });
        })
        .invoke_handler(tauri::generate_handler![commands::app_state, commands::window_backdrop])
        .run(tauri::generate_context!())
        .expect("không mở được app");
}
