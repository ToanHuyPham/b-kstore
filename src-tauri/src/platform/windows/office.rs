//! Nhờ Word, Excel, PowerPoint trên máy tạo bản PDF, gọi qua COM. Xem docs/adr/0002.

use std::borrow::Cow;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CO_E_CLASSSTRING, REGDB_E_CLASSNOTREG};
use windows::Win32::System::Variant::VARIANT;
use windows::core::{Error, Result as ComResult};

use super::com::{Apartment, CallingThread, Limit, Obj};
use super::process::{self, Entry, Process, windows_of_class};
use crate::platform::{OfficeApp, OfficeError, OfficeFormat, OfficePdf};

/// Sau khi đã có kết quả, `export_pdf` chờ Office đóng file và thoát tối đa chừng này.
const CLOSE_TIME: Duration = Duration::from_secs(5);

/// Office còn bận thì luồng gọi Office tiếp tục chờ ở nền để đóng bản chép, tối đa chừng này.
const CLEAN_UP_TIME: Duration = Duration::from_secs(10 * 60);

pub struct ComOffice {
    /// Những lần trước hết giờ mà Office còn bận nên chưa dọn xong. Khóa này được giữ suốt một lần
    /// chuyển, nên mỗi lúc chỉ chuyển một file.
    unfinished: Mutex<HashMap<OfficeApp, Unfinished>>,
    clean_up_time: Duration,
    /// Kiểm trước là Windows có máy in, vì thiếu thì Excel không tạo được PDF.
    needs_printer: bool,
    /// App sắp tắt.
    closing: AtomicBool,
}

impl Default for ComOffice {
    fn default() -> Self {
        ComOffice { unfinished: Mutex::default(), clean_up_time: CLEAN_UP_TIME, needs_printer: true, closing: AtomicBool::new(false) }
    }
}

/// Một lần chuyển đã trả lời hết giờ, nhưng luồng gọi Office còn đang dọn.
struct Unfinished {
    job: Arc<Job>,
    reports: Reports,
}

impl OfficePdf for ComOffice {
    fn export_pdf(
        &self,
        source: &Path,
        format: OfficeFormat,
        pdf: &Path,
        timeout: Duration,
    ) -> Result<(), OfficeError> {
        let app = format.app();
        // Biết trước là không được thì không mở Excel ra làm gì.
        if self.needs_printer && app == OfficeApp::Excel && is_installed(app) && !has_printer() {
            return Err(OfficeError::NoPrinter);
        }
        let mut unfinished = self.unfinished.lock().unwrap_or_else(PoisonError::into_inner);
        let deadline = Instant::now() + timeout;
        // Lần trước dọn xong mới được làm tiếp: nó còn phải trả lại cài đặt macro cho app này. Quá giờ dọn
        // thì Office đó đã treo hẳn, bỏ qua nó. Lần trước cũng không đụng vào Office nữa.
        if let Some(last) = unfinished.remove(&app)
            && !last.job.clean_up.reached()
            && !closed_by(&last.reports, deadline)
        {
            unfinished.insert(app, last);
            return Err(OfficeError::TimedOut(app));
        }

        let job = Arc::new(Job::new(format, pdf, timeout, self.clean_up_time)?);
        copy_file(source, &job.copy)?;
        let (report, reports) = mpsc::channel();
        {
            let job = job.clone();
            thread::spawn(move || work_with_office(&job, report));
        }
        let outcome = match self.wait(&reports, deadline) {
            Ok(result) => result.map_err(|e| office_error(app, e)),
            Err(RecvTimeoutError::Timeout) => {
                job.stop(&reports);
                Err(OfficeError::TimedOut(app))
            }
            Err(RecvTimeoutError::Disconnected) => {
                Err(OfficeError::Failed { app, reason: "luồng gọi Office dừng giữa chừng".into() })
            }
        };
        if !closed_by(&reports, Instant::now() + CLOSE_TIME) {
            unfinished.insert(app, Unfinished { job: job.clone(), reports });
        }
        outcome?;
        fs::rename(&job.made, pdf).map_err(|source| OfficeError::Io { path: pdf.to_owned(), source })
    }

    fn shutdown(&self) {
        self.closing.store(true, Ordering::Relaxed);
        // Khóa này được giữ suốt một lần chuyển: lấy được là lần đó đã dừng và dọn xong.
        drop(self.unfinished.lock().unwrap_or_else(PoisonError::into_inner));
    }
}

