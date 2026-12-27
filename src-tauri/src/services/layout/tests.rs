//! Test với Office giả. Office thật test ở `platform/windows/office/tests.rs`.

use std::cell::RefCell;
use std::path::Path;

use super::*;
use crate::services::BookInput;
use crate::services::import::{ConvertedText, Converted, ImportItem, ImportTarget, ItemState};
use crate::services::reader::Position;

const PDF: &[u8] = b"%PDF-1.7 ban cua Office";

/// Office giả: ghi PDF, hoặc trả lỗi đã đặt sẵn.
#[derive(Default)]
struct FakeOffice(RefCell<Option<OfficeError>>);
// Test chạy một luồng.
unsafe impl Sync for FakeOffice {}
unsafe impl Send for FakeOffice {}

impl OfficePdf for FakeOffice {
    fn export_pdf(&self, source: &Path, _: OfficeFormat, pdf: &Path, timeout: Duration) -> Result<(), OfficeError> {
        assert!(source.is_file() && pdf.is_absolute() && timeout == Duration::from_secs(60));
        assert!(pdf.parent().unwrap().ends_with("tmp"), "PDF phải nằm trong tmp/: {pdf:?}");
        match self.0.borrow_mut().take() {
            Some(e) => Err(e),
            None => {
                std::fs::write(pdf, PDF).unwrap();
                Ok(())
            }
        }
    }

    fn shutdown(&self) {}
}

struct Fixture {
    _dir: tempfile::TempDir,
    lib: Library,
    section_id: i64,
    office: FakeOffice,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("BokStorage");
        std::fs::create_dir(&path).unwrap();
        let mut lib = Library::create_for_test(&path);
        let book = lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        Fixture { section_id: book.sections[0].id, _dir: dir, lib, office: FakeOffice::default() }
    }

    fn begin(&mut self, sample: &str) -> ImportItem {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let path = ["tests/mau-office", "mau"].map(|d| root.join(d).join(sample)).into_iter().find(|p| p.is_file()).unwrap();
        self.lib.import_begin(ImportTarget::SectionId(self.section_id), &[path]).unwrap().pop().unwrap()
    }

    fn accepted(&mut self, sample: &str) -> String {
        let item = self.begin(sample);
        assert!(matches!(item.state, ItemState::Ready), "{sample}: {:?}", item.state);
        item.item_id.unwrap()
    }

    fn layout(&mut self, item_id: &str) -> Result<Layout, Error> {
        let Some(plan) = self.lib.layout_plan(item_id)? else { return Ok(Layout::NotNeeded) };
        let made = plan.make(&self.office);
        self.lib.layout_accept(&plan, made)
    }

    fn fails_with(&mut self, e: OfficeError) {
        *self.office.0.borrow_mut() = Some(e);
    }

    /// Thêm hẳn một file, có hay không có Đúng bố cục. Trả về `id` Tài liệu.
    fn add(&mut self, sample: &str, converted: Option<Converted>) -> i64 {
        let id = self.accepted(sample);
        self.layout(&id).unwrap();
        self.lib.import_commit(&id, false, converted.as_ref(), None).unwrap().document.id
    }

    fn tmp_is_empty(&self) -> bool {
        std::fs::read_dir(files::tmp_dir(&self.lib.path)).unwrap().next().is_none()
    }

    fn count(&self, table: &str) -> i64 {
        self.lib.db.conn().query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0)).unwrap()
    }
}

fn slides() -> Option<Converted> {
    let texts = vec![ConvertedText { page_no: Some(2), body: "Doanh thu quý".into() }];
    Some(Converted { page_count: Some(3), texts, html: None })
}

fn html() -> Option<Converted> {
    Some(Converted { html: Some("<p>Chữ</p>".into()), ..Default::default() })
}

fn failed(app: OfficeApp) -> OfficeError {
    OfficeError::Failed { app, reason: "x".into() }
}

