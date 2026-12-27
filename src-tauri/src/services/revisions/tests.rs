//! Test Thay file và Bản cũ trên Thư viện mẫu trong %TEMP%.

use std::path::PathBuf;

use super::*;
use crate::files;
use crate::services::BookInput;
use crate::services::books::ReadStatus;
use crate::services::import::{Committed, Converted, ConvertedText, ImportItem, ImportTarget, ItemState, Kind};
use crate::services::reader::Position as At;

const V1: &str = "# Mở đầu\n\nĐoạn một.\n\nĐoạn hai.\n\nĐoạn ba.\n";

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    book_id: i64,
    section_id: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        let mut lib = Library::create_for_test(&library);
        let book = lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        Fixture { dir, lib, book_id: book.book.id, section_id: book.sections[0].id }
    }

    fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    fn begin(&mut self, target: ImportTarget, name: &str, bytes: &[u8]) -> ImportItem {
        let path = self.file(name, bytes);
        self.lib.import_begin(target, &[path]).unwrap().pop().unwrap()
    }

    fn commit(&mut self, item: &ImportItem) -> Result<Committed, Error> {
        // PDF mẫu: chữ đầu của file là số Trang.
        let converted = (item.kind == Some(Kind::Pdf)).then(|| {
            let pages = item.file_name.chars().filter(char::is_ascii_digit).collect::<String>().parse().unwrap();
            let texts = (1..=pages).map(|n| ConvertedText { page_no: Some(n), body: format!("Trang {n}") }).collect();
            Converted { page_count: Some(pages), texts, html: None }
        });
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, converted.as_ref(), None)
    }

    fn add(&mut self, name: &str, bytes: &[u8]) -> i64 {
        let item = self.begin(ImportTarget::SectionId(self.section_id), name, bytes);
        self.commit(&item).unwrap().document.id
    }

    fn replace(&mut self, id: i64, name: &str, bytes: &[u8]) -> Committed {
        let item = self.begin(ImportTarget::DocumentId(id), name, bytes);
        assert!(matches!(item.state, ItemState::Ready), "{:?}", item.state);
        self.commit(&item).unwrap()
    }

    /// Mở Tài liệu rồi đọc tới `at`.
    fn read_to(&mut self, id: i64, at: At) {
        self.lib.open_document(id).unwrap();
        self.lib.save_reading_now(id, Some(at), false).unwrap();
    }

    fn position(&self, id: i64) -> At {
        let p = live_document(self.lib.db.conn(), id).unwrap().position;
        At { page_no: p.page_no, ratio: p.ratio, time_ms: p.time_ms, char_offset: p.char_offset }
    }

    fn revision(&self, id: i64) -> i64 {
        live_document(self.lib.db.conn(), id).unwrap().revision_id
    }

    fn html(&self, revision_id: i64) -> String {
        self.lib.view_html(revision_id).unwrap().unwrap()
    }

    fn count(&self, sql: &str) -> i64 {
        self.lib.db.conn().query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn originals(&self) -> usize {
        files::original_hashes(&self.lib.path).len()
    }

    fn tmp_files(&self) -> usize {
        std::fs::read_dir(files::tmp_dir(&self.lib.path)).map_or(0, |d| d.count())
    }
}

fn pdf(seed: &str) -> Vec<u8> {
    format!("%PDF-1.4\n% {seed}\n%%EOF\n").into_bytes()
}

/// Vị trí ký tự của `what` trong `text`.
fn at(text: &str, what: &str) -> i64 {
    text[..text.find(what).unwrap()].chars().count() as i64
}

fn at_char(n: i64) -> At {
    At { char_offset: Some(n), ..Default::default() }
}

fn at_page(page_no: i64, ratio: f64) -> At {
    At { page_no: Some(page_no), ratio: Some(ratio), ..Default::default() }
}

