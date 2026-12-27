//! Test Thùng rác trên Thư viện mẫu trong %TEMP%.

use std::path::PathBuf;

use super::*;
use crate::services::import::{ImportTarget, ItemState};
use crate::services::reader::Position;
use crate::services::{BookInput, ReadStatus};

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

    fn file(&self, name: &str, text: &str) -> PathBuf {
        let path = self.dir.path().join(name);
        std::fs::write(&path, text).unwrap();
        path
    }

    fn import(&mut self, target: ImportTarget, name: &str, text: &str) -> i64 {
        let path = self.file(name, text);
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id
    }

    /// Thêm các file `{tên}.md`, mỗi file một nội dung.
    fn add(&mut self, section_id: i64, names: &[&str]) -> Vec<i64> {
        names
            .iter()
            .map(|n| self.import(ImportTarget::SectionId(section_id), &format!("{n}.md"), &format!("Bài {n}.\n")))
            .collect()
    }

    fn replace(&mut self, id: i64, text: &str) {
        self.import(ImportTarget::DocumentId(id), "moi.md", text);
    }

    /// Mục lục đang dùng, ví dụ "Nội dung: a b, Nâng cao: c".
    fn toc(&self, book_id: i64) -> String {
        let book = self.lib.book(book_id).unwrap();
        let line = |s: &crate::services::books::Section| {
            [&[format!("{}:", s.title)][..], &s.documents.iter().map(|d| d.title.clone()).collect::<Vec<_>>()].concat().join(" ")
        };
        book.sections.iter().map(line).collect::<Vec<_>>().join(", ")
    }

    /// Các dòng của Thùng rác, ví dụ "section Nâng cao 2".
    fn lines(&self) -> Vec<String> {
        let show = |l: &TrashLine| {
            let n = if l.kind == "revision" { l.versions.len() as i64 } else { l.document_count };
            format!("{}{} {} {n}", if l.partial { "rest " } else { "" }, l.kind, l.label)
        };
        self.lib.trash_lines().unwrap().iter().map(show).collect()
    }

    fn all(&self) -> Vec<i64> {
        self.lib.trash_lines().unwrap().into_iter().flat_map(|l| l.trash_ids).collect()
    }

    fn count(&self, table: &str) -> i64 {
        self.lib.db.conn().query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0)).unwrap()
    }

    fn originals(&self) -> usize {
        files::original_hashes(&self.lib.path).len()
    }

    /// Như đã qua `days` ngày kể từ lượt xóa `trash_id`.
    fn wait(&self, trash_id: i64, days: u32) {
        let sql = "UPDATE trash_items SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at, '-' || ?2 || ' days'),
                   expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', expires_at, '-' || ?2 || ' days') WHERE id = ?1";
        self.lib.db.conn().execute(sql, [trash_id, days.into()]).unwrap();
    }

    /// Tắt app rồi mở lại.
    fn reopen(self) -> Self {
        let Fixture { dir, lib, book_id, first } = self;
        drop(lib);
        let lib = Library::reopen_for_test(&dir.path().join("BokStorage"));
        Fixture { dir, lib, book_id, first }
    }
}

#[test]
fn xoa_tai_lieu_roi_khoi_phuc_ve_dung_cho() {
    let mut f = Fixture::new();
    let [a, b, c] = f.add(f.first, &["a", "b", "c"])[..] else { panic!() };
    let at = Position { char_offset: Some(3), ..Default::default() };
    let revision = f.lib.open_document(b).unwrap().revision_id;
    f.lib.add_bookmark(b, revision, at).unwrap();
    f.lib.save_reading(b, revision, Some(at), true).unwrap();

    let t = f.lib.delete_documents(&[b]).unwrap();
    assert_eq!(f.toc(f.book_id), "Nội dung: a c");
    let line = f.lib.trash_lines().unwrap().remove(0);
    assert_eq!((line.kind.as_str(), line.label.as_str(), line.place.as_str(), line.document_count), ("document", "b", "Học Docker › Nội dung", 1));
    assert!(f.lib.search("bai b", 50, 0).unwrap().results.iter().all(|r| r.document_id != Some(b)));
    assert!(matches!(f.lib.delete_documents(&[b]), Err(Error::DocumentInTrash)));

    let done = f.lib.restore_trash(t, None).unwrap();
    assert_eq!((done.document_id, done.place.as_str()), (Some(b), "Học Docker › Nội dung"));
    assert_eq!((f.toc(f.book_id), f.count("trash_items")), ("Nội dung: a b c".into(), 0));
    let doc = f.lib.open_document(b).unwrap();
    assert_eq!((doc.position, doc.bookmarks.len(), doc.status), (at, 1, ReadStatus::Done));
    assert!(matches!(f.lib.restore_trash(t, None), Err(Error::TrashItemNotFound(_))));

    // Nhiều Tài liệu trong một lượt là một dòng. Một cái không xóa được thì không xóa cái nào.
    assert!(matches!(f.lib.delete_documents(&[a, 999]), Err(Error::DocumentNotFound(999))));
    let t = f.lib.delete_documents(&[c, a, c]).unwrap();
    assert_eq!((f.lines(), f.toc(f.book_id)), (vec!["document c 2".to_string()], "Nội dung: b".into()));
    f.lib.restore_trash(t, None).unwrap();
    assert_eq!(f.toc(f.book_id), "Nội dung: a b c");
}

