//! LibreOffice: tạo bản PDF cho Đúng bố cục, và mở file cho người dùng sửa.

use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use tempfile::TempDir;

use super::{command, in_path, launch};
use crate::platform::{OfficeApp, OfficeEditor, OfficeError, OfficeFormat, OfficePdf};

/// Tắt macro, nội dung chạy được và link ngoài. Đây là hồ sơ riêng của app, không phải hồ sơ của người dùng.
const PROFILE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
</oor:items>
"#;

/// Bao lâu nhìn tiến trình một lần.
const POLL: Duration = Duration::from_millis(50);

/// LibreOffice chạy ẩn, mỗi lúc một file, với hồ sơ riêng nên không đụng tới cửa sổ LibreOffice người dùng đang mở.
#[derive(Default)]
pub struct LibreOffice {
    /// Hồ sơ của lần chạy app này. Tạo hồ sơ mới mất vài giây nên các file dùng chung. Giữ khóa này là đang tới lượt.
    profile: Mutex<Option<TempDir>>,
    closing: AtomicBool,
}

impl OfficePdf for LibreOffice {
    fn export_pdf(&self, source: &Path, format: OfficeFormat, pdf: &Path, timeout: Duration) -> Result<(), OfficeError> {
        let app = format.app();
        let program = find(app).ok_or(OfficeError::NotInstalled(app))?;
        let mut profile = self.profile.lock().unwrap_or_else(PoisonError::into_inner);
        let made = self.convert(&program, &mut profile, source, format, pdf, timeout);
        if made.is_err() {
            // Bị tắt ngang thì hồ sơ có thể hỏng, file sau làm lại từ đầu.
            *profile = None;
        }
        made
    }

    fn shutdown(&self) {
        self.closing.store(true, Ordering::Relaxed);
        // Chờ file đang chuyển dừng lại, rồi xóa hồ sơ.
        *self.profile.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }
}

impl LibreOffice {
    fn convert(
        &self,
        program: &Path,
        profile: &mut Option<TempDir>,
        source: &Path,
        format: OfficeFormat,
        pdf: &Path,
        timeout: Duration,
    ) -> Result<(), OfficeError> {
        let app = format.app();
        let failed = |reason: String| OfficeError::Failed { app, reason };
        let io = |path: &Path| {
            let path = path.to_owned();
            move |source| OfficeError::Io { path, source }
        };
        let dir = pdf.parent().ok_or_else(|| failed("thiếu thư mục cho bản PDF".into()))?;
        // Đổi Thư viện thì `tmp/` cũ không dùng nữa.
        if !profile.as_ref().is_some_and(|p| p.path().parent() == Some(dir) && p.path().is_dir()) {
            *profile = Some(new_profile(dir).map_err(io(dir))?);
        }
        let home = url::Url::from_directory_path(profile.as_ref().expect("vừa tạo").path())
            .map_err(|()| failed("đường dẫn hồ sơ không tuyệt đối".into()))?;

        let work = tempfile::Builder::new().prefix("office-").tempdir_in(dir).map_err(io(dir))?;
        let copy = work.path().join(format!("file.{}", format.extension()));
        // Chép nội dung, không chép quyền: File gốc chỉ đọc.
        let mut input = std::fs::File::open(source).map_err(io(source))?;
        let mut output = std::fs::File::create_new(&copy).map_err(io(&copy))?;
        std::io::copy(&mut input, &mut output).map_err(io(&copy))?;
        drop(output);

        let mut child = command(program)
            .arg(format!("-env:UserInstallation={}", home.as_str().trim_end_matches('/')))
            .args(["--headless", "--norestore", "--nologo", "--convert-to", "pdf", "--outdir"])
            .arg(work.path())
            .arg(&copy)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            // `soffice` là script mở ra tiến trình khác, dừng thì phải dừng cả nhóm.
            .process_group(0)
            .spawn()
            .map_err(io(program))?;
        self.wait(&mut child, app, timeout)?;
        // LibreOffice báo xong cả khi không mở được file, nên chỉ tin vào file PDF.
        let out = work.path().join("file.pdf");
        if !std::fs::metadata(&out).is_ok_and(|m| m.len() > 0) {
            return Err(failed("không có bản PDF".into()));
        }
        std::fs::rename(&out, pdf).map_err(io(pdf))
    }