#[test]
fn thay_file_giu_ten_thu_tu_trang_thai_doc_ban_cu_vao_thung_rac_30_ngay() {
    let mut f = Fixture::new();
    let (a, b, c) = (f.add("a.md", b"# A"), f.add("b.md", V1.as_bytes()), f.add("c.md", b"# C"));
    f.lib.set_read_status(b, ReadStatus::Done).unwrap();
    let old = f.revision(b);

    // Loại khác cũng được, và tên Tài liệu không theo tên file mới.
    let done = f.replace(b, "moi 3.pdf", &pdf("moi"));
    assert_eq!((done.document.id, done.document.title.as_str(), done.document.position), (b, "b", 2));
    assert_eq!((done.document.kind, done.document.status, done.lost_bookmarks), (Kind::Pdf, ReadStatus::Done, 0));

    let docs = &f.lib.book(f.book_id).unwrap().sections[0].documents;
    assert_eq!(docs.iter().map(|d| d.id).collect::<Vec<_>>(), [a, b, c]);
    let opened = f.lib.open_document(b).unwrap();
    assert_eq!((opened.kind.as_str(), opened.page_count, opened.file_name.as_str()), ("pdf", Some(3), "moi 3.pdf"));
    assert_eq!(opened.status, ReadStatus::Done);

    let olds = f.lib.old_versions(b).unwrap();
    assert_eq!(olds.len(), 1);
    assert_eq!((olds[0].revision_id, olds[0].kind.as_str(), olds[0].reason.as_str()), (old, "md", "replaced"));
    assert_eq!(f.count("SELECT CAST(round(julianday(expires_at) - julianday(deleted_at)) AS INTEGER) FROM trash_items"), 30);
    assert_eq!(f.count("SELECT count(*) FROM trash_items WHERE label = 'b' AND place = 'Học Docker › Nội dung'"), 1);
    assert!(f.html(old).contains("Đoạn hai."), "Bản cũ vẫn đọc được");
}

#[test]
fn giong_het_ban_dang_dung_thi_bao_va_khong_doi_gi() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let item = f.begin(ImportTarget::DocumentId(id), "ten khac.md", V1.as_bytes());
    assert!(matches!(item.state, ItemState::Rejected(Error::SameFile)));
    assert!(item.item_id.is_none());
    assert!(f.lib.old_versions(id).unwrap().is_empty());
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn file_goc_hong_thi_thay_bang_dung_file_do_la_lay_lai_duoc() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let library = f.dir.path().join("BokStorage");
    let hash = files::sha256_hex(V1.as_bytes());
    let original = files::original_path(&library, &hash);
    // Mất hẳn, rồi còn đó mà sai nội dung.
    for broken in [None, Some("x".repeat(V1.len()))] {
        files::remove_original(&library, &hash).unwrap();
        if let Some(text) = broken {
            std::fs::write(&original, text).unwrap();
        }
        f.replace(id, "a.md", V1.as_bytes());
        assert_eq!(std::fs::read_to_string(&original).unwrap(), V1);
        assert!(std::fs::metadata(&original).unwrap().permissions().readonly());
        assert!(f.lib.old_versions(id).unwrap().is_empty(), "không sinh ra Bản cũ");
        assert_eq!(f.tmp_files(), 0);
    }
}

#[test]
fn them_lai_file_dang_co_ban_hong_thi_lay_ban_tot() {
    let mut f = Fixture::new();
    f.add("a.md", V1.as_bytes());
    let library = f.dir.path().join("BokStorage");
    let hash = files::sha256_hex(V1.as_bytes());
    files::remove_original(&library, &hash).unwrap();
    std::fs::write(files::original_path(&library, &hash), "hong").unwrap();
    f.add("b.md", V1.as_bytes());
    assert!(files::is_original_intact(&library, &hash));
}

#[test]
fn trung_file_cho_khac_hay_trung_ban_cu_thi_van_thay_khong_hoi() {
    let mut f = Fixture::new();
    let (a, _) = (f.add("a.md", b"# A"), f.add("b.md", b"# B"));
    f.replace(a, "b.md", b"# B");
    f.replace(a, "a.md", b"# A");
    assert_eq!(f.lib.old_versions(a).unwrap().len(), 2);
    assert_eq!(f.originals(), 2, "nội dung giống nhau vẫn một File gốc");
}