impl ComOffice {
    /// Chờ kết quả đầu tiên. App sắp tắt thì coi như hết giờ ngay.
    fn wait(&self, reports: &Reports, deadline: Instant) -> Result<ComResult<()>, RecvTimeoutError> {
        loop {
            match reports.recv_timeout(time_left(deadline).min(Duration::from_millis(100))) {
                Err(RecvTimeoutError::Timeout) if !time_left(deadline).is_zero() && !self.closing.load(Ordering::Relaxed) => {}
                result => return result,
            }
        }
    }
}

pub(super) fn is_installed(app: OfficeApp) -> bool {
    windows_registry::CLASSES_ROOT.open(prog_id(app)).is_ok()
}

/// Windows có máy in nào không, kể cả máy in ảo. Dịch vụ Print Spooler tắt thì cũng coi như không.
fn has_printer() -> bool {
    use windows::Win32::Graphics::Printing::{EnumPrintersW, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL};
    let (mut bytes, mut count) = (0, 0);
    // SAFETY: không đưa vùng nhớ nào để chứa kết quả, Windows chỉ ghi cỡ cần dùng vào `bytes`.
    let _ = unsafe { EnumPrintersW(PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS, None, 4, None, &mut bytes, &mut count) };
    // Có máy in thì lời gọi này báo thiếu chỗ chứa và cho biết cần bao nhiêu byte.
    bytes > 0
}

/// Kết quả của luồng gọi Office. Gửi kết quả ngay khi có PDF; kênh đóng lại là đã dọn xong.
type Reports = mpsc::Receiver<ComResult<()>>;

/// Chờ luồng gọi Office dọn xong, tới `deadline` thì thôi.
fn closed_by(reports: &Reports, deadline: Instant) -> bool {
    loop {
        match reports.recv_timeout(time_left(deadline)) {
            Ok(_) => {}
            Err(e) => return e == RecvTimeoutError::Disconnected,
        }
    }
}

fn time_left(deadline: Instant) -> Duration {
    deadline.saturating_duration_since(Instant::now())
}

/// Một lần chuyển file, chung giữa luồng gọi Office và luồng canh giờ. Luồng nào xong sau cùng thì
/// xóa thư mục tạm, vì Office còn giữ bản chép tới lúc đóng.
struct Job {
    app: OfficeApp,
    /// Bản chép mà Office mở. Tên file không trùng với file nào khác.
    copy: PathBuf,
    /// Chỗ Office ghi PDF. Xong hẳn mới chuyển ra ngoài, nên không ai thấy PDF dở dang.
    made: PathBuf,
    /// Giới hạn cho phần mở và chuyển file.
    limit: Arc<Limit>,
    /// Giới hạn cho phần dọn dẹp sau đó.
    clean_up: Arc<Limit>,
    /// Tiến trình của app Office này có từ trước khi ta gọi.
    before: Vec<u32>,
    caller: OnceLock<CallingThread>,
    /// Tiến trình do app mở, biết được sau khi Office trả lời lần đầu. `None` là Office của người dùng,
    /// hoặc không rõ của ai: không được tắt.
    ours: OnceLock<Option<Process>>,
    _work: WorkDir,
}

impl Job {
    fn new(format: OfficeFormat, pdf: &Path, timeout: Duration, clean_up_time: Duration) -> Result<Self, OfficeError> {
        let app = format.app();
        let work = WorkDir::beside(pdf)?;
        Ok(Job {
            app,
            copy: work.0.join(work.unique_name()).with_extension(format.extension()),
            made: work.0.join("layout.pdf"),
            limit: Limit::until_stopped(),
            clean_up: Limit::for_time(timeout + clean_up_time),
            before: pids(app).map_err(|e| office_error(app, e))?,
            caller: OnceLock::new(),
            ours: OnceLock::new(),
            _work: work,
        })
    }

