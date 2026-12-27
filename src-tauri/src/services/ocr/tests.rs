//! Test đọc chữ trong ảnh trên Thư viện mẫu trong %TEMP%. Bộ đọc thật thử ở `platform/windows/ocr.rs`.

use super::*;
use crate::services::BookInput;
use crate::services::import::{Converted, ConvertedText, ImportTarget};

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    section_id: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        let mut lib = Library::create_for_test(&library);
        let book = lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        Fixture { dir, lib, section_id: book.sections[0].id }
    }

    /// PDF có `pages` Trang, chỉ các Trang trong `with_text` là có chữ. Trả về Tài liệu và bản.
    fn pdf(&mut self, target: ImportTarget, pages: u32, with_text: &[u32]) -> (i64, i64) {
        let path = self.dir.path().join("a.pdf");
        std::fs::write(&path, format!("%PDF-1.4\n% {pages} {with_text:?}\n%%EOF\n")).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        let texts = with_text.iter().map(|n| ConvertedText { page_no: Some(*n), body: "có sẵn".into() }).collect();
        let converted = Converted { page_count: Some(pages), texts, html: None };
        let id = self.lib.import_commit(item.item_id.as_deref().unwrap(), true, Some(&converted), None).unwrap().document.id;
        (id, live_document(self.lib.db.conn(), id).unwrap().revision_id)
    }

    fn found(&self, q: &str) -> Vec<Option<u32>> {
        self.lib.search(q, 50, 0).unwrap().results.iter().map(|r| r.page_no).collect()
    }
}

#[test]
fn doc_tung_trang_dung_giua_chung_lam_tiep_duoc() {
    let mut f = Fixture::new();
    let (id, rev) = f.pdf(ImportTarget::SectionId(f.section_id), 4, &[2]);
    assert_eq!(f.lib.ocr_pending(id, rev).unwrap(), [1, 3, 4]);
    assert_eq!(f.lib.open_document(id).unwrap().image_pages, 3);
    f.lib.add_ocr_text(id, rev, 3, "Huong dån cåu hinh måy Chü cho nguöi m6i\n").unwrap();
    f.lib.add_ocr_text(id, rev, 1, "  \n").unwrap();
    assert_eq!(f.lib.ocr_pending(id, rev).unwrap(), [4], "Trang không thấy chữ cũng tính là đã đọc");
    assert_eq!(f.found("cấu hình máy chủ cho người mới"), [Some(3)]);
    // Gửi lại Trang đã đọc, hay Trang có chữ sẵn, thì không ghi thêm.
    f.lib.add_ocr_text(id, rev, 3, "khac han").unwrap();
    f.lib.add_ocr_text(id, rev, 2, "khac han").unwrap();
    assert!(f.found("khac han").is_empty());
}

#[test]
fn pdf_scan_doc_xong_thi_het_dong_khong_tim_duoc() {
    let mut f = Fixture::new();
    let (id, rev) = f.pdf(ImportTarget::SectionId(f.section_id), 1, &[]);
    let has_text = |f: &Fixture| f.lib.book(1).unwrap().sections[0].documents[0].has_text;
    assert!(!has_text(&f));
    f.lib.add_ocr_text(id, rev, 1, "chu trong anh").unwrap();
    assert!(has_text(&f));
}

#[test]
fn doi_ban_file_giua_chung_thi_dung() {
    let mut f = Fixture::new();
    let (id, rev) = f.pdf(ImportTarget::SectionId(f.section_id), 2, &[]);
    let (_, new) = f.pdf(ImportTarget::DocumentId(id), 3, &[]);
    assert!(matches!(f.lib.add_ocr_text(id, rev, 1, "x"), Err(Error::RevisionNotFound(r)) if r == rev));
    assert_eq!(f.lib.ocr_pending(id, new).unwrap(), [1, 2, 3]);
}

#[test]
fn bo_dau_va_sua_so_doc_nham() {
    assert_eq!(tidy(" Tru6c khi cåi dät, h6a don 2026, k0ng IPv6 x64 Đỗ "), "Truoc khi cai dat, hoa don 2026, kong IPv6 x64 Do");
}