#[test]
fn pptx_ppt_doc_doc_bang_ban_pdf_co_so_trang_va_chu_de_tim() {
    for sample in ["powerpoint.pptx", "powerpoint.ppt", "word.doc"] {
        let mut f = Fixture::new();
        let id = f.accepted(sample);
        assert!(f.lib.import_layout_file(&id).is_none());
        // Chưa có PDF thì chưa ghi được, và file vẫn còn để làm tiếp.
        assert!(matches!(f.lib.import_commit(&id, false, slides().as_ref(), None), Err(Error::ConvertedInvalid(_))));
        assert_eq!(f.layout(&id).unwrap(), Layout::Ready);
        assert_eq!(std::fs::read(f.lib.import_layout_file(&id).unwrap()).unwrap(), PDF);
        assert_eq!(f.layout(&id).unwrap(), Layout::NotNeeded, "gọi lại thì không chuyển lần nữa");

        let doc = f.lib.import_commit(&id, false, slides().as_ref(), None).unwrap().document;
        assert_eq!(doc.page_count, Some(3));
        let opened = f.lib.open_document(doc.id).unwrap();
        assert_eq!((opened.modes, opened.view_mode), (vec![ViewMode::Layout], Some(ViewMode::Layout)), "{sample}");
        assert_eq!(opened.kind, if sample == "word.doc" { "word" } else { "slide" });
        assert_eq!(std::fs::read(f.lib.layout_file(opened.revision_id).unwrap().unwrap()).unwrap(), PDF);
        let row: (i64, String) =
            f.lib.db.conn().query_row("SELECT page_no, body FROM doc_texts", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!(row, (2, "Doanh thu quý".into()));
        assert!(f.tmp_is_empty());
    }
}

#[test]
fn pptx_ppt_doc_ma_office_khong_chuyen_duoc_thi_khong_them_va_khong_de_lai_file() {
    for (sample, app, ext) in
        [("powerpoint.pptx", OfficeApp::PowerPoint, "pptx"), ("powerpoint.ppt", OfficeApp::PowerPoint, "ppt"), ("word.doc", OfficeApp::Word, "doc")]
    {
        let mut f = Fixture::new();
        let id = f.accepted(sample);
        f.fails_with(OfficeError::NotInstalled(app));
        assert!(matches!(f.layout(&id), Err(Error::OfficeRequired { app: a, ext: e }) if a == app && e == ext));
        assert!(f.tmp_is_empty());
        for e in [failed(app), OfficeError::TimedOut(app)] {
            let id = f.accepted(sample);
            f.fails_with(e);
            assert!(matches!(f.layout(&id), Err(Error::OfficeFailed(a)) if a == app));
            assert!(matches!(f.lib.import_commit(&id, false, slides().as_ref(), None), Err(Error::ImportItemInvalid(_))));
        }
        assert!(f.tmp_is_empty());
        assert_eq!((f.count("documents"), f.count("blobs")), (0, 0));
    }
}

#[test]
fn docx_xlsx_xls_khong_co_office_van_them_duoc_chi_thieu_dung_bo_cuc() {
    for (sample, app) in [("mau.docx", OfficeApp::Word), ("mau.xlsx", OfficeApp::Excel), ("mau.xls", OfficeApp::Excel)] {
        for (e, expected) in [
            (OfficeError::NotInstalled(app), Layout::NotInstalled(app)),
            (OfficeError::NoPrinter, Layout::NoPrinter),
            (OfficeError::TimedOut(app), Layout::Failed(app)),
            (failed(app), Layout::Failed(app)),
        ] {
            let mut f = Fixture::new();
            let id = f.accepted(sample);
            f.fails_with(e);
            assert_eq!(f.layout(&id).unwrap(), expected);
            let converted = (app == OfficeApp::Word).then(html).flatten();
            let doc = f.lib.import_commit(&id, false, converted.as_ref(), None).unwrap().document;
            let opened = f.lib.open_document(doc.id).unwrap();
            assert_eq!((opened.modes, opened.view_mode), (vec![ViewMode::Flow], Some(ViewMode::Flow)));
            assert!(f.lib.layout_file(opened.revision_id).unwrap().is_none());
            assert!(matches!(f.lib.set_view_mode(doc.id, ViewMode::Layout), Err(Error::ViewModeInvalid)));
        }
    }
}

#[test]
fn word_co_hai_che_do_nho_che_do_da_chon_va_cho_dang_doc_cua_tung_che_do() {
    let mut f = Fixture::new();
    let id = f.add("mau.docx", html());
    let opened = f.lib.open_document(id).unwrap();
    assert_eq!((opened.modes, opened.view_mode), (vec![ViewMode::Flow, ViewMode::Layout], Some(ViewMode::Flow)), "mặc định Dễ đọc");
    assert!(f.lib.view_html(opened.revision_id).unwrap().unwrap().contains("Chữ"));

    f.lib.save_reading_now(id, Some(Position { char_offset: Some(2), ..Default::default() }), false).unwrap();
    f.lib.set_view_mode(id, ViewMode::Layout).unwrap();
    f.lib.save_reading_now(id, Some(Position { page_no: Some(4), ratio: Some(0.5), ..Default::default() }), false).unwrap();
    let again = f.lib.open_document(id).unwrap();
    assert_eq!(again.view_mode, Some(ViewMode::Layout));
    assert_eq!((again.position.page_no, again.position.char_offset), (Some(4), Some(2)));
}

#[test]
fn bang_tinh_doi_che_do_thi_quen_cho_cu_vi_sheet_khac_trang() {
    let mut f = Fixture::new();
    let id = f.add("mau.xlsx", None);
    let opened = f.lib.open_document(id).unwrap();
    assert_eq!(opened.modes, [ViewMode::Flow, ViewMode::Layout]);
    assert!(!opened.sheets.is_empty());
    let at = Position { page_no: Some(1), ratio: Some(0.25), ..Default::default() };
    f.lib.save_reading_now(id, Some(at), false).unwrap();
    f.lib.set_view_mode(id, ViewMode::Flow).unwrap();
    assert_eq!(f.lib.open_document(id).unwrap().position, at, "chọn lại đúng chế độ đang dùng thì không mất gì");
    f.lib.set_view_mode(id, ViewMode::Layout).unwrap();
    assert_eq!(f.lib.open_document(id).unwrap().position, Position::default());
    // Nút Đọc tiếp không được ghi "Sheet 7/3" từ số Trang của bản PDF.
    f.lib.save_reading_now(id, Some(Position { page_no: Some(7), ..Default::default() }), false).unwrap();
    let next = f.lib.home().unwrap().continue_reading.unwrap();
    assert_eq!((next.page_no, next.page_count), (None, None));
}

#[test]
fn bo_file_hay_mo_lai_app_luc_office_dang_chay_thi_khong_de_lai_pdf() {
    let mut f = Fixture::new();
    let id = f.accepted("powerpoint.pptx");
    let plan = f.lib.layout_plan(&id).unwrap().unwrap();
    let made = plan.make(&f.office);
    f.lib.import_cancel(std::slice::from_ref(&id));
    assert!(matches!(f.lib.layout_accept(&plan, made), Err(Error::ImportItemInvalid(_))));
    assert!(f.tmp_is_empty());

    let id = f.accepted("mau.docx");
    f.layout(&id).unwrap();
    f.lib.import_cancel(&[id]);
    assert!(f.tmp_is_empty());
}

#[test]
fn csv_pdf_md_khong_can_office() {
    let mut f = Fixture::new();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.csv");
    std::fs::write(&path, "a,b\n1,2\n").unwrap();
    let item = f.lib.import_begin(ImportTarget::SectionId(f.section_id), &[path]).unwrap().pop().unwrap();
    assert!(f.lib.layout_plan(&item.item_id.unwrap()).unwrap().is_none());
    assert!(view_modes("pdf", "a.pdf", false).is_empty());
}

#[test]
fn pptx_co_password_hay_sai_loai_thi_tu_choi_truoc_khi_goi_office() {
    let mut f = Fixture::new();
    assert!(matches!(f.begin("powerpoint-password.pptx").state, ItemState::Rejected(Error::FilePassword)));
    let dir = tempfile::tempdir().unwrap();
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office");
    for (from, to, expected) in [
        ("word.docx", "a.pptx", "PowerPoint"),
        ("powerpoint.pptx", "a.docx", "Word"),
        ("excel.xls", "a.doc", "Word"),
        ("word.doc", "a.ppt", "PowerPoint"),
        ("powerpoint.pptx", "a.ppt", "PowerPoint"),
    ] {
        let path = dir.path().join(to);
        std::fs::copy(samples.join(from), &path).unwrap();
        let item = f.lib.import_begin(ImportTarget::SectionId(f.section_id), &[path]).unwrap().pop().unwrap();
        match item.state {
            ItemState::Rejected(Error::FileTypeMismatch { expected: e }) => assert_eq!(e, expected, "{from} → {to}"),
            other => panic!("{from} → {to}: {other:?}"),
        }
    }
    assert!(f.tmp_is_empty());
}

/// .doc, .ppt có password: đặt đúng dấu hiệu trong file mẫu, vì bộ mẫu không có sẵn.
#[test]
fn doc_ppt_co_password_thi_bao_ngay() {
    use std::io::{Seek, SeekFrom, Write};
    let mut f = Fixture::new();
    let dir = tempfile::tempdir().unwrap();
    let samples = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office");
    for (name, stream, at, bytes) in [
        ("word.doc", "WordDocument", 11, &[1u8][..]),
        ("powerpoint.ppt", "Current User", 12, &0xF3D1_C4DF_u32.to_le_bytes()[..]),
    ] {
        let path = dir.path().join(name);
        std::fs::write(&path, std::fs::read(samples.join(name)).unwrap()).unwrap();
        let mut package = cfb::open_rw(&path).unwrap();
        let mut s = package.open_stream(stream).unwrap();
        s.seek(SeekFrom::Start(at)).unwrap();
        s.write_all(bytes).unwrap();
        s.flush().unwrap();
        drop(s);
        drop(package);
        let item = f.lib.import_begin(ImportTarget::SectionId(f.section_id), &[path]).unwrap().pop().unwrap();
        assert!(matches!(item.state, ItemState::Rejected(Error::FilePassword)), "{name}: {:?}", item.state);
    }
}