#[test]
fn file_moi_qua_dung_cac_buoc_kiem_nhu_them_file() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let old = f.revision(id);
    for (name, bytes, code) in [("a.exe", b"MZ".as_slice(), "loại"), ("a.pdf", b"khong phai pdf", "sai đuôi"), ("a.md", b"", "trống")] {
        let item = f.begin(ImportTarget::DocumentId(id), name, bytes);
        assert!(matches!(item.state, ItemState::Rejected(_)), "{code}");
    }
    // PDF có password: giao diện mới biết.
    let item = f.begin(ImportTarget::DocumentId(id), "khoa 1.pdf", &pdf("khoa"));
    let failure = Some(crate::services::import::ConvertFailure::Password);
    let e = f.lib.import_commit(item.item_id.as_deref().unwrap(), false, None, failure);
    assert!(matches!(e, Err(Error::FilePassword)));
    assert_eq!((f.revision(id), f.tmp_files(), f.originals()), (old, 0, 1));

    let two = [f.file("x.md", b"x"), f.file("y.md", b"y")];
    assert!(matches!(f.lib.import_begin(ImportTarget::DocumentId(id), &two), Err(Error::TooManyFiles { max: 1, count: 2 })));
}

#[test]
fn loi_o_buoc_nao_thi_ban_cu_van_dang_dung() {
    // Mỗi trigger làm hỏng một bước của giao dịch, theo thứ tự.
    for (step, trigger) in [
        ("bản cũ vào Thùng rác", "BEFORE INSERT ON trash_items"),
        ("gắn trash_id", "BEFORE UPDATE OF trash_id ON revisions"),
        ("ghi bản mới", "BEFORE INSERT ON revisions"),
        ("ghi chữ", "BEFORE INSERT ON doc_texts"),
        ("đặt lại chỗ đang đọc", "BEFORE UPDATE OF char_offset ON reading_states"),
    ] {
        let mut f = Fixture::new();
        let id = f.add("a.md", V1.as_bytes());
        let old = f.revision(id);
        f.read_to(id, at_char(at(V1, "Đoạn hai")));
        let item = f.begin(ImportTarget::DocumentId(id), "b.md", b"# Khac");
        let sql = format!("CREATE TRIGGER hong {trigger} BEGIN SELECT RAISE(ABORT, 'hong'); END");
        f.lib.db.conn().execute_batch(&sql).unwrap();
        assert!(f.commit(&item).is_err(), "{step}");
        f.lib.db.conn().execute_batch("DROP TRIGGER hong").unwrap();

        assert_eq!(f.revision(id), old, "{step}");
        assert_eq!(f.position(id), at_char(at(V1, "Đoạn hai")), "{step}");
        assert!(f.lib.old_versions(id).unwrap().is_empty(), "{step}");
        assert_eq!((f.originals(), f.tmp_files()), (1, 0), "{step}: không để lại file thừa");
        assert_eq!(f.count("SELECT count(*) FROM blobs"), 1, "{step}");
        assert!(f.html(old).contains("Đoạn hai."), "{step}");
    }
}

#[test]
fn cho_dang_doc_theo_doan_chu_khong_con_thi_ve_doan_truoc_do_hoac_ve_dau() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.read_to(id, at_char(at(V1, "Đoạn hai") + 5));

    // Thêm một đoạn phía trên: chỗ đang đọc dời theo đoạn, giữ cả chỗ lẻ trong đoạn.
    let v2 = "# Mở đầu\n\nMột đoạn mới dài hơn hẳn.\n\nĐoạn một.\n\nĐoạn hai.\n\nĐoạn ba.\n";
    f.replace(id, "a.md", v2.as_bytes());
    assert_eq!(f.position(id), at_char(at(v2, "Đoạn hai") + 5));

    // Mất đoạn đang đọc: về đoạn gần nhất phía trước còn giữ nguyên.
    let v3 = "# Mở đầu\n\nĐoạn một.\n\nĐoạn ba.\n";
    f.replace(id, "a.md", v3.as_bytes());
    assert_eq!(f.position(id), at_char(at(v3, "Đoạn một")));

    // Không còn đoạn nào: về đầu. Trạng thái đọc không đổi.
    f.replace(id, "a.md", "Bài khác hẳn.\n".as_bytes());
    assert_eq!(f.position(id), At::default());
    assert_eq!(f.lib.read_status(id).unwrap(), ReadStatus::Reading);
}

