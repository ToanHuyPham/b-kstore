//! Gọi một app qua COM kiểu late binding (IDispatch): tên hàm và tên tham số viết như trong tài liệu
//! của Office, không cần type library lúc build.

use std::mem::ManuallyDrop;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{DISP_E_EXCEPTION, RPC_E_CALL_CANCELED, RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER};
use windows::Win32::System::Com::{
    CLSCTX_LOCAL_SERVER, CLSIDFromProgID, COINIT_MULTITHREADED, CoCancelCall, CoCreateInstance, CoEnableCallCancellation,
    CoInitializeEx, CoUninitialize, DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS,
    EXCEPINFO, IDispatch,
};
use windows::Win32::System::Ole::DISPID_PROPERTYPUT;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::System::Variant::VARIANT;
use windows::core::{BSTR, Error, GUID, HRESULT, HSTRING, PCWSTR, Result};

/// Excel báo lỗi type library khi máy đặt vùng khác tiếng Anh, trừ khi gọi bằng en-US.
const EN_US: u32 = 0x0409;
const RETRY_AFTER: Duration = Duration::from_millis(100);

/// Luồng này dùng COM (MTA) cho tới khi giá trị bị hủy. Mọi [`Obj`] phải hủy trước nó.
pub struct Apartment(());

impl Apartment {
    pub fn enter() -> Result<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let apartment = Apartment(());
            CoEnableCallCancellation(None)?;
            Ok(apartment)
        }
    }
}

impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

/// Luồng đang gọi COM, để luồng khác hủy được lời gọi đang chờ của nó.
#[derive(Clone, Copy)]
pub struct CallingThread(u32);

impl CallingThread {
    pub fn current() -> Self {
        CallingThread(unsafe { GetCurrentThreadId() })
    }

    /// Hủy lời gọi COM mà luồng đó đang chờ, nếu có. App bên kia vẫn có thể làm nốt việc.
    pub fn cancel_call(self) {
        // Lỗi ở đây nghĩa là lúc này không có lời gọi nào để hủy.
        let _ = unsafe { CoCancelCall(self.0, 0) };
    }
}

/// Khi nào thì thôi gọi: bị luồng khác bảo dừng, hoặc quá giờ.
pub struct Limit {
    stopped: AtomicBool,
    until: Option<Instant>,
}

impl Limit {
    /// Gọi tới khi có ai gọi `stop`.
    pub fn until_stopped() -> Arc<Self> {
        Arc::new(Limit { stopped: AtomicBool::new(false), until: None })
    }

    pub fn for_time(time: Duration) -> Arc<Self> {
        Arc::new(Limit { stopped: AtomicBool::new(false), until: Some(Instant::now() + time) })
    }

    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
    }

    pub fn reached(&self) -> bool {
        self.stopped.load(Ordering::SeqCst) || self.until.is_some_and(|t| Instant::now() >= t)
    }
}

/// Một đối tượng của app bên kia.
#[derive(Clone)]
pub struct Obj {
    disp: IDispatch,
    limit: Arc<Limit>,
}

impl Obj {
    /// Mở app theo ProgID, ví dụ `Word.Application`, hoặc nối vào app đang chạy nếu app chỉ có một tiến trình.
    pub fn create(prog_id: &str, limit: &Arc<Limit>) -> Result<Self> {
        let disp = unsafe {
            let class = CLSIDFromProgID(&HSTRING::from(prog_id))?;
            CoCreateInstance(&class, None, CLSCTX_LOCAL_SERVER)?
        };
        Ok(Obj { disp, limit: limit.clone() })
    }

    /// File `path` đang mở trong một app Office bất kỳ, do ai mở cũng được.
    #[cfg(test)]
    pub fn open_file(path: &std::path::Path, limit: &Arc<Limit>) -> Result<Self> {
        let disp = unsafe { windows::Win32::System::Com::CoGetObject(&HSTRING::from(path), None)? };
        Ok(Obj { disp, limit: limit.clone() })
    }

    /// Đối tượng nằm sau một cửa sổ của Office, ví dụ khung soạn `_WwG` của Word cho đối tượng `Window`.
    #[cfg(test)]
    pub fn behind_window(window: windows::Win32::Foundation::HWND, limit: &Arc<Limit>) -> Result<Self> {
        use windows::Win32::UI::Accessibility::AccessibleObjectFromWindow;
        use windows::Win32::UI::WindowsAndMessaging::OBJID_NATIVEOM;
        use windows::core::Interface;
        let mut found = std::ptr::null_mut();
        let disp = unsafe {
            AccessibleObjectFromWindow(window, OBJID_NATIVEOM.0 as u32, &IDispatch::IID, &mut found)?;
            IDispatch::from_raw(found)
        };
        Ok(Obj { disp, limit: limit.clone() })
    }

