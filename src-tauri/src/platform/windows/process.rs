//! Tiến trình và cửa sổ của Windows: nhận ra tiến trình nào do app mở, và chỉ tắt đúng tiến trình đó.

use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::time::Duration;

use windows::Win32::Foundation::{ERROR_NO_MORE_FILES, HANDLE, HWND, WAIT_OBJECT_0};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE, TerminateProcess, WaitForSingleObject,
};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible};
use windows::core::{HSTRING, PCWSTR, Result};

/// Một dòng trong danh sách tiến trình đang chạy.
#[derive(Debug, Clone)]
pub struct Entry {
    pub pid: u32,
    pub parent: u32,
    /// Tên file .exe, không có đường dẫn.
    pub image: String,
}

impl Entry {
    pub fn is(&self, image: &str) -> bool {
        self.image.eq_ignore_ascii_case(image)
    }
}

/// Mọi tiến trình đang chạy.
pub fn list() -> Result<Vec<Entry>> {
    let snapshot = unsafe { OwnedHandle::from_raw_handle(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)?.0) };
    let snapshot = HANDLE(snapshot.as_raw_handle());
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut all = Vec::new();
    let mut next = unsafe { Process32FirstW(snapshot, &mut entry) };
    loop {
        match next {
            Ok(()) => all.push(Entry {
                pid: entry.th32ProcessID,
                parent: entry.th32ParentProcessID,
                image: text(&entry.szExeFile),
            }),
            Err(e) if e.code() == ERROR_NO_MORE_FILES.to_hresult() => return Ok(all),
            Err(e) => return Err(e),
        }
        next = unsafe { Process32NextW(snapshot, &mut entry) };
    }
}

/// Một tiến trình đang giữ handle, nên không nhầm sang tiến trình khác dùng lại mã đó.
pub struct Process {
    pid: u32,
    handle: OwnedHandle,
}

impl Process {
    pub fn open(pid: u32) -> Result<Self> {
        let handle = unsafe { OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid)? };
        Ok(Process { pid, handle: unsafe { OwnedHandle::from_raw_handle(handle.0) } })
    }

    pub fn pid(&self) -> u32 {
        self.pid
    }

    pub fn kill(&self) -> Result<()> {
        unsafe { TerminateProcess(self.handle(), 1) }
    }

    /// Chờ tiến trình thoát, tối đa `time`.
    pub fn wait_exit(&self, time: Duration) -> bool {
        unsafe { WaitForSingleObject(self.handle(), time.as_millis() as u32) == WAIT_OBJECT_0 }
    }

    fn handle(&self) -> HANDLE {
        HANDLE(self.handle.as_raw_handle())
    }
}

/// Làm tiến trình đứng hẳn, như khi app bị treo.
#[cfg(test)]
pub fn suspend(pid: u32) {
    use windows::Win32::System::Threading::PROCESS_SUSPEND_RESUME;
    #[link(name = "ntdll", kind = "raw-dylib")]
    unsafe extern "system" {
        fn NtSuspendProcess(process: HANDLE) -> i32;
    }
    unsafe {
        let process = OwnedHandle::from_raw_handle(OpenProcess(PROCESS_SUSPEND_RESUME, false, pid).unwrap().0);
        assert_eq!(NtSuspendProcess(HANDLE(process.as_raw_handle())), 0);
    }
}

/// Cửa sổ ngoài cùng, kể cả đang ẩn.
#[derive(Debug, Clone)]
pub struct Window {
    #[cfg(test)]
    handle: HWND,
    pub pid: u32,
    pub visible: bool,
    pub title: String,
}

#[cfg(test)]
impl Window {
    /// Như khi người dùng bấm nút X.
    pub fn close(&self) {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
        let _ = unsafe { PostMessageW(Some(self.handle), WM_CLOSE, WPARAM(0), LPARAM(0)) };
    }

    /// Cửa sổ con theo chuỗi lớp lồng nhau.
    pub fn child(&self, classes: &[&str]) -> Result<HWND> {
        classes.iter().try_fold(self.handle, |parent, class| unsafe {
            FindWindowExW(Some(parent), None, &HSTRING::from(*class), PCWSTR::null())
        })
    }
}

/// Mọi cửa sổ ngoài cùng thuộc lớp `class`.
pub fn windows_of_class(class: &str) -> Vec<Window> {
    let class = HSTRING::from(class);
    let mut all = Vec::new();
    let mut last: Option<HWND> = None;
    while let Ok(window) = unsafe { FindWindowExW(None, last, &class, PCWSTR::null()) } {
        let mut title = [0u16; 512];
        unsafe { GetWindowTextW(window, &mut title) };
        all.push(Window {
            #[cfg(test)]
            handle: window,
            pid: pid_of(window),
            visible: unsafe { IsWindowVisible(window).as_bool() },
            title: text(&title),
        });
        last = Some(window);
    }
    all
}

fn pid_of(window: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
    pid
}

fn text(wide: &[u16]) -> String {
    let end = wide.iter().position(|&c| c == 0).unwrap_or(wide.len());
    String::from_utf16_lossy(&wide[..end])
}
