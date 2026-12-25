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
        .invoke_handler(tauri::generate_handler![commands::app_state, commands::window_backdrop])
        .run(tauri::generate_context!())
        .expect("không mở được app");
}