#[test]
fn xoa_sach_la_mot_dong_khoi_phuc_du_muc_tai_lieu_da_xoa_rieng_van_o_lai() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, _] = f.add(first, &["a", "b"])[..] else { panic!() };
    let second = f.section("Nâng cao");
    f.add(second, &["c", "d"]);
    f.lib.delete_documents(&[a]).unwrap();

    let t = f.lib.delete_book(f.book_id).unwrap();
    assert_eq!(f.lines(), ["book Học Docker 3", "document a 1"]);
    assert!(f.lib.books(None).unwrap().is_empty());
    assert!(matches!(f.lib.book(f.book_id), Err(Error::BookNotFound(_))));
    assert!(matches!(f.lib.delete_book(f.book_id), Err(Error::BookNotFound(_))));

    let done = f.lib.restore_trash(t, None).unwrap();
    assert_eq!((done.book_id, done.section_id, done.place.as_str()), (f.book_id, None, "Học Docker"));
    assert_eq!(f.toc(f.book_id), "Nội dung: b, Nâng cao: c d");
    assert_eq!(f.lines(), ["document a 1"]);
}

#[test]
fn khoi_phuc_tai_lieu_khi_muc_va_sach_cung_da_xoa() {
    let mut f = Fixture::new();
    let first = f.first;
    f.add(first, &["a", "b"]);
    let second = f.section("Nâng cao");
    let [c, d, _] = f.add(second, &["c", "d", "e"])[..] else { panic!() };
    let td = f.lib.delete_documents(&[d]).unwrap();
    f.lib.delete_section(second).unwrap();
    let book = f.lib.delete_book(f.book_id).unwrap();
    assert_eq!(f.lines(), ["book Học Docker 2", "section Nâng cao 2", "document d 1"]);

    // Chỉ Mục, Sách và đúng Tài liệu đó trở lại. Mục "Nội dung" vẫn nằm trong dòng của Sách.
    let done = f.lib.restore_trash(td, None).unwrap();
    assert_eq!(done.place, "Học Docker › Nâng cao");
    assert_eq!(f.toc(f.book_id), "Nâng cao: d");
    assert_eq!(f.lines(), ["rest book Học Docker 2", "rest section Nâng cao 2"]);

    // Lấy riêng một Tài liệu ra khỏi dòng của Mục.
    let section = f.all()[1];
    f.lib.restore_trash(section, Some(c)).unwrap();
    assert_eq!((f.toc(f.book_id), f.lines()), ("Nâng cao: c d".into(), vec!["rest book Học Docker 2".into(), "rest section Nâng cao 1".into()]));
    assert!(matches!(f.lib.restore_trash(section, Some(c)), Err(Error::TrashItemNotFound(_))));

    // Khôi phục phần còn lại thì đủ như trước lúc xóa.
    f.lib.restore_trash(section, None).unwrap();
    f.lib.restore_trash(book, None).unwrap();
    assert_eq!((f.toc(f.book_id), f.count("trash_items")), ("Nội dung: a b, Nâng cao: c d e".into(), 0));
}

