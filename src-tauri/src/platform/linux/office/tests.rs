//! Test với LibreOffice thật nên không chạy trong `cargo test` thường. Cách chạy: `cargo test office -- --ignored`

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::{LibreOffice, Soffice};
use crate::platform::{OfficeApp, OfficeEditor, OfficeError, OfficeFormat, OfficePdf};

const ENOUGH: Duration = Duration::from_secs(120);

fn sample(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office").join(name)
}

/// Chữ trong bản PDF, bỏ mọi khoảng trắng vì PDF ngắt chữ tùy ý.
fn text_of(pdf: &Path) -> String {
    pdf_extract::extract_text(pdf).unwrap().split_whitespace().collect()
}

#[test]
#[ignore = "cần LibreOffice"]
fn office_doi_moi_loai_file_ra_pdf_va_khong_de_lai_gi() {
    let dir = tempfile::tempdir().unwrap();
    let office = LibreOffice::default();
    for (name, format, want) in [
        ("word.docx", OfficeFormat::Docx, "Quyểnsáchmẫu"),
        ("word.doc", OfficeFormat::Doc, "Quyểnsáchmẫu"),
        ("excel.xlsx", OfficeFormat::Xlsx, "Quyểnsáchmẫu"),
        ("excel.xls", OfficeFormat::Xls, "Quyểnsáchmẫu"),
        ("powerpoint.pptx", OfficeFormat::Pptx, "Quyểnsáchmẫu"),
        ("powerpoint.ppt", OfficeFormat::Ppt, "Quyểnsáchmẫu"),
    ] {
        let pdf = dir.path().join("layout.pdf");
        let begin = Instant::now();
        office.export_pdf(&sample(name), format, &pdf, ENOUGH).unwrap();
        println!("{name}: {:?}", begin.elapsed());
        assert!(text_of(&pdf).contains(want), "{name}: {}", text_of(&pdf));
        std::fs::remove_file(&pdf).unwrap();
    }
    office.shutdown();
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0, "xóa bản chép và hồ sơ");
}

#[test]
#[ignore = "cần LibreOffice"]
fn office_khong_cho_macro_chay() {
    let dir = tempfile::tempdir().unwrap();
    for (name, format) in [("macro.doc", OfficeFormat::Doc), ("macro.xls", OfficeFormat::Xls)] {
        let pdf = dir.path().join("layout.pdf");
        LibreOffice::default().export_pdf(&sample(name), format, &pdf, ENOUGH).unwrap();
        assert!(!text_of(&pdf).contains("MACRODACHAY"), "{name}");
    }
}

#[test]
#[ignore = "cần LibreOffice"]
fn office_file_co_password_hay_hong_thi_bao_loi() {
    let dir = tempfile::tempdir().unwrap();
    let pdf = dir.path().join("layout.pdf");
    let office = LibreOffice::default();
    let made = office.export_pdf(&sample("word-password.docx"), OfficeFormat::Docx, &pdf, ENOUGH);
    assert!(matches!(made, Err(OfficeError::Failed { app: OfficeApp::Word, .. })), "{made:?}");
    assert!(!pdf.exists());
    // Sau một lần lỗi thì file sau vẫn đổi được.
    office.export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, ENOUGH).unwrap();
}

#[test]
#[ignore = "cần LibreOffice"]
fn office_qua_gio_thi_dung_va_khong_con_tien_trinh() {
    let dir = tempfile::tempdir().unwrap();
    let pdf = dir.path().join("layout.pdf");
    let office = LibreOffice::default();
    let made = office.export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, Duration::from_millis(200));
    assert!(matches!(made, Err(OfficeError::TimedOut(OfficeApp::Word))), "{made:?}");
    assert!(!pdf.exists());
    office.export_pdf(&sample("word.docx"), OfficeFormat::Docx, &pdf, ENOUGH).unwrap();
}

#[test]
fn khong_co_file_khoa_thi_la_chua_mo() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.docx");
    std::fs::write(&file, "chữ").unwrap();
    assert!(!Soffice.is_open(&file));
}
