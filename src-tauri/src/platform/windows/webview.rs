//! WebView2: cờ mở để tốn ít RAM, trả RAM khi cửa sổ thu nhỏ, và biết khi nó sập.

use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    ICoreWebView2, ICoreWebView2_19,
};
use webview2_com::ProcessFailedEventHandler;
use windows::core::Interface;

use crate::platform::{Crash, Webview};

pub struct WebView2;

/// Ba cờ đầu là mặc định của Tauri. Canvas vẽ bằng CPU thì tiến trình đồ họa nhỏ hơn (ticket 06).
/// `optimize-for-size`: JavaScript dọn rác sớm, đọc PDF lớn bớt khoảng 160 MB.
const ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-accelerated-2d-canvas --js-flags=--optimize-for-size";
/// Không mở tiến trình riêng cho đồ họa, bớt 60 tới 130 MB. Đổi lại, đồ họa sập thì cả WebView2 sập theo.
const SHARED_GPU: &str = "--in-process-gpu";

impl Webview for WebView2 {
    fn args(&self, separate_gpu: bool) -> String {
        if separate_gpu { ARGS.into() } else { format!("{ARGS} {SHARED_GPU}") }
    }

    fn on_crash(&self, window: &tauri::WebviewWindow, act: Box<dyn Fn(Crash) + Send>) {
        with_core(window, move |core| {
            let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = Default::default();
                // SAFETY: `kind` là biến cục bộ, còn sống tới hết lời gọi.
                unsafe { args.ProcessFailedKind(&mut kind)? };
                match kind {
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => act(Crash::Whole),
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => act(Crash::Page),
                    // Tiến trình phụ thì WebView2 tự mở lại.
                    _ => {}
                }
                Ok(())
            }));
            let mut token = 0;
            // SAFETY: chạy ở luồng giao diện, WebView2 tự giữ `handler`.
            unsafe { core.add_ProcessFailed(&handler, &mut token) }
        });
    }

    fn plays_bookdoc(&self) -> bool {
        true
    }

    fn set_idle(&self, window: &tauri::WebviewWindow, idle: bool) {
        let level = if idle { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
        // SAFETY: chạy ở luồng giao diện, là luồng của WebView2.
        with_core(window, move |core| unsafe { core.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(level) });
    }
}

/// Làm `work` với WebView2 của cửa sổ, ở luồng giao diện. Không được thì app vẫn chạy như thường.
fn with_core(window: &tauri::WebviewWindow, work: impl FnOnce(ICoreWebView2) -> windows::core::Result<()> + Send + 'static) {
    let done = window.with_webview(move |webview| {
        // SAFETY: Tauri gọi hàm này ở luồng giao diện, lúc WebView2 đã có.
        if let Err(e) = unsafe { webview.controller().CoreWebView2() }.and_then(work) {
            eprintln!("Không chỉnh được WebView2: {e}");
        }
    });
    if let Err(e) = done {
        eprintln!("Không chỉnh được WebView2: {e}");
    }
}