    /// Tên bản chép, không có đuôi: Windows ẩn đuôi file thì Office cũng có thể bỏ đuôi.
    fn copy_name(&self) -> Cow<'_, str> {
        self.copy.file_stem().unwrap_or_default().to_string_lossy()
    }

    /// Người dùng có đang dùng nhờ tiến trình này không. Word và PowerPoint mở file người dùng bấm đúp
    /// ngay trong tiến trình ẩn đang chạy. Lúc app còn bận thì cửa sổ của file đó đã có tiêu đề
    /// "{tên file} - Word" nhưng chưa hiện ra. Không hỏi qua COM, vì app bận hoặc treo thì không trả lời.
    fn used_by_user(&self, process: &Process) -> bool {
        windows_of_class(window_class(self.app))
            .iter()
            .filter(|w| w.pid == process.pid())
            .any(|w| w.visible || self.is_user_title(&w.title))
    }

    /// Tiêu đề của một cửa sổ đang mở file khác, không phải bản chép của ta.
    fn is_user_title(&self, title: &str) -> bool {
        title.contains(" - ") && !title.contains(&*self.copy_name())
    }

    /// Hết giờ: tắt tiến trình do app mở, hoặc thôi chờ nếu người dùng đang dùng tiến trình đó.
    fn stop(&self, reports: &Reports) {
        self.limit.stop();
        // Office chưa trả lời lần nào thì thường là sắp mở xong, và luồng kia sẽ tự đóng. Tắt ngang lúc
        // này thì lần sau người dùng mở Office có thể bị hỏi về Safe Mode, nên chỉ tắt khi chờ mà không được.
        if self.ours.get().is_none() && closed_by(reports, Instant::now() + CLOSE_TIME) {
            return;
        }
        let ours = self.ours.get_or_init(|| self.started_by_us().unwrap_or(None));
        if let Some(process) = ours.as_ref().filter(|p| !self.used_by_user(p)) {
            let _ = process.kill();
            process.wait_exit(CLOSE_TIME);
            return;
        }
        let Some(caller) = self.caller.get() else { return };
        let end = Instant::now() + CLOSE_TIME;
        while Instant::now() < end {
            caller.cancel_call();
            if !matches!(reports.recv_timeout(Duration::from_millis(50)), Err(RecvTimeoutError::Timeout)) {
                return;
            }
        }
    }

    /// Tiến trình vừa được mở theo lệnh COM của ta: chưa có trong `before`, và không phải do người dùng bấm.
    /// Thấy hai tiến trình như vậy thì không chắc cái nào, coi như không có: thà để sót còn hơn tắt nhầm.
    fn started_by_us(&self) -> ComResult<Option<Process>> {
        let all = process::list()?;
        let mut new = all.iter().filter(|p| p.is(image(self.app)) && !self.before.contains(&p.pid) && by_com(p, &all));
        match (new.next(), new.next()) {
            (Some(p), None) => Process::open(p.pid).map(Some),
            _ => Ok(None),
        }
    }
}

/// Phần chạy ở luồng riêng.
fn work_with_office(job: &Job, report: mpsc::Sender<ComResult<()>>) {
    let opened = Apartment::enter().and_then(|com| {
        let _ = job.caller.set(CallingThread::current());
        Ok((Obj::create(prog_id(job.app), &job.limit)?, com))
    });
    let (root, _com) = match opened {
        Ok(o) => o,
        Err(e) => return report.send(Err(e)).unwrap_or(()),
    };
    let mut session = Session { job, root, changed: Vec::new() };
    let _ = report.send(session.export());
    session.finish();
}

/// Một lần dùng app Office: đặt chốt an toàn, chuyển file, rồi trả app về như cũ.
struct Session<'a> {
    job: &'a Job,
    root: Obj,
    /// Cài đặt đã đổi, kèm giá trị cũ.
    changed: Vec<(Obj, &'static str, VARIANT)>,
}

impl Session<'_> {
    fn export(&mut self) -> ComResult<()> {
        let _ = self.job.ours.set(self.job.started_by_us()?);
        self.make_safe()?;
        let doc = open(self.job.app, &self.root, &self.job.copy.to_string_lossy())?;
        save_pdf(self.job.app, &doc, &self.job.made.to_string_lossy())
    }

    /// Tắt macro và link ngoài. Mở qua COM thì Office mặc định cho macro chạy.
    fn make_safe(&mut self) -> ComResult<()> {
        let root = self.root.clone();
        self.change(&root, "AutomationSecurity", MSO_AUTOMATION_SECURITY_FORCE_DISABLE)?;
        match self.job.app {
            OfficeApp::Word => {
                self.change(&root, "DisplayAlerts", WD_ALERTS_NONE)?;
                // Word ghi lại cài đặt này lúc thoát, nên phải trả về giá trị cũ của người dùng.
                self.change(&root.get_obj("Options")?, "UpdateLinksAtOpen", false)
            }
            OfficeApp::Excel => self.change(&root, "DisplayAlerts", false),
            OfficeApp::PowerPoint => self.change(&root, "DisplayAlerts", PP_ALERTS_NONE),
        }
    }

    fn change(&mut self, on: &Obj, property: &'static str, value: impl Into<VARIANT>) -> ComResult<()> {
        // Ghi lại trước khi đổi: lời gọi bị hủy vì hết giờ thì Office vẫn có thể đã đổi.
        self.changed.push((on.clone(), property, on.get(property)?));
        on.set(property, value)
    }

    /// Đóng bản chép, trả lại cài đặt, rồi thoát app nếu do app mở và người dùng không dùng nhờ.
    /// Lỗi ở đây được bỏ qua: tiến trình có thể đã bị tắt vì hết giờ.
    fn finish(self) {
        let app = self.job.app;
        let limit = &self.job.clean_up;
        let root = self.root.with_limit(limit);
        let left = close_copy(app, &root, &self.job.copy_name());
        for (on, property, old) in self.changed.iter().rev() {
            let _ = on.with_limit(limit).set(property, old.clone());
        }
        let ours = self.job.ours.get().and_then(Option::as_ref);
        if left.is_ok_and(|n| n == 0) && ours.is_some_and(|p| !self.job.used_by_user(p)) {
            let _ = quit(app, &root);
        }
    }
}