    /// Cùng đối tượng, gọi theo giới hạn khác.
    pub fn with_limit(&self, limit: &Arc<Limit>) -> Self {
        Obj { disp: self.disp.clone(), limit: limit.clone() }
    }

    pub fn get(&self, property: &str) -> Result<VARIANT> {
        self.invoke(property, DISPATCH_PROPERTYGET, &[])
    }

    pub fn get_i32(&self, property: &str) -> Result<i32> {
        i32::try_from(&self.get(property)?)
    }

    pub fn get_string(&self, property: &str) -> Result<String> {
        Ok(BSTR::try_from(&self.get(property)?)?.to_string())
    }

    pub fn get_obj(&self, property: &str) -> Result<Obj> {
        Ok(Obj { disp: IDispatch::try_from(&self.get(property)?)?, limit: self.limit.clone() })
    }

    pub fn set(&self, property: &str, value: impl Into<VARIANT>) -> Result<()> {
        self.invoke(property, DISPATCH_PROPERTYPUT, &[("", value.into())]).map(drop)
    }

    /// Gọi hàm với tham số có tên, bỏ qua kết quả.
    pub fn call(&self, method: &str, args: &[(&str, VARIANT)]) -> Result<()> {
        self.invoke(method, DISPATCH_METHOD, args).map(drop)
    }

    /// Gọi hàm trả về một đối tượng khác.
    pub fn call_obj(&self, method: &str, args: &[(&str, VARIANT)]) -> Result<Obj> {
        let result = self.invoke(method, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args)?;
        Ok(Obj { disp: IDispatch::try_from(&result)?, limit: self.limit.clone() })
    }

    fn invoke(&self, name: &str, flags: DISPATCH_FLAGS, args: &[(&str, VARIANT)]) -> Result<VARIANT> {
        let put = flags == DISPATCH_PROPERTYPUT;
        // Gán thuộc tính thì tham số duy nhất có mã riêng, không tra theo tên.
        let names: Vec<HSTRING> = std::iter::once(name)
            .chain(args.iter().map(|(n, _)| *n).filter(|_| !put))
            .map(HSTRING::from)
            .collect();
        let names: Vec<PCWSTR> = names.iter().map(|n| PCWSTR(n.as_ptr())).collect();
        let mut ids = vec![0i32; names.len()];
        self.patiently(|| unsafe {
            self.disp.GetIDsOfNames(&GUID::zeroed(), names.as_ptr(), names.len() as u32, EN_US, ids.as_mut_ptr())
        })?;
        let id = ids[0];
        if put {
            ids.push(DISPID_PROPERTYPUT);
        }
        let mut values: Vec<VARIANT> = args.iter().map(|(_, v)| v.clone()).collect();
        let params = DISPPARAMS {
            rgvarg: values.as_mut_ptr(),
            rgdispidNamedArgs: ids[1..].as_mut_ptr(),
            cArgs: values.len() as u32,
            cNamedArgs: values.len() as u32,
        };
        self.patiently(|| {
            let mut result = VARIANT::default();
            let mut exception = EXCEPINFO::default();
            let called = unsafe {
                self.disp.Invoke(id, &GUID::zeroed(), EN_US, flags, &params, Some(&mut result), Some(&mut exception), None)
            };
            called.map(|()| result).map_err(|e| describe(e, &mut exception))
        })
    }

    /// Gọi lại khi app đang bận (người dùng đang gõ, đang có hộp thoại), tới giới hạn thì thôi.
    fn patiently<T>(&self, mut call: impl FnMut() -> Result<T>) -> Result<T> {
        loop {
            if self.limit.reached() {
                return Err(RPC_E_CALL_CANCELED.into());
            }
            match call() {
                Err(e) if [RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER].contains(&e.code()) => {
                    std::thread::sleep(RETRY_AFTER);
                }
                done => return done,
            }
        }
    }
}

/// Lấy câu báo lỗi của chính app bên kia, nếu có.
fn describe(e: Error, exception: &mut EXCEPINFO) -> Error {
    let texts = [&mut exception.bstrSource, &mut exception.bstrDescription, &mut exception.bstrHelpFile]
        .map(|b| ManuallyDrop::into_inner(std::mem::replace(b, ManuallyDrop::new(BSTR::new()))));
    if e.code() != DISP_E_EXCEPTION {
        return e;
    }
    let code = if exception.scode == 0 { e.code() } else { HRESULT(exception.scode) };
    Error::new(code, texts[1].to_string())
}
