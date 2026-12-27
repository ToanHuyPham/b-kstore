//! Test sửa bằng Office trên Thư viện mẫu trong %TEMP%. Office thật được đóng vai bằng cách ghi thẳng vào bản làm việc;
//! phần mở app và khóa file thật nằm ở `platform/windows/office/tests.rs`.

use std::cell::Cell;
use std::io::Write;

use super::*;
use crate::services::BookInput;
use crate::services::import::{Committed, ConvertFailure, Converted, ItemState};
use crate::services::library::test_disk::{Free, Web};
use crate::services::revisions::OldVersion;
use crate::store::books as books_sql;

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    book_id: i64,
    section_id: i64,
}

fn sample(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office").join(name)
}

/// Như người dùng sửa `path` rồi bấm Lưu: vẫn là .docx đúng dạng, nội dung khác đi theo `mark`.
fn save_as_office(path: &Path, mark: &str) {
    let bytes = std::fs::read(sample("word.docx")).unwrap();
    let mut zip = zip::ZipWriter::new_append(std::io::Cursor::new(bytes)).unwrap();
    zip.start_file(format!("{mark}.txt"), zip::write::SimpleFileOptions::default()).unwrap();
    zip.write_all(mark.as_bytes()).unwrap();
    std::fs::write(path, zip.finish().unwrap().into_inner()).unwrap();
}

fn html(text: &str) -> Option<Converted> {
    Some(Converted { html: Some(format!("<p>{text}</p>")), ..Default::default() })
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

    fn library_dir(&self) -> PathBuf {
        self.dir.path().join("BokStorage")
    }

    /// Thêm một bản chép của file mẫu dưới tên `name`.
    fn add(&mut self, from: &str, name: &str) -> i64 {
        let path = self.dir.path().join(name);
        std::fs::copy(sample(from), &path).unwrap();
        self.add_file(&path)
    }

    fn add_file(&mut self, path: &Path) -> i64 {
        let item = self.lib.import_begin(ImportTarget::SectionId(self.section_id), &[path.to_owned()]).unwrap().remove(0);
        self.lib.import_commit(&item.item_id.unwrap(), true, html("Bản đầu").as_ref(), None).unwrap().document.id
    }

    /// Như `office_take` của `commands`.
    fn take(&mut self, id: i64) -> import::ImportItem {
        let (work, plan) = self.lib.office_take_plan(id).unwrap();
        let staged = import::stage(&plan, &work.path);
        self.lib.import_accept(plan, vec![staged]).unwrap().remove(0)
    }

    fn save_and_take(&mut self, id: i64, mark: &str) -> Committed {
        let work = self.lib.begin_office_edit(id).unwrap();
        save_as_office(&work.path, mark);
        let item = self.take(id);
        assert!(matches!(item.state, ItemState::Ready), "{:?}", item.state);
        self.lib.import_commit(&item.item_id.unwrap(), true, html(mark).as_ref(), None).unwrap()
    }

    fn olds(&self, id: i64) -> Vec<OldVersion> {
        self.lib.old_versions(id).unwrap()
    }

    fn row(&self, id: i64) -> OpenRow {
        live_document(self.lib.db.conn(), id).unwrap()
    }

    fn restart(&mut self) {
        let path = self.library_dir();
        self.lib = Library::reopen_for_test(&path);
    }

    fn originals(&self) -> usize {
        files::original_hashes(&self.library_dir()).len()
    }
}

#[test]
fn ban_lam_viec_la_ban_chep_ghi_duoc_cua_file_goc_va_mo_lai_thi_van_ban_do() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "Báo cáo [nháp].docx");
    assert_eq!(f.lib.office_app(id).unwrap(), Some(OfficeApp::Word));

    let work = f.lib.begin_office_edit(id).unwrap();
    assert_eq!(work.path.file_name().unwrap(), "Báo cáo (nháp).docx");
    assert_eq!(files::sha256_file(&work.path).unwrap(), f.row(id).blob_hash);
    assert!(!std::fs::metadata(&work.path).unwrap().permissions().readonly());
    let opened = f.lib.open_document(id).unwrap();
    assert_eq!((opened.office_app, opened.office_session.as_ref()), (Some(OfficeApp::Word), Some(&work.session_id)));

    save_as_office(&work.path, "chua-lay");
    assert_eq!(f.lib.begin_office_edit(id).unwrap(), work, "bấm lần nữa không được chép đè bản đang sửa");
    assert_ne!(files::sha256_file(&work.path).unwrap(), work.last_hash);
}

