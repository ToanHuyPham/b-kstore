mod com;
mod office;
mod process;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::window::{Effect, EffectsBuilder};

use super::{Backdrop, ConfigDir, Platform, WindowBackdrop};

pub fn platform() -> Platform {
    Platform {
        backdrop: Box::new(Mica { applied: AtomicBool::new(false) }),
        config: Box::new(AppData),
        office: Box::new(office::ComOffice::default()),
    }
}

/// Mica của Windows 11. Khi Transparency effects tắt, Windows tự vẽ Mica thành nền đặc;
/// `current` báo cho giao diện biết để dùng màu nền đặc.
struct Mica {
    /// Bật Mica không được thì giao diện phải dùng nền đặc, kẻo cửa sổ trong suốt hẳn.
    applied: AtomicBool,
}

impl WindowBackdrop for Mica {
    fn apply(&self, window: &tauri::WebviewWindow) {
        let effects = EffectsBuilder::new().effect(Effect::Mica).build();
        match window.set_effects(effects) {
            Ok(()) => self.applied.store(true, Ordering::Relaxed),
            Err(e) => eprintln!("Không bật được Mica: {e}"),
        }
    }

    fn current(&self) -> Backdrop {
        if self.applied.load(Ordering::Relaxed) && transparency_enabled() {
            Backdrop::Mica
        } else {
            Backdrop::Solid
        }
    }
}

/// Settings > Personalization > Colors > Transparency effects. Không đọc được thì coi như bật, mặc định của Windows.
fn transparency_enabled() -> bool {
    windows_registry::CURRENT_USER
        .open(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        .and_then(|key| key.get_u32("EnableTransparency"))
        .map(|v| v != 0)
        .unwrap_or(true)
}

/// `%APPDATA%\BookStore`
struct AppData;

impl ConfigDir for AppData {
    fn config_dir(&self) -> std::io::Result<PathBuf> {
        let appdata = std::env::var_os("APPDATA")
            .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "không có biến APPDATA"))?;
        Ok(PathBuf::from(appdata).join("BookStore"))
    }
}
