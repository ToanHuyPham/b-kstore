//! Test đổi tên, xếp thứ tự và chuyển Tài liệu trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::ImportTarget;
use crate::services::reader::Position;

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    book_id: i64,
    /// Mục đầu của Sách.
    first: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        let lib = Library::create_for_test(&library);
        let mut f = Fixture { dir, lib, book_id: 0, first: 0 };
        (f.book_id, f.first) = f.book("Học Docker");
        f
    }

    fn book(&mut self, title: &str) -> (i64, i64) {
        let b = self.lib.create_book(title, &BookInput { title: title.into(), ..Default::default() }).unwrap();
        (b.book.id, b.sections[0].id)
    }

    fn section(&mut self, title: &str) -> i64 {
        self.lib.create_section(self.book_id, title).unwrap().sections.last().unwrap().id
    }

    fn add(&mut self, section_id: i64, names: &[&str]) -> Vec<i64> {
        names
            .iter()
            .map(|name| {
                let path = self.dir.path().join(format!("{name}.md"));
                std::fs::write(&path, format!("Bài {name}.\n\nĐoạn hai của {name}.\n")).unwrap();
                let item = self.lib.import_begin(ImportTarget::SectionId(section_id), &[path]).unwrap().pop().unwrap();
                self.lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id
            })
            .collect()
    }

    /// Tên các Tài liệu trong Mục, theo thứ tự.
    fn titles(&self, book_id: i64, section_id: i64) -> String {
        let book = self.lib.book(book_id).unwrap();
        let s = book.sections.iter().find(|s| s.id == section_id).unwrap();
        s.documents.iter().map(|d| d.title.as_str()).collect::<Vec<_>>().join(" ")
    }

    fn here(&self) -> String {
        self.titles(self.book_id, self.first)
    }
}

#[test]
fn doi_ten_khong_dung_toi_file_goc_va_tim_duoc_ten_moi() {
    let mut f = Fixture::new();
    let id = f.add(f.first, &["a"])[0];
    let before = f.lib.open_document(id).unwrap();
    let book = f.lib.rename_document(id, "  Giới   thiệu Đocker ").unwrap();
    assert_eq!(book.sections[0].documents[0].title, "Giới thiệu Đocker");
    let after = f.lib.open_document(id).unwrap();
    assert_eq!((after.file_name, after.revision_id), (before.file_name, before.revision_id));
    assert_eq!(f.lib.search("gioi thieu docker", 50, 0).unwrap().results[0].document_id, Some(id));

    for title in ["", "  ", &"a".repeat(201)] {
        assert!(matches!(f.lib.rename_document(id, title), Err(Error::TitleInvalid { max: 200 })), "{title}");
    }
    assert!(f.lib.rename_document(id, &"ạ".repeat(200)).is_ok());
    assert!(matches!(f.lib.rename_document(999, "x"), Err(Error::DocumentNotFound(999))));
}

#[test]
fn doi_ten_khi_con_ban_nhap_thi_bam_xong_khong_ve_ten_cu() {
    let mut f = Fixture::new();
    let id = f.add(f.first, &["a"])[0];
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.save_draft(&s.session_id, "a", Some("Chữ mới.\n")).unwrap();
    f.lib.rename_document(id, "Tên mới").unwrap();
    assert_eq!(f.lib.begin_edit(id).unwrap().title, "Tên mới");

    // Tên đã sửa trong bản nháp thì giữ nguyên ở đó.
    f.lib.save_draft(&s.session_id, "Tên trong bản nháp", Some("Chữ mới.\n")).unwrap();
    f.lib.rename_document(id, "Tên khác").unwrap();
    assert_eq!(f.lib.begin_edit(id).unwrap().title, "Tên trong bản nháp");
}

#[test]
fn xep_thu_tu_trong_muc() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, b, c, d] = f.add(first, &["a", "b", "c", "d"])[..] else { panic!() };
    f.lib.move_documents(&[d], first, Some(b)).unwrap();
    assert_eq!(f.here(), "a d b c");
    f.lib.move_documents(&[a], first, None).unwrap();
    assert_eq!(f.here(), "d b c a");
    // Nhiều Tài liệu một lúc, theo thứ tự gửi lên. Đứng trước chính một cái đang chuyển cũng được.
    f.lib.move_documents(&[c, d], first, Some(d)).unwrap();
    assert_eq!(f.here(), "c d b a");
    f.lib.move_documents(&[b, a, b], first, Some(c)).unwrap();
    assert_eq!(f.here(), "b a c d");
}

#[test]
fn chuyen_sang_muc_va_sach_khac_thi_bookmark_va_cho_dang_doc_di_theo() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, b, c] = f.add(first, &["a", "b", "c"])[..] else { panic!() };
    let second = f.section("Nâng cao");
    f.add(second, &["x", "y"]);
    f.lib.move_documents(&[c], second, None).unwrap();
    assert_eq!((f.here(), f.titles(f.book_id, second)), ("a b".into(), "x y c".into()));

    let at = Position { char_offset: Some(9), ..Default::default() };
    let revision = f.lib.open_document(a).unwrap().revision_id;
    f.lib.add_bookmark(a, revision, at).unwrap();
    f.lib.save_reading(a, revision, Some(at), true).unwrap();
    let (other, inside) = f.book("Học Go");
    let z = f.add(inside, &["z"])[0];
    f.lib.move_documents(&[a, b], inside, Some(z)).unwrap();
    assert_eq!((f.here(), f.titles(other, inside)), ("".into(), "a b z".into()));
    let doc = f.lib.open_document(a).unwrap();
    assert_eq!((doc.book_id, doc.position, doc.bookmarks.len()), (other, at, 1));
    assert_eq!(doc.status, crate::services::ReadStatus::Done);
}

#[test]
fn cho_khong_con_thi_bao_loi_va_khong_doi_gi() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, b] = f.add(first, &["a", "b"])[..] else { panic!() };
    let second = f.section("Tạm");
    let t = f.add(second, &["t"])[0];
    assert!(matches!(f.lib.move_documents(&[b], first, Some(t)), Err(Error::DocumentNotFound(id)) if id == t));
    assert!(matches!(f.lib.move_documents(&[b, 999], first, Some(a)), Err(Error::DocumentNotFound(999))));
    f.lib.delete_section(second).unwrap();
    assert!(matches!(f.lib.move_documents(&[a], second, None), Err(Error::ItemInTrash)));
    assert!(matches!(f.lib.move_documents(&[t], first, None), Err(Error::DocumentInTrash)));
    assert!(matches!(f.lib.rename_document(t, "x"), Err(Error::DocumentInTrash)));
    assert_eq!(f.here(), "a b");
}