#[test]
fn cho_dang_doc_cua_pdf_theo_so_trang_doi_loai_file_thi_ve_dau() {
    let mut f = Fixture::new();
    let id = f.add("a 9.pdf", &pdf("mot"));
    f.read_to(id, at_page(7, 0.5));
    f.replace(id, "b 7.pdf", &pdf("hai"));
    assert_eq!(f.position(id), at_page(7, 0.5));
    f.replace(id, "c 6.pdf", &pdf("ba"));
    assert_eq!(f.position(id), At::default(), "bản mới chỉ có 6 Trang");

    f.read_to(id, at_page(2, 0.0));
    f.replace(id, "d.md", V1.as_bytes());
    assert_eq!(f.position(id), At::default());
}

#[test]
fn bang_tinh_giu_sheet_con_co() {
    let mut f = Fixture::new();
    let id = f.add("a.csv", b"a,b\n1,2\n3,4\n");
    f.read_to(id, at_page(1, 0.5));
    f.replace(id, "b.csv", b"a,b\n1,2\n3,5\n");
    assert_eq!(f.position(id), at_page(1, 0.5));
}

#[test]
fn vi_tri_cua_ban_vua_bi_thay_toi_muon_thi_khong_ghi() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let old = f.lib.open_document(id).unwrap().revision_id;
    f.replace(id, "b.md", b"# Khac");
    assert_eq!(f.lib.save_reading(id, old, Some(at_char(20)), true).unwrap(), ReadStatus::Reading);
    assert_eq!(f.position(id), At::default());
    f.lib.save_reading(id, f.revision(id), Some(at_char(2)), false).unwrap();
    assert_eq!(f.position(id), at_char(2));
}

#[test]
fn doc_thu_ban_cu_khong_doi_trang_thai_doc_va_cho_dang_doc() {
    let mut f = Fixture::new();
    let (id, other) = (f.add("a.md", V1.as_bytes()), f.add("c.md", b"# C"));
    let old = f.revision(id);
    f.replace(id, "b.md", b"# Khac");
    let opened = f.lib.open_old_version(id, old).unwrap();
    assert_eq!((opened.revision_id, opened.file_name.as_str(), opened.status), (old, "a.md", ReadStatus::Unread));
    assert_eq!(opened.next.unwrap().id, other);
    let v = opened.old_version.unwrap();
    assert_eq!((v.reason.as_str(), v.revision_id), ("replaced", old));
    assert_eq!(f.lib.read_status(id).unwrap(), ReadStatus::Unread);

    let current = f.revision(id);
    assert!(f.lib.open_document(id).unwrap().old_version.is_none());
    for (doc, revision) in [(id, current), (other, old), (id, 999)] {
        assert!(matches!(f.lib.open_old_version(doc, revision), Err(Error::RevisionNotFound(r)) if r == revision));
    }
}