#[test]
fn khoi_phuc_muc_thi_sach_da_xoa_tro_lai_chi_kem_muc_do() {
    let mut f = Fixture::new();
    f.add(f.first, &["a"]);
    let second = f.section("Nâng cao");
    f.add(second, &["b"]);
    f.lib.delete_section(second).unwrap();
    f.lib.delete_book(f.book_id).unwrap();
    let section = f.all()[1];
    let done = f.lib.restore_trash(section, None).unwrap();
    assert_eq!((done.section_id, done.document_id, done.place.as_str()), (Some(second), None, "Học Docker"));
    assert_eq!((f.toc(f.book_id), f.lines()), ("Nâng cao: b".into(), vec!["rest book Học Docker 1".to_string()]));

    // Xóa hẳn phần còn lại thì Sách vừa trở lại không mất.
    f.lib.purge(&f.all()).unwrap();
    assert_eq!((f.toc(f.book_id), f.count("trash_items"), f.originals()), ("Nâng cao: b".into(), 0, 1));
}

#[test]
fn ban_cu_gom_mot_dong_moi_tai_lieu_va_khoi_phuc_tung_ban() {
    let mut f = Fixture::new();
    let [a, b] = f.add(f.first, &["a", "b"])[..] else { panic!() };
    f.replace(a, "Bản hai.\n");
    f.replace(a, "Bản ba.\n");
    f.replace(b, "Khác.\n");
    assert_eq!(f.lines(), ["revision b 1", "revision a 2"]);
    let line = f.lib.trash_lines().unwrap().remove(1);
    f.wait(line.versions[1].trash_id, 10);
    let line = f.lib.trash_lines().unwrap().remove(1);
    assert_eq!(line.expires_at, line.versions[1].expires_at, "hạn của bản sớm nhất");

    let done = f.lib.restore_trash(line.versions[1].trash_id, None).unwrap();
    assert_eq!((done.document_id, done.place.as_str()), (Some(a), "Học Docker › Nội dung"));
    assert_eq!(f.lines(), ["revision a 2", "revision b 1"]);

    // Bản cũ đi theo Tài liệu, nên không hiện riêng khi Tài liệu ở trong Thùng rác.
    f.lib.delete_documents(&[a]).unwrap();
    assert_eq!(f.lines(), ["document a 1", "revision b 1"]);
    // Xóa hẳn Tài liệu thì mất cả ba bản.
    let sure = f.lib.trash_lines().unwrap().remove(0).trash_ids;
    let gone = f.lib.purge(&sure).unwrap();
    assert_eq!((gone.document_count, gone.old_version_count), (1, 0));
    assert_eq!((f.count("revisions"), f.count("blobs"), f.count("trash_items"), f.originals()), (2, 2, 1, 2));
}

#[test]
fn xoa_han_sach_gom_ca_tai_lieu_nam_rieng_va_cau_hoi_dung_so() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, b] = f.add(first, &["a", "b"])[..] else { panic!() };
    f.replace(b, "Bản hai.\n");
    let cover = f.dir.path().join("bia.png");
    std::fs::write(&cover, b"\x89PNG\r\n\x1a\nbia").unwrap();
    f.lib.set_cover(f.book_id, Some(&cover)).unwrap();
    // Cùng nội dung với `a`, ở Sách khác: File gốc phải còn.
    let (other, inside) = f.book("Học Go");
    f.add(inside, &["a"]);
    f.lib.delete_documents(&[a]).unwrap();
    let t = f.lib.delete_book(f.book_id).unwrap();

    let sure = f.lib.purge_preview(&[t]).unwrap();
    let size = |s: &str| s.len() as u64;
    let bytes = size("Bài b.\n") + size("Bản hai.\n") + 11;
    assert_eq!(sure, Purged { document_count: 2, old_version_count: 0, size_bytes: bytes });
    assert_eq!((f.count("documents"), f.originals()), (3, 4), "hỏi thì chưa mất gì");

    assert_eq!(f.lib.purge(&[t]).unwrap(), sure);
    assert_eq!((f.count("books"), f.count("documents"), f.count("trash_items"), f.originals()), (1, 1, 0, 1));
    assert_eq!((f.count("doc_texts"), f.count("search_fts")), (1, 1));
    assert_eq!(f.toc(other), "Nội dung: a");
    let left = f.lib.trash_lines().unwrap();
    assert!(left.is_empty(), "{left:?}");
    // Dòng không còn thì thôi, ví dụ bấm hai lần.
    assert_eq!(f.lib.purge(&[t]).unwrap(), Purged::default());
}