#[test]
fn loai_khong_phai_office_va_csv_thi_khong_sua_bang_office() {
    let mut f = Fixture::new();
    let path = f.dir.path().join("so.csv");
    std::fs::write(&path, "a,b\n1,2\n").unwrap();
    let id = f.add_file(&path);
    assert_eq!(f.lib.office_app(id).unwrap(), None);
    assert!(matches!(f.lib.begin_office_edit(id), Err(Error::NotEditable)));
    assert!(matches!(f.lib.begin_edit(id), Err(Error::NotEditable)));
}

#[test]
fn luu_nhieu_lan_trong_mot_lan_sua_chi_co_mot_ban_cu_la_ban_truoc_luc_sua() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let first = f.row(id);

    let done = f.save_and_take(id, "lan-1");
    assert_eq!((done.document.id, done.document.title.as_str()), (id, "bao-cao"));
    let second = f.row(id);
    for mark in ["lan-2", "lan-3"] {
        f.save_and_take(id, mark);
    }
    let olds = f.olds(id);
    assert_eq!(olds.len(), 1);
    assert_eq!((olds[0].revision_id, olds[0].reason.as_str()), (first.revision_id, "office"));
    let now = f.row(id);
    assert_eq!(now.file_name, "bao-cao.docx");
    assert!(f.lib.view_html(now.revision_id).unwrap().unwrap().contains("lan-3"));

    // Bản trung gian không để lại gì trên đĩa: còn File gốc đầu và bản mới nhất.
    assert_eq!(f.originals(), 2);
    assert!(!files::is_dir(&files::view_dir(&f.library_dir(), second.revision_id)));
    let c = f.lib.db.conn();
    let trash: i64 = c.query_row("SELECT count(*) FROM trash_items", [], |r| r.get(0)).unwrap();
    assert_eq!((books_sql::documents(c, f.book_id).unwrap().len(), trash), (1, 1));

    // Lần sửa sau là một lần khác, nên có Bản cũ riêng.
    let session = f.lib.office_work_files().unwrap().remove(0).session_id;
    assert_eq!(f.lib.end_office_edit(&session).unwrap(), None);
    f.save_and_take(id, "lan-4");
    assert_eq!(f.olds(id).len(), 2);
}

#[test]
fn luu_lai_dung_noi_dung_ban_dau_thi_van_lay_duoc() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let first = f.row(id);
    f.save_and_take(id, "lan-1");
    let work = f.lib.begin_office_edit(id).unwrap();
    std::fs::copy(sample("word.docx"), &work.path).unwrap();
    let item = f.take(id);
    f.lib.import_commit(&item.item_id.unwrap(), true, html("Bản đầu").as_ref(), None).unwrap();
    assert_eq!(f.row(id).blob_hash, first.blob_hash);
    assert_eq!((f.olds(id).len(), f.originals()), (1, 1));
}

#[test]
fn dong_file_thi_het_lan_sua_va_don_ban_lam_viec() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let work = f.lib.begin_office_edit(id).unwrap();
    std::fs::write(work.path.with_file_name("~$o-cao.docx"), "").unwrap();
    assert_eq!(f.lib.end_office_edit(&work.session_id).unwrap(), None);
    assert!(!work.path.parent().unwrap().exists());
    assert!(f.lib.office_work_files().unwrap().is_empty());
    assert!(f.lib.open_document(id).unwrap().office_session.is_none());
    assert!(f.olds(id).is_empty(), "không lưu gì thì không có Bản cũ");
    assert_eq!(f.lib.end_office_edit(&work.session_id).unwrap(), None, "đóng lần nữa thì không sao");
}

#[test]
fn tat_app_giua_chung_thi_lan_mo_sau_lay_not_ban_da_luu() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let work = f.lib.begin_office_edit(id).unwrap();
    save_as_office(&work.path, "luu-luc-app-tat");
    f.restart();

    let all = f.lib.office_work_files().unwrap();
    assert_eq!(all, vec![work.clone()]);
    let mut watcher = Watcher::default();
    let now = Instant::now();
    let seen: Vec<_> = (0..5).flat_map(|_| watcher.look(&all, |_| false, now)).map(|(_, c)| c).collect();
    assert!(!seen.is_empty() && seen.iter().all(|c| *c == Change::Saved), "{seen:?}");

    let item = f.take(id);
    f.lib.import_commit(&item.item_id.unwrap(), true, html("nốt").as_ref(), None).unwrap();
    let all = f.lib.office_work_files().unwrap();
    assert_eq!(watcher.look(&all, |_| false, now), vec![(all[0].clone(), Change::Closed)]);
}