    fn wait(&self, child: &mut Child, app: OfficeApp, timeout: Duration) -> Result<(), OfficeError> {
        let end = Instant::now() + timeout;
        loop {
            match child.try_wait() {
                Ok(Some(_)) => return Ok(()),
                Ok(None) if self.closing.load(Ordering::Relaxed) => {
                    stop(child);
                    return Err(OfficeError::Failed { app, reason: "app đang tắt".into() });
                }
                Ok(None) if Instant::now() >= end => {
                    stop(child);
                    return Err(OfficeError::TimedOut(app));
                }
                Ok(None) => std::thread::sleep(POLL),
                Err(e) => {
                    stop(child);
                    return Err(OfficeError::Failed { app, reason: e.to_string() });
                }
            }
        }
    }
}

/// Dừng cả nhóm tiến trình.
fn stop(child: &mut Child) {
    let _ = rustix::process::kill_process_group(rustix::process::Pid::from_child(child), rustix::process::Signal::KILL);
    let _ = child.wait();
}

fn new_profile(dir: &Path) -> std::io::Result<TempDir> {
    let profile = tempfile::Builder::new().prefix("libreoffice-").tempdir_in(dir)?;
    let user = profile.path().join("user");
    std::fs::create_dir(&user)?;
    std::fs::write(user.join("registrymodifications.xcu"), PROFILE)?;
    Ok(profile)
}

/// `soffice` mở được loại file của `app`. Có bản Linux tách Writer, Calc, Impress thành từng gói.
fn find(app: OfficeApp) -> Option<PathBuf> {
    let known = ["/usr/lib/libreoffice/program/soffice", "/usr/lib64/libreoffice/program/soffice", "/opt/libreoffice/program/soffice"];
    let program = ["soffice", "libreoffice"]
        .into_iter()
        .find_map(in_path)
        .or_else(|| known.into_iter().map(PathBuf::from).find(|p| p.is_file()))?;
    has_module(&program.canonicalize().ok()?, app).then_some(program)
}

fn has_module(program: &Path, app: OfficeApp) -> bool {
    let Some(dir) = program.parent() else { return false };
    let module = match app {
        OfficeApp::Word => "libswlo.so",
        OfficeApp::Excel => "libsclo.so",
        OfficeApp::PowerPoint => "libsdlo.so",
    };
    // Bản đóng gói kiểu khác, ví dụ Snap, không để thư viện cạnh `soffice` nhưng luôn đủ cả ba.
    !dir.join("soffice.bin").is_file() || dir.join(module).is_file()
}

/// LibreOffice mà người dùng thấy, với hồ sơ của chính họ.
pub struct Soffice;

impl OfficeEditor for Soffice {
    fn is_installed(&self, app: OfficeApp) -> bool {
        find(app).is_some()
    }

    fn open(&self, app: OfficeApp, path: &Path) -> std::io::Result<()> {
        let program = find(app).ok_or(std::io::ErrorKind::NotFound)?;
        launch(command(program).arg("--norestore").arg(path))
    }

    /// LibreOffice để file `.~lock.{tên}#` cạnh file đang mở và xóa lúc đóng. Nó sập thì file này còn lại, nên xem thêm
    /// nó có đang chạy không.
    fn is_open(&self, path: &Path) -> bool {
        let Some(name) = path.file_name() else { return false };
        path.with_file_name(format!(".~lock.{}#", name.to_string_lossy())).exists() && is_running()
    }
}

fn is_running() -> bool {
    let Ok(all) = std::fs::read_dir("/proc") else { return false };
    all.flatten().any(|p| std::fs::read_to_string(p.path().join("comm")).is_ok_and(|name| name.trim_end() == "soffice.bin"))
}

#[cfg(test)]
mod tests;
