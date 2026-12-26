//! Đúng bố cục: nhờ Office trên máy tạo bản PDF lúc thêm file (US-46), và chế độ xem đã chọn (US-16, US-42).
//!
//! Ba bước như `import_begin`: `layout_plan` lấy thông tin lúc còn khóa Thư viện, `LayoutPlan::make` gọi Office khi
//! đã nhả khóa, `layout_accept` gắn bản PDF vào file đang thêm. PDF nằm trong `tmp/` cho tới khi `import_commit`
//! chuyển vào `views/{revision_id}/`, nên tắt app giữa chừng không để lại gì ngoài phần được dọn lần mở sau.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::settings::{self, OFFICE_TIMEOUT_SECONDS};
use super::{Error, Library};
use crate::files;
use crate::platform::{OfficeApp, OfficeError, OfficeFormat, OfficePdf};
use crate::store::reader as reader_sql;

/// Bản PDF do Office tạo, trong thư mục Bản đọc.
pub const FILE: &str = "layout.pdf";

/// Cách xem Word, Excel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ViewMode {
    /// Dễ đọc: chữ tự co, hoặc bảng của app.
    Flow,
    /// Đúng bố cục: bản PDF do Office tạo.
    Layout,
}

impl ViewMode {
    fn as_str(self) -> &'static str {
        match self {
            ViewMode::Flow => "flow",
            ViewMode::Layout => "layout",
        }
    }
}

/// Những gì cần để gọi Office khi đã nhả khóa Thư viện.
#[derive(Debug, Clone)]
pub struct LayoutPlan {
    item_id: String,
    library_dir: PathBuf,
    source: PathBuf,
    format: OfficeFormat,
    pdf: PathBuf,
    timeout: Duration,
}

impl LayoutPlan {
    /// Gọi Office. Chặn luồng gọi tới khi có PDF, hết giờ hay lỗi.
    pub fn make(&self, office: &dyn OfficePdf) -> Result<(), OfficeError> {
        office.export_pdf(&self.source, self.format, &self.pdf, self.timeout)
    }

    pub fn app(&self) -> OfficeApp {
        self.format.app()
    }

    /// Xóa không được thì lần mở sau dọn.
    fn discard(&self) {
        let _ = files::remove(&self.pdf);
    }
}

/// Kết quả với file vẫn thêm được dù không có Đúng bố cục (.docx, .xlsx, .xls).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Layout {
    Ready,
    /// Loại này không có Đúng bố cục.
    NotNeeded,
    NotInstalled(OfficeApp),
    /// Excel chỉ tạo được PDF khi Windows có máy in.
    NoPrinter,
    Failed(OfficeApp),
}

/// Loại này chỉ đọc được bằng bản PDF, nên Office không chuyển được thì không thêm.
pub(super) fn only_layout(format: Option<OfficeFormat>) -> bool {
    matches!(format, Some(OfficeFormat::Doc | OfficeFormat::Pptx | OfficeFormat::Ppt))
}

/// Các chế độ xem của một Tài liệu. Loại khác Word, Excel, PowerPoint thì trống.
pub(super) fn view_modes(kind: &str, file_name: &str, has_layout: bool) -> Vec<ViewMode> {
    let flow = match kind {
        "word" => !file_name.to_lowercase().ends_with(".doc"),
        "sheet" => true,
        "slide" => false,
        _ => return Vec::new(),
    };
    [(flow, ViewMode::Flow), (has_layout, ViewMode::Layout)].into_iter().filter_map(|(has, m)| has.then_some(m)).collect()
}

/// Chế độ đang dùng: chế độ đã chọn nếu Tài liệu có, không thì chế độ đầu tiên.
pub(super) fn current_mode(modes: &[ViewMode], chosen: Option<&str>) -> Option<ViewMode> {
    modes.iter().copied().find(|m| Some(m.as_str()) == chosen).or_else(|| modes.first().copied())
}

