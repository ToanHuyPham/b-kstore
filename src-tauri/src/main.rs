// Bản build không mở thêm cửa sổ console.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    bookstore_lib::run();
}