/// Đóng bản chép, tìm theo tên vì lời gọi mở file có thể đã bị hủy giữa chừng. Trả về số file còn mở.
fn close_copy(app: OfficeApp, root: &Obj, name: &str) -> ComResult<i32> {
    let files = root.get_obj(collection(app))?;
    for n in (1..=files.get_i32("Count")?).rev() {
        let file = files.call_obj("Item", &[("Index", n.into())])?;
        if Path::new(&file.get_string("Name")?).file_stem().is_some_and(|stem| stem == name) {
            close(app, &file)?;
        }
    }
    files.get_i32("Count")
}

/// Tiến trình `p` được mở theo lệnh COM: cha nó là svchost, không phải Explorer.
fn by_com(p: &Entry, all: &[Entry]) -> bool {
    all.iter().any(|parent| parent.pid == p.parent && parent.is("svchost.exe"))
}

fn pids(app: OfficeApp) -> ComResult<Vec<u32>> {
    Ok(process::list()?.iter().filter(|p| p.is(image(app))).map(|p| p.pid).collect())
}

/// Mở bản chép ở chế độ chỉ đọc, không hiện cửa sổ, không ghi vào danh sách file gần đây.
fn open(app: OfficeApp, root: &Obj, copy: &str) -> ComResult<Obj> {
    let files = root.get_obj(collection(app))?;
    match app {
        OfficeApp::Word => files.call_obj(
            "Open",
            &[
                ("FileName", copy.into()),
                ("ReadOnly", true.into()),
                ("AddToRecentFiles", false.into()),
                ("PasswordDocument", NOT_A_PASSWORD.into()),
                ("Visible", false.into()),
            ],
        ),
        OfficeApp::Excel => files.call_obj(
            "Open",
            &[
                ("Filename", copy.into()),
                ("UpdateLinks", XL_UPDATE_LINKS_NEVER.into()),
                ("ReadOnly", true.into()),
                ("Password", NOT_A_PASSWORD.into()),
                ("AddToMru", false.into()),
            ],
        ),
        OfficeApp::PowerPoint => files.call_obj(
            "Open",
            &[
                // PowerPoint nhận password ở cuối tên file.
                ("FileName", format!("{copy}::{NOT_A_PASSWORD}::").as_str().into()),
                ("ReadOnly", MSO_TRUE.into()),
                ("WithWindow", MSO_FALSE.into()),
            ],
        ),
    }
}

fn save_pdf(app: OfficeApp, doc: &Obj, pdf: &str) -> ComResult<()> {
    match app {
        OfficeApp::Word => doc.call(
            "ExportAsFixedFormat",
            &[
                ("OutputFileName", pdf.into()),
                ("ExportFormat", WD_EXPORT_FORMAT_PDF.into()),
                ("OpenAfterExport", false.into()),
                ("CreateBookmarks", WD_EXPORT_CREATE_HEADING_BOOKMARKS.into()),
            ],
        ),
        OfficeApp::Excel => doc.call(
            "ExportAsFixedFormat",
            &[("Type", XL_TYPE_PDF.into()), ("Filename", pdf.into()), ("OpenAfterPublish", false.into())],
        ),
        OfficeApp::PowerPoint => {
            doc.call("SaveCopyAs", &[("FileName", pdf.into()), ("FileFormat", PP_SAVE_AS_PDF.into())])
        }
    }
}

fn close(app: OfficeApp, doc: &Obj) -> ComResult<()> {
    match app {
        OfficeApp::Word => doc.call("Close", &[("SaveChanges", WD_DO_NOT_SAVE_CHANGES.into())]),
        OfficeApp::Excel => doc.call("Close", &[("SaveChanges", false.into())]),
        OfficeApp::PowerPoint => doc.call("Close", &[]),
    }
}