impl Library {
    /// Bước đầu của `import_layout`. `None` khi loại này không cần Office, hoặc đã có PDF rồi.
    pub fn layout_plan(&self, item_id: &str) -> Result<Option<LayoutPlan>, Error> {
        let p = self.pending(item_id)?;
        let Some(format) = p.office.filter(|_| !p.layout) else { return Ok(None) };
        Ok(Some(LayoutPlan {
            item_id: item_id.to_owned(),
            library_dir: self.path.clone(),
            source: p.tmp.clone(),
            format,
            pdf: files::tmp_dir(&self.path).join(format!("layout-{}.pdf", uuid::Uuid::new_v4())),
            timeout: Duration::from_secs(settings::read(self.db.conn(), OFFICE_TIMEOUT_SECONDS)?),
        }))
    }

    /// Bước cuối: gắn PDF vào file đang thêm. .doc, .pptx, .ppt không có PDF thì bỏ luôn file và báo lỗi.
    pub fn layout_accept(&mut self, plan: &LayoutPlan, made: Result<(), OfficeError>) -> Result<Layout, Error> {
        if plan.library_dir != self.path || self.pending(&plan.item_id).is_err() {
            // Người dùng đã bỏ file này, hoặc mở Thư viện khác, trong lúc Office chạy.
            plan.discard();
            return Err(Error::ImportItemInvalid(plan.item_id.clone()));
        }
        let failed = match made {
            Ok(()) => {
                let attached = self.attach_layout(plan);
                if attached.is_err() {
                    plan.discard();
                }
                return attached.map(|()| Layout::Ready);
            }
            Err(OfficeError::NotInstalled(app)) => Layout::NotInstalled(app),
            Err(OfficeError::NoPrinter) => Layout::NoPrinter,
            Err(e) => {
                eprintln!("Không tạo được bản Đúng bố cục: {e}");
                Layout::Failed(plan.app())
            }
        };
        if !only_layout(Some(plan.format)) {
            return Ok(failed);
        }
        self.import_cancel(std::slice::from_ref(&plan.item_id));
        Err(match failed {
            Layout::NotInstalled(app) => Error::OfficeRequired { app, ext: plan.format.extension() },
            _ => Error::OfficeFailed(plan.app()),
        })
    }

    fn attach_layout(&mut self, plan: &LayoutPlan) -> Result<(), Error> {
        let library_dir = self.path.clone();
        let p = self.pending_mut(&plan.item_id)?;
        let dir = p.view_dir(&library_dir)?;
        std::fs::rename(&plan.pdf, dir.join(FILE)).map_err(|e| Error::Io { path: plan.pdf.clone(), reason: e.to_string() })?;
        p.layout = true;
        Ok(())
    }

    /// Bản PDF của file đang thêm, để pdf.js đọc số Trang và chữ.
    pub fn import_layout_file(&self, item_id: &str) -> Option<PathBuf> {
        let p = self.pending(item_id).ok()?;
        p.ready_view().filter(|_| p.layout).map(|dir| dir.join(FILE))
    }

    /// Bản PDF do Office tạo của bản `revision_id`, cho `bookdoc://layout/`.
    pub fn layout_file(&self, revision_id: i64) -> Result<Option<PathBuf>, Error> {
        let has = reader_sql::has_layout(self.db.conn(), revision_id)?.unwrap_or(false);
        Ok(has.then(|| files::view_dir(&self.path, revision_id).join(FILE)))
    }

    /// Nhớ chế độ xem đã chọn cho Tài liệu.
    pub fn set_view_mode(&mut self, id: i64, mode: ViewMode) -> Result<(), Error> {
        let tx = self.db.transaction()?;
        let row = super::reader::live_document(&tx, id)?;
        let modes = view_modes(&row.kind, &row.file_name, row.has_layout);
        if !modes.contains(&mode) {
            return Err(Error::ViewModeInvalid);
        }
        // Với bảng tính, `page_no` ở Dễ đọc là thứ tự sheet, ở Đúng bố cục là số Trang: đổi chế độ thì chỗ cũ hết nghĩa.
        let forget = row.kind == "sheet" && current_mode(&modes, row.view_mode.as_deref()) != Some(mode);
        reader_sql::set_view_mode(&tx, id, mode.as_str(), forget)?;
        Ok(tx.commit()?)
    }
}

#[cfg(test)]
mod tests;