#[test]
fn dung_lai_ban_cu_thi_ban_dang_dung_thanh_ban_cu_khong_mat_ban_nao() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let first = f.revision(id);
    f.replace(id, "b.md", "# Hai\n\nĐoạn hai.\n".as_bytes());
    let second = f.revision(id);
    f.replace(id, "c 4.pdf", &pdf("ba"));
    let third = f.revision(id);
    f.read_to(id, at_page(3, 0.0));

    let olds = f.lib.old_versions(id).unwrap();
    assert_eq!(olds.iter().map(|v| v.revision_id).collect::<Vec<_>>(), [second, first], "bản vừa bị thay đứng đầu");
    let done = f.lib.restore_trash(olds[1].trash_id, None).unwrap();
    assert_eq!((done.document_id, done.lost_bookmarks), (Some(id), 0));
    assert_eq!(f.revision(id), first);
    assert_eq!(f.position(id), At::default(), "đổi loại file thì về đầu");
    let olds: Vec<_> = f.lib.old_versions(id).unwrap().into_iter().map(|v| (v.revision_id, v.reason)).collect();
    assert_eq!(olds, [(third, "restored".into()), (second, "replaced".into())]);
    assert_eq!(f.count("SELECT count(*) FROM revisions"), 3);
    assert_eq!(f.count("SELECT count(*) FROM trash_items"), 2);
    assert!(f.html(first).contains("Đoạn hai."));
    assert_eq!(f.lib.open_document(id).unwrap().title, "a");
}

#[test]
fn dung_lai_loi_giua_chung_thi_khong_doi_gi() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.replace(id, "b.md", b"# Hai");
    let current = f.revision(id);
    let olds = f.lib.old_versions(id).unwrap();
    f.lib
        .db
        .conn()
        .execute_batch("CREATE TRIGGER hong BEFORE DELETE ON trash_items BEGIN SELECT RAISE(ABORT, 'hong'); END")
        .unwrap();
    assert!(f.lib.restore_trash(olds[0].trash_id, None).is_err());
    assert_eq!((f.revision(id), f.lib.old_versions(id).unwrap()), (current, olds));
}

#[test]
fn dang_sua_thi_chua_thay_file_va_chua_dung_lai_duoc() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.replace(id, "b.md", b"# Hai");
    let olds = f.lib.old_versions(id).unwrap();
    // Mở sửa trong lúc file mới đang được kiểm: lúc ghi mới lộ ra.
    let item = f.begin(ImportTarget::DocumentId(id), "c.md", b"# Ba");
    let s = f.lib.begin_edit(id).unwrap();
    assert!(matches!(f.commit(&item), Err(Error::DocumentEditing(None))));
    let path = f.file("d.md", b"# Bon");
    assert!(matches!(f.lib.import_begin(ImportTarget::DocumentId(id), &[path]), Err(Error::DocumentEditing(None))));
    assert!(matches!(f.lib.restore_trash(olds[0].trash_id, None), Err(Error::DocumentEditing(None))));
    assert_eq!((f.tmp_files(), f.originals()), (0, 2));

    f.lib.finish_edit(&s.session_id, "a", Some("# Hai sua"), None).unwrap();
    assert_eq!(f.lib.old_versions(id).unwrap()[0].reason, "edited");
    f.lib.restore_trash(olds[0].trash_id, None).unwrap();
    assert!(f.html(f.revision(id)).contains("Đoạn hai."));
}

#[test]
fn tai_lieu_trong_thung_rac_hay_khong_co_thi_bao() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.replace(id, "b.md", b"# Hai");
    let trash_id = f.lib.old_versions(id).unwrap()[0].trash_id;
    assert!(matches!(f.lib.old_versions(999), Err(Error::DocumentNotFound(999))));
    assert!(matches!(f.lib.restore_trash(999, None), Err(Error::TrashItemNotFound(999))));

    let other = f.lib.create_section(f.book_id, "Khác").unwrap().sections[1].id;
    f.lib.delete_section(f.section_id).unwrap();
    assert!(matches!(f.lib.old_versions(id), Err(Error::DocumentInTrash)));
    assert!(matches!(f.lib.restore_trash(trash_id, None), Err(Error::DocumentInTrash)));
    let path = f.file("c.md", b"# Ba");
    assert!(matches!(f.lib.import_begin(ImportTarget::DocumentId(id), &[path]), Err(Error::DocumentInTrash)));
    assert!(other > 0);
}