#[test]
fn ban_luu_hong_hay_co_password_thi_giu_ban_dang_dung_va_lan_sua() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let before = f.row(id);
    let work = f.lib.begin_office_edit(id).unwrap();

    std::fs::copy(sample("word-password.docx"), &work.path).unwrap();
    assert!(matches!(f.take(id).state, ItemState::Rejected(Error::FilePassword)));
    std::fs::write(&work.path, "không phải Word").unwrap();
    assert!(matches!(f.take(id).state, ItemState::Rejected(_)));
    save_as_office(&work.path, "mammoth-khong-doc-duoc");
    let item = f.take(id).item_id.unwrap();
    assert!(matches!(f.lib.import_commit(&item, true, None, Some(ConvertFailure::Corrupt)), Err(Error::FileCorrupt)));

    let now = f.row(id);
    assert_eq!((now.revision_id, &now.blob_hash), (before.revision_id, &before.blob_hash));
    assert!(f.olds(id).is_empty());
    assert_eq!(f.originals(), 1);
    assert_eq!(f.lib.begin_office_edit(id).unwrap(), work, "Mở lại thì vẫn đúng bản làm việc đó");
}

#[test]
fn dang_sua_thi_khong_thay_file_khong_dung_lai_ban_cu_khong_xoa() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    f.save_and_take(id, "lan-1");
    let word = |r: Result<(), Error>| matches!(r, Err(Error::DocumentEditing(Some(OfficeApp::Word))));

    assert!(word(f.lib.import_plan(ImportTarget::DocumentId(id), 1).map(drop)));
    let trash_id = f.olds(id)[0].trash_id;
    assert!(word(f.lib.restore_trash(trash_id, None).map(drop)));
    let other = f.lib.create_section(f.book_id, "Mục khác").unwrap().sections[1].id;
    assert!(word(f.lib.delete_section(f.section_id).map(drop)));
    f.lib.delete_section(other).unwrap();
    assert!(word(f.lib.delete_book(f.book_id).map(drop)));
    assert!(word(f.lib.delete_documents(&[id]).map(drop)));
    // Lần sửa đang mở còn cần bản trước lúc sửa, nên Dọn sạch Thùng rác chừa bản đó lại.
    let section = f.lib.trash_lines().unwrap().into_iter().find(|l| l.kind == "section").unwrap().trash_ids[0];
    assert!(word(f.lib.purge_preview(&[trash_id]).map(drop)));
    assert!(word(f.lib.purge(&[trash_id]).map(drop)));
    assert_eq!(f.lib.purge(&[section, trash_id]).unwrap().old_version_count, 0);
    assert_eq!(f.olds(id).len(), 1);

    let session = f.lib.office_work_files().unwrap().remove(0).session_id;
    f.lib.end_office_edit(&session).unwrap();
    f.lib.restore_trash(trash_id, None).unwrap();
}

#[test]
fn file_luu_thanh_ten_khac_khong_ve_sach_va_khong_bi_xoa() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    let work = f.lib.begin_office_edit(id).unwrap();
    let theirs = work.path.with_file_name("ban rieng.docx");
    std::fs::write(&theirs, "của tôi").unwrap();

    let dir = theirs.parent().unwrap().to_owned();
    assert_eq!(f.lib.end_office_edit(&work.session_id).unwrap(), Some(dir.clone()));
    f.restart();
    assert!(theirs.is_file() && !work.path.exists());
    assert!(f.olds(id).is_empty());

    // Người dùng dời file đi thì thư mục được dọn.
    std::fs::remove_file(&theirs).unwrap();
    f.restart();
    assert!(!dir.exists());
}