fn quit(app: OfficeApp, root: &Obj) -> ComResult<()> {
    match app {
        OfficeApp::Word => root.call("Quit", &[("SaveChanges", WD_DO_NOT_SAVE_CHANGES.into())]),
        OfficeApp::Excel => root.call("Quit", &[]),
        // PowerPoint tự thoát khi không còn ai nối vào. Gọi Quit thì file người dùng bấm đúp đúng lúc
        // này sẽ mở vào tiến trình sắp thoát và bị đóng theo.
        OfficeApp::PowerPoint => Ok(()),
    }
}

fn collection(app: OfficeApp) -> &'static str {
    match app {
        OfficeApp::Word => "Documents",
        OfficeApp::Excel => "Workbooks",
        OfficeApp::PowerPoint => "Presentations",
    }
}

/// Tên file .exe.
pub(super) fn image(app: OfficeApp) -> &'static str {
    match app {
        OfficeApp::Word => "WINWORD.EXE",
        OfficeApp::Excel => "EXCEL.EXE",
        OfficeApp::PowerPoint => "POWERPNT.EXE",
    }
}

/// Lớp của cửa sổ chính. App chạy ẩn cũng có cửa sổ này, nhưng không hiện.
fn window_class(app: OfficeApp) -> &'static str {
    match app {
        OfficeApp::Word => "OpusApp",
        OfficeApp::Excel => "XLMAIN",
        OfficeApp::PowerPoint => "PPTFrameClass",
    }
}

/// Đưa sẵn một password sai để file có password báo lỗi ngay, không hiện hộp thoại hỏi.
/// File không có password thì Office bỏ qua.
const NOT_A_PASSWORD: &str = "BokStorage";

// Hằng số trong type library của Office.
const MSO_TRUE: i32 = -1;
const MSO_FALSE: i32 = 0;
const MSO_AUTOMATION_SECURITY_FORCE_DISABLE: i32 = 3;
const WD_ALERTS_NONE: i32 = 0;
const PP_ALERTS_NONE: i32 = 1;
const XL_UPDATE_LINKS_NEVER: i32 = 0;
const WD_DO_NOT_SAVE_CHANGES: i32 = 0;
const WD_EXPORT_FORMAT_PDF: i32 = 17;
const WD_EXPORT_CREATE_HEADING_BOOKMARKS: i32 = 1;
const XL_TYPE_PDF: i32 = 0;
const PP_SAVE_AS_PDF: i32 = 32;

fn prog_id(app: OfficeApp) -> &'static str {
    match app {
        OfficeApp::Word => "Word.Application",
        OfficeApp::Excel => "Excel.Application",
        OfficeApp::PowerPoint => "PowerPoint.Application",
    }
}

fn office_error(app: OfficeApp, e: Error) -> OfficeError {
    match e.code() {
        CO_E_CLASSSTRING | REGDB_E_CLASSNOTREG => OfficeError::NotInstalled(app),
        _ => OfficeError::Failed { app, reason: e.message() },
    }
}

/// Chép nội dung, không chép thuộc tính chỉ đọc. Đọc được cả khi Office đang giữ file `from`.
fn copy_file(from: &Path, to: &Path) -> Result<(), OfficeError> {
    let error = |path: &Path| {
        let path = path.to_owned();
        move |source| OfficeError::Io { path, source }
    };
    let mut reader = File::open(from).map_err(error(from))?;
    let mut writer = File::create_new(to).map_err(error(to))?;
    io::copy(&mut reader, &mut writer).map_err(error(to))?;
    Ok(())
}

/// Thư mục tạm cho một lần chuyển, đặt cạnh PDF và xóa khi hủy. App bị tắt ngang thì thư mục này còn lại,
/// nên nơi gọi đặt PDF trong `tmp/`, chỗ được dọn lúc mở app.
struct WorkDir(PathBuf);

impl WorkDir {
    fn beside(pdf: &Path) -> Result<Self, OfficeError> {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let parent = pdf.parent().unwrap_or(Path::new(""));
        loop {
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = parent.join(format!("bokstorage-{}-{n}", std::process::id()));
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(WorkDir(dir)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                Err(source) => return Err(OfficeError::Io { path: dir, source }),
            }
        }
    }

    /// Tên file không trùng với file nào người dùng đang mở, vì sau này tìm lại file theo tên để đóng.
    fn unique_name(&self) -> PathBuf {
        self.0.file_name().map(PathBuf::from).unwrap_or_default()
    }
}

impl Drop for WorkDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
mod tests;
