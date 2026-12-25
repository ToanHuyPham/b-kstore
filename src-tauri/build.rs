// Khai báo command của app, để mỗi command chỉ gọi được khi một capability cho phép.
// Xem capabilities/main.json.
const COMMANDS: &[&str] = &[
    "app_state",
    "library_check_path",
    "library_create",
    "library_open",
    "folder_pick",
    "window_backdrop",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri-build lỗi");
}