#[test]
fn file_tai_tu_mang_thi_ban_lam_viec_giu_dau_do_ca_o_lan_sua_sau() {
    let mut f = Fixture::new();
    let path = f.dir.path().join("tai-ve.docx");
    std::fs::copy(sample("word.docx"), &path).unwrap();
    std::fs::write(Web::beside(&path), "").unwrap();
    let id = f.add_file(&path);
    assert!(f.row(id).from_web);

    f.save_and_take(id, "lan-1");
    assert!(f.row(id).from_web, "Office lưu xong mất dấu, bản mới vẫn là file từ mạng");
    let other = f.add("word.docx", "cua-toi.docx");
    assert!(!f.row(other).from_web);
}

#[test]
fn o_dia_gan_day_hay_file_goc_hong_thi_khong_bat_dau_sua() {
    let mut f = Fixture::new();
    let id = f.add("word.docx", "bao-cao.docx");
    f.lib = Library::reopen_with_disk_for_test(&f.library_dir(), std::sync::Arc::new(Free(1)));
    assert!(matches!(f.lib.begin_office_edit(id), Err(Error::DiskLow { .. })));
    f.restart();
    files::remove_original(&f.library_dir(), &f.row(id).blob_hash).unwrap();
    assert!(matches!(f.lib.begin_office_edit(id), Err(Error::OriginalDamaged(_))));
    assert!(f.lib.office_work_files().unwrap().is_empty());
}

/// Một bản làm việc giả, `open` là Office có đang giữ file không.
struct Watched {
    dir: tempfile::TempDir,
    work: WorkFile,
    watcher: Watcher,
    open: Cell<bool>,
    now: Instant,
}

impl Watched {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.docx");
        std::fs::write(&path, "bản đầu").unwrap();
        let last_hash = files::sha256_file(&path).unwrap();
        let work = WorkFile { session_id: "s".into(), document_id: 1, app: OfficeApp::Word, path, last_hash };
        Watched { dir, work, watcher: Watcher::default(), open: Cell::new(true), now: Instant::now() }
    }

    fn look(&mut self) -> Option<Change> {
        let open = self.open.get();
        self.watcher.look(std::slice::from_ref(&self.work), |_| open, self.now).pop().map(|(_, c)| c)
    }
}

#[test]
fn bao_da_luu_cho_toi_khi_lay_va_khong_bao_lai_ban_da_thu() {
    let mut w = Watched::new();
    assert_eq!((w.look(), w.look()), (None, None));
    std::fs::write(&w.work.path, "bản đã sửa").unwrap();
    assert_eq!(w.look(), None, "chờ một lượt cho ghi xong");
    assert_eq!((w.look(), w.look()), (Some(Change::Saved), Some(Change::Saved)));
    w.watcher.tried("s");
    assert_eq!(w.look(), None);

    // Lấy không được: đóng file rồi vẫn giữ lần sửa. Lưu lại thì báo tiếp.
    w.open.set(false);
    assert!((0..5).all(|_| w.look().is_none()));
    std::fs::write(&w.work.path, "bản sửa lần nữa").unwrap();
    assert_eq!((w.look(), w.look()), (None, Some(Change::Saved)));

    w.work.last_hash = files::sha256_file(&w.work.path).unwrap();
    assert_eq!(w.look(), Some(Change::Closed));
}

#[test]
fn file_ranh_mot_thoang_luc_luu_thi_chua_phai_la_dong() {
    let mut w = Watched::new();
    w.look();
    for open in [false, false, true, false, false] {
        w.open.set(open);
        assert_eq!(w.look(), None);
    }
    assert_eq!(w.look(), Some(Change::Closed));
}

#[test]
fn office_mo_cham_thi_cho_qua_gio_thi_dong_lan_sua() {
    let mut w = Watched::new();
    w.watcher.opening("s", w.now);
    w.open.set(false);
    assert!((0..10).all(|_| w.look().is_none()));
    w.now += OPENING_TIME + Duration::from_secs(1);
    assert_eq!(w.look(), Some(Change::Closed));

    // Đã thấy Office mở file rồi thì đóng là hết, không chờ nữa.
    let mut w = Watched::new();
    w.watcher.opening("s", w.now);
    w.look();
    w.open.set(false);
    assert_eq!((w.look(), w.look(), w.look()), (None, None, Some(Change::Closed)));
}

#[test]
fn xoa_tay_ban_lam_viec_thi_het_lan_sua() {
    let mut w = Watched::new();
    w.open.set(false);
    std::fs::remove_dir_all(w.dir.path()).unwrap();
    assert_eq!((w.look(), w.look(), w.look()), (None, None, Some(Change::Closed)));
}
