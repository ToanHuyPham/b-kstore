//! WebKitGTK: khung web của Linux.

use webkit2gtk::WebViewExt;

use crate::platform::{Crash, Webview};

pub struct WebKitGtk;

impl Webview for WebKitGtk {
    /// Cờ dòng lệnh chỉ WebView2 có.
    fn args(&self, _separate_gpu: bool) -> String {
        String::new()
    }

    fn on_crash(&self, window: &tauri::WebviewWindow, act: Box<dyn Fn(Crash) + Send>) {
        let done = window.with_webview(move |webview| {
            // Mỗi trang ở một tiến trình riêng với app, nên chỉ trang sập và nạp lại là được.
            webview.inner().connect_web_process_terminated(move |_, _| act(Crash::Page));
        });
        if let Err(e) = done {
            eprintln!("Không theo dõi được WebKitGTK: {e}");
        }
    }

    /// GStreamer trong WebKitGTK chỉ mở http, https và blob.
    fn plays_bookdoc(&self) -> bool {
        false
    }

    /// WebKitGTK tự trả bớt bộ nhớ khi máy thiếu, không có cách bảo nó.
    fn set_idle(&self, _: &tauri::WebviewWindow, _idle: bool) {}
}

/// Gọi một lần lúc app vừa chạy, trước khi có luồng nào khác.
pub fn prepare() {
    const DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    // Với driver riêng của NVIDIA, WebKitGTK vẽ qua DMA-BUF thì cửa sổ trắng hoặc sập. Người dùng tự đặt thì theo họ.
    if std::path::Path::new("/proc/driver/nvidia").exists() && std::env::var_os(DMABUF).is_none() {
        // SAFETY: đang ở đầu `run`, app chưa mở luồng nào.
        unsafe { std::env::set_var(DMABUF, "1") };
    }
}