#[test]
fn file_goc_con_tai_lieu_trong_thung_rac_dung_thi_chua_xoa() {
    let mut f = Fixture::new();
    let a = f.add(f.first, &["a"])[0];
    let again = f.add(f.first, &["a"])[0];
    let first = f.lib.delete_documents(&[a]).unwrap();
    let second = f.lib.delete_documents(&[again]).unwrap();
    assert_eq!(f.lib.purge(&[first]).unwrap().size_bytes, 0);
    assert_eq!(f.originals(), 1);
    f.lib.restore_trash(second, None).unwrap();
    assert!(!f.lib.open_document(again).unwrap().damaged);
    // Dọn sạch cả hai một lúc thì file mới mất.
    let both = f.lib.delete_documents(&[again]).unwrap();
    assert_eq!(f.lib.purge(&[both]).unwrap().size_bytes, "Bài a.\n".len() as u64);
    assert_eq!(f.originals(), 0);
}

#[test]
fn qua_30_ngay_thi_lan_mo_app_sau_xoa_han() {
    let mut f = Fixture::new();
    let [a, b, _] = f.add(f.first, &["a", "b", "c"])[..] else { panic!() };
    f.replace(b, "Bản hai.\n");
    let old = f.all()[0];
    let ta = f.lib.delete_documents(&[a]).unwrap();
    f.wait(ta, 29);
    f.wait(old, 30);
    let mut f = f.reopen();
    assert_eq!((f.lines(), f.originals()), (vec!["document a 1".to_string()], 3), "Bản cũ hết hạn, Tài liệu còn 1 ngày");
    f.wait(ta, 1);
    f = f.reopen();
    assert_eq!((f.lines().len(), f.originals(), f.count("documents")), (0, 2, 2));
    assert_eq!(f.toc(f.book_id), "Nội dung: b c");
}

#[test]
fn ban_nhap_dang_do_cua_tai_lieu_bi_xoa_han_cung_mat() {
    let mut f = Fixture::new();
    let a = f.add(f.first, &["a"])[0];
    let s = f.lib.begin_edit(a).unwrap();
    f.lib.save_draft(&s.session_id, "a", Some("Đang viết dở.\n")).unwrap();
    f.replace_fails(a);
    let t = f.lib.delete_documents(&[a]).unwrap();
    assert!(f.lib.home().unwrap().drafts.is_empty());
    f.lib.restore_trash(t, None).unwrap();
    assert_eq!(f.lib.home().unwrap().drafts.len(), 1, "khôi phục thì viết tiếp được");
    let t = f.lib.delete_documents(&[a]).unwrap();
    f.lib.purge(&[t]).unwrap();
    assert_eq!((f.count("edit_sessions"), f.count("documents"), f.originals()), (0, 0, 0));
}

impl Fixture {
    /// Đang sửa thì không Thay file được, để chắc bản nháp trong test là bản nháp thật.
    fn replace_fails(&mut self, id: i64) {
        let path = self.file("khac.md", "Khác.\n");
        assert!(matches!(self.lib.import_begin(ImportTarget::DocumentId(id), &[path]), Err(Error::DocumentEditing(_))));
    }
}

#[test]
fn them_lai_file_da_xoa_thi_chi_ra_dong_de_khoi_phuc() {
    let mut f = Fixture::new();
    let first = f.first;
    let [a, b] = f.add(first, &["a", "b"])[..] else { panic!() };
    let begin = |f: &mut Fixture, text: &str| {
        let path = f.file("lai.md", text);
        f.lib.import_begin(ImportTarget::SectionId(first), &[path]).unwrap().pop().unwrap().state
    };
    f.replace(b, "Bản hai.\n");
    let old = f.all()[0];
    let ItemState::InTrash(Some(copy)) = begin(&mut f, "Bài b.\n") else { panic!() };
    assert_eq!((copy.trash_id, copy.document_id, copy.title.as_str()), (old, None, "b"));

    let t = f.lib.delete_documents(&[a, b]).unwrap();
    let ItemState::InTrash(Some(copy)) = begin(&mut f, "Bài a.\n") else { panic!() };
    assert_eq!((copy.trash_id, copy.document_id), (t, Some(a)));
    // Bản cũ của Tài liệu đã xóa: phải khôi phục Tài liệu trước.
    assert!(matches!(begin(&mut f, "Bài b.\n"), ItemState::InTrash(None)));

    f.lib.restore_trash(t, Some(a)).unwrap();
    assert!(matches!(begin(&mut f, "Bài a.\n"), ItemState::Duplicate { .. }));
    assert_eq!(f.toc(f.book_id), "Nội dung: a");
}
