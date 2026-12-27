//! Test backup và khôi phục trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::edit::NoteTarget;
use crate::services::import::{Converted, ImportTarget};
use crate::services::library::test_disk;
use crate::services::restore::{RestoreReport, restore, snapshots};
use crate::services::{BookInput, SettingsChange};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    first: i64,
}

impl Fixture {
    /// Thư viện có một Sách trống, đã chọn thư mục backup `usb`.
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        for d in ["BokStorage", "usb"] {
            std::fs::create_dir(dir.path().join(d)).unwrap();
        }
        let mut lib = Library::create_for_test(&dir.path().join("BokStorage"));
        let b = lib.create_book("r", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        let mut f = Fixture { dir, lib, first: b.sections[0].id };
        f.choose(&f.usb()).unwrap();
        f
    }

    fn path(&self, p: &str) -> PathBuf {
        self.dir.path().join(p)
    }

    fn usb(&self) -> PathBuf {
        self.path("usb")
    }

    fn choose(&mut self, folder: &Path) -> Result<(), Error> {
        self.lib.update_settings(SettingsChange { backup_folder: Some(folder.to_owned()), ..Default::default() }).map(drop)
    }

    fn import(&mut self, target: ImportTarget, name: &str, text: &str) -> i64 {
        let path = self.path(name);
        std::fs::write(&path, text).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id
    }

    fn add(&mut self, name: &str, text: &str) -> i64 {
        self.import(ImportTarget::SectionId(self.first), name, text)
    }

    fn backup(&mut self) -> Result<BackedUp, Error> {
        let plan = self.lib.begin_backup()?;
        let result = plan.run(|_, _| {});
        self.lib.end_backup(&plan, &result).unwrap();
        result
    }

    /// Backup rồi lùi giờ của nó về `days` ngày trước.
    fn backup_days_ago(&mut self, days: u32) {
        self.backup().unwrap();
        self.sql(&format!(
            "UPDATE backups SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '-{days} days'),
                    finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', finished_at, '-{days} days') WHERE id = (SELECT max(id) FROM backups)"
        ));
    }

    fn sql(&self, sql: &str) {
        self.lib.db.conn().execute_batch(sql).unwrap();
    }

    fn reopen(&mut self, disk: Arc<dyn DiskSpace>) {
        let path = self.path("BokStorage");
        // Đóng trước khi mở lại: tạm trỏ sang một Thư viện khác.
        let spare = tempfile::tempdir().unwrap();
        self.lib = Library::create_for_test(spare.path());
        self.lib = Library::reopen_with_disk_for_test(&path, disk);
    }

    fn root(&self) -> PathBuf {
        files::sub_dirs(&self.usb().join(ROOT)).pop().unwrap()
    }

    fn pool(&self) -> Vec<String> {
        let name = |p: PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();
        files::walk(&self.root().join("files")).into_iter().map(name).collect()
    }

    fn restore_latest(&self, to: &str) -> Result<RestoreReport, Error> {
        restore(&snapshots(&self.usb()).unwrap()[0].path, &self.path(to), &test_disk::Plenty, |_, _| {})
    }

    fn hash(&self, document_id: i64) -> String {
        let sql = "SELECT blob_hash FROM revisions WHERE document_id = ?1 AND trash_id IS NULL";
        self.lib.db.conn().query_row(sql, [document_id], |r| r.get(0)).unwrap()
    }
}

/// Mọi file của Thư viện mà bản backup phải giữ, kèm mã băm.
fn library_files(dir: &Path) -> Vec<(String, String)> {
    let mut all = Vec::new();
    for top in ["originals", "views", "drafts"] {
        for p in files::walk(&dir.join(top)) {
            all.push((format!("{top}/{}", p.to_string_lossy()), files::sha256_file(&dir.join(top).join(p)).unwrap()));
        }
    }
    all
}

// US-33

#[test]
fn chon_thu_muc_backup_nam_trong_thu_vien_thi_tu_choi() {
    let mut f = Fixture::new();
    let inside = f.path("BokStorage").join("backup");
    std::fs::create_dir(&inside).unwrap();
    assert!(matches!(f.choose(&inside), Err(Error::BackupFolderInvalid(_))));
    assert!(matches!(f.choose(&f.path("BokStorage")), Err(Error::BackupFolderInvalid(_))));
    assert!(matches!(f.choose(&f.path("khong-co")), Err(Error::BackupFolderMissing(_))));
    assert_eq!(f.lib.settings().unwrap().backup_folder, Some(f.usb()), "vẫn giữ thư mục cũ");
    // Cùng ổ thì chỉ cảnh báo, vẫn dùng được.
    assert!(f.lib.backup_status().unwrap().same_drive);
}

#[test]
fn chua_chon_thu_muc_thi_khong_toi_luc_backup_bam_backup_thi_bao() {
    let mut f = Fixture::new();
    f.sql("DELETE FROM settings WHERE key = 'backup_folder'");
    assert!(!f.lib.backup_due().unwrap());
    assert!(matches!(f.lib.begin_backup(), Err(Error::BackupFolderNotSet)));
}

#[test]
fn moi_ngay_mot_lan_lan_hong_thi_lam_lai_trong_ngay() {
    let mut f = Fixture::new();
    assert!(f.lib.backup_due().unwrap());
    f.backup().unwrap();
    assert!(!f.lib.backup_due().unwrap());
    f.sql("UPDATE backups SET status = 'failed'");
    assert!(f.lib.backup_due().unwrap());
    f.sql("UPDATE backups SET status = 'ok', started_at = '2026-01-01T00:00:00.000Z'");
    assert!(f.lib.backup_due().unwrap());
}

#[test]
fn chi_chep_file_chua_co_ke_ca_ban_doc_va_ban_nhap() {
    let mut f = Fixture::new();
    let id = f.add("a.md", "Bai a");
    f.add("b.md", "Bai b");
    let revision: i64 = f
        .lib
        .db
        .conn()
        .query_row("SELECT id FROM revisions WHERE document_id = ?1", [id], |r| r.get(0))
        .unwrap();
    let view = files::view_dir(&f.lib.path, revision);
    std::fs::create_dir_all(view.join("images")).unwrap();
    std::fs::write(view.join("images/1.png"), "anh trong ban doc").unwrap();
    // Bản đọc không của bản nào thì bỏ qua.
    std::fs::create_dir_all(files::view_dir(&f.lib.path, 999)).unwrap();
    std::fs::write(files::view_dir(&f.lib.path, 999).join("x.html"), "thua").unwrap();
    let s = f.lib.create_note(NoteTarget::SectionId(f.first)).unwrap();
    f.lib.add_edit_image(&s.session_id, PNG).unwrap();

    // a, b, file trống của Bài viết mới, ảnh trong Bản đọc, ảnh nháp.
    let done = f.backup().unwrap();
    assert_eq!((done.files_copied, done.files_missing), (5, 0));
    assert_eq!(f.backup().unwrap(), BackedUp::default(), "không đổi gì thì không chép file nào");
    f.add("c.md", "Bai c");
    std::fs::write(view.join("images/1.png"), "anh moi trong ban doc").unwrap();
    assert_eq!(f.backup().unwrap().files_copied, 2);

    let m = read_manifest(&snapshots(&f.usb()).unwrap()[0].path).unwrap();
    assert!(!m.files.iter().any(|e| e.path.contains("999")));
    assert!(m.files.iter().any(|e| e.path == format!("views/{revision}/images/1.png")));
}

#[test]
fn giu_7_ban_gan_nhat_ban_cu_va_file_khong_con_dung_thi_xoa() {
    let mut f = Fixture::new();
    let gone = f.add("bo.md", "Se xoa han");
    let gone_hash = f.hash(gone);
    f.backup().unwrap();
    let oldest = snapshots(&f.usb()).unwrap()[0].path.clone();
    let trash = f.lib.delete_documents(&[gone]).unwrap();
    f.lib.purge(&[trash]).unwrap();
    f.add("con.md", "Con lai");
    for _ in 0..6 {
        f.backup().unwrap();
    }
    assert_eq!(snapshots(&f.usb()).unwrap().len(), 7);
    assert!(f.pool().contains(&gone_hash), "bản cũ nhất còn cần");

    f.backup().unwrap();
    assert_eq!(snapshots(&f.usb()).unwrap().len(), 7);
    assert!(!oldest.exists());
    assert_eq!(f.pool().len(), 1, "chỉ còn file của con.md");
    assert_eq!(f.restore_latest("lai").unwrap(), RestoreReport::default());
}

#[test]
fn co_manifest_khong_doc_duoc_thi_khong_xoa_file_nao() {
    let mut f = Fixture::new();
    let id = f.add("a.md", "Bai a");
    f.backup().unwrap();
    let broken = snapshots(&f.usb()).unwrap()[0].path.join(MANIFEST);
    std::fs::write(broken, "{").unwrap();
    let trash = f.lib.delete_documents(&[id]).unwrap();
    f.lib.purge(&[trash]).unwrap();
    f.backup().unwrap();
    assert_eq!(f.pool().len(), 1);
}

#[test]
fn ban_do_khong_hien_trong_danh_sach_va_bi_don_o_lan_sau() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    let plan = f.lib.begin_backup().unwrap();
    // Tắt máy sau khi chép database, trước khi ghi manifest.
    let half = plan.root.join("snapshots").join("2026-01-01T00-00-00.000Z");
    std::fs::create_dir_all(&half).unwrap();
    std::fs::write(half.join("library.db"), "do").unwrap();
    std::fs::create_dir_all(plan.tmp()).unwrap();
    std::fs::write(plan.tmp().join("import-x"), "do").unwrap();
    assert!(matches!(snapshots(&f.usb()), Err(Error::BackupNotFound(_))));

    f.reopen(Arc::new(test_disk::Plenty));
    let last = f.lib.backup_status().unwrap().last.unwrap();
    assert_eq!((last.status.as_str(), last.error_code.as_deref()), ("failed", Some(INTERRUPTED)));
    assert!(f.lib.backup_due().unwrap());
    f.backup().unwrap();
    assert!(!half.exists());
    assert!(files::walk(&f.root().join("tmp")).is_empty());
    assert_eq!(snapshots(&f.usb()).unwrap().len(), 1);
}

#[test]
fn van_them_file_duoc_trong_luc_backup() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    f.add("b.md", "Bai b");
    let plan = f.lib.begin_backup().unwrap();
    let mut added = false;
    let result = plan.run(|_, _| {
        if !added {
            added = true;
            f.add("c.md", "Them giua chung");
        }
    });
    f.lib.end_backup(&plan, &result).unwrap();
    assert_eq!(result.unwrap().files_copied, 2);
    assert_eq!(snapshots(&f.usb()).unwrap()[0].document_count, 2);
    assert_eq!(f.restore_latest("lai").unwrap(), RestoreReport::default());
}

#[test]
fn khong_du_cho_hay_mat_thu_muc_thi_lan_do_hong_ban_truoc_con_nguyen() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    f.backup().unwrap();
    f.add("lon.md", &"x".repeat(5000));
    let db = files::len(&store::db_path(&f.lib.path)).unwrap();
    f.reopen(Arc::new(test_disk::Free(db.max(4000) - 1)));
    assert!(matches!(f.backup(), Err(Error::NoRoom { .. })));
    let last = |f: &Fixture| f.lib.backup_status().unwrap().last.unwrap();
    assert_eq!(last(&f).error_code.as_deref(), Some("DISK_LOW"));
    assert_eq!(snapshots(&f.usb()).unwrap().len(), 1);

    std::fs::rename(f.usb(), f.path("da-rut")).unwrap();
    assert!(matches!(f.backup(), Err(Error::BackupFolderMissing(_))));
    assert_eq!(last(&f).error_code.as_deref(), Some("BACKUP_FOLDER_MISSING"));
    assert!(!f.usb().exists(), "không tự tạo thư mục backup");
}

#[test]
fn file_goc_hong_san_thi_van_backup_phan_con_lai_va_dem() {
    let mut f = Fixture::new();
    let bad = f.add("hong.md", "Bai hong");
    f.add("tot.md", "Bai tot");
    let hash = f.hash(bad);
    files::remove_original(&f.lib.path, &hash).unwrap();
    let done = f.backup().unwrap();
    assert_eq!((done.files_copied, done.files_missing), (1, 1));
    assert_eq!(f.lib.backup_status().unwrap().last_ok.unwrap().files_missing, 1);
    assert_eq!(f.restore_latest("lai").unwrap().damaged, ["hong"]);
}

// US-34

#[test]
fn qua_7_ngay_chua_backup_thi_canh_bao_dem_tu_lan_thanh_cong_cuoi() {
    let mut f = Fixture::new();
    assert_eq!(f.lib.backup_status().unwrap().warn_days, None);
    f.sql("UPDATE settings SET value = json_quote(strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-6 days')) WHERE key = 'created_at'");
    assert_eq!(f.lib.backup_status().unwrap().warn_days, None);
    f.sql("UPDATE settings SET value = json_quote(strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-9 days')) WHERE key = 'created_at'");
    assert_eq!(f.lib.backup_status().unwrap().warn_days, Some(9), "chưa lần nào thì đếm từ lúc tạo Thư viện");

    f.backup_days_ago(8);
    std::fs::rename(f.usb(), f.path("da-rut")).unwrap();
    f.backup().unwrap_err();
    let s = f.lib.backup_status().unwrap();
    assert_eq!(s.warn_days, Some(8), "lần hỏng không làm mất cảnh báo");
    assert_eq!(s.last.unwrap().error_code.as_deref(), Some("BACKUP_FOLDER_MISSING"));

    std::fs::rename(f.path("da-rut"), f.usb()).unwrap();
    f.backup().unwrap();
    assert_eq!(f.lib.backup_status().unwrap().warn_days, None);
}

// US-35

#[test]
fn khoi_phuc_ra_thu_muc_khac_du_sach_file_ban_doc_ban_nhap() {
    let mut f = Fixture::new();
    let a = f.add("a.md", "Bai a");
    f.import(ImportTarget::DocumentId(a), "a2.md", "Bai a ban moi");
    let gone = f.add("bo.md", "Trong thung rac");
    f.lib.delete_documents(&[gone]).unwrap();
    let s = f.lib.create_note(NoteTarget::SectionId(f.first)).unwrap();
    f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    f.lib.save_draft(&s.session_id, "Đang viết", Some("Dở dang")).unwrap();
    f.backup().unwrap();
    let before = library_files(&f.lib.path);

    let found = snapshots(&f.usb()).unwrap();
    assert_eq!((found.len(), found[0].book_count, found[0].document_count), (1, 1, 2));
    assert_eq!(found[0].library_path, f.lib.path);
    let mut steps = 0;
    let report = restore(&found[0].path, &f.path("lai"), &test_disk::Plenty, |_, _| steps += 1).unwrap();
    assert_eq!(report, RestoreReport::default());
    assert_eq!(steps, before.len() + 1);
    assert_eq!(library_files(&f.path("lai")), before);
    assert_eq!(library_files(&f.lib.path), before, "Thư viện đang dùng không bị đụng tới");
    let original = files::original_path(&f.path("lai"), &f.hash(a));
    assert!(std::fs::metadata(original).unwrap().permissions().readonly());

    let lib = Library::reopen_for_test(&f.path("lai"));
    assert_eq!(library_files(&f.path("lai")), before, "mở lên không dọn nhầm gì");
    let home = lib.home().unwrap();
    assert_eq!(home.drafts.len(), 1);
    assert_eq!(lib.backup_status().unwrap().last.unwrap().status, "ok");
    assert_eq!(lib.trash_lines().unwrap().len(), 2);
}

#[test]
fn chon_thu_muc_con_cua_thu_muc_backup_cung_nhan_ra() {
    let mut f = Fixture::new();
    assert!(matches!(snapshots(&f.usb()), Err(Error::BackupNotFound(_))));
    assert!(matches!(snapshots(&f.path("khong-co")), Err(Error::BackupFolderMissing(_))));
    f.backup().unwrap();
    for folder in [f.usb(), f.usb().join(ROOT), f.root()] {
        assert_eq!(snapshots(&folder).unwrap().len(), 1, "{folder:?}");
    }
}

#[test]
fn chi_khoi_phuc_vao_thu_muc_trong_ngoai_thu_muc_backup_va_du_cho() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    f.backup().unwrap();
    let snapshot = snapshots(&f.usb()).unwrap()[0].clone();
    let go = |to: &Path, free| restore(&snapshot.path, to, &test_disk::Free(free), |_, _| {});
    assert!(matches!(go(&f.lib.path, u64::MAX), Err(Error::DirNotEmpty(_))));
    assert!(matches!(go(&f.root().join("lai"), u64::MAX), Err(Error::DirNotWritable(_))));
    assert!(matches!(go(&f.path("lai"), snapshot.size_bytes - 1), Err(Error::NoRoom { .. })));
    assert!(!f.path("lai").exists());
    go(&f.path("lai"), snapshot.size_bytes).unwrap();
}

#[test]
fn file_hong_trong_backup_thi_khoi_phuc_phan_con_lai_va_ke_ten() {
    let mut f = Fixture::new();
    let (bad, old, trashed) = (f.add("hong.md", "Bai hong"), f.add("cu.md", "Ban cu"), f.add("rac.md", "Trong rac"));
    f.add("tot.md", "Bai tot");
    let hashes = [f.hash(bad), f.hash(old), f.hash(trashed)];
    f.import(ImportTarget::DocumentId(old), "moi.md", "Ban moi");
    f.lib.delete_documents(&[trashed]).unwrap();
    f.backup().unwrap();
    // Một file sai nội dung mà đúng cỡ, hai file mất hẳn.
    std::fs::write(pool_path(&f.root(), &hashes[0]), "Bai HONG").unwrap();
    for h in &hashes[1..] {
        std::fs::remove_file(pool_path(&f.root(), h)).unwrap();
    }
    let report = f.restore_latest("lai").unwrap();
    assert_eq!(report.damaged, ["hong", "cu (chỉ Bản cũ)", "rac (trong Thùng rác)"]);
    assert!(!files::original_path(&f.path("lai"), &hashes[0]).exists(), "không để file sai lại");
    assert_eq!(Library::reopen_for_test(&f.path("lai")).backup_status().unwrap().folder, Some(f.usb()));

    // Lần backup sau chép lại file đã mất khỏi thư mục backup.
    assert_eq!(f.backup().unwrap().files_copied, 2);
}

#[test]
fn database_trong_backup_hong_thi_bao_va_khong_de_lai_gi() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    f.backup().unwrap();
    let db = store::db_path(&snapshots(&f.usb()).unwrap()[0].path);
    let mut bytes = std::fs::read(&db).unwrap();
    bytes[5000] ^= 1;
    std::fs::write(&db, bytes).unwrap();
    assert!(matches!(f.restore_latest("lai"), Err(Error::BackupDamaged(_))));
    assert!(!f.path("lai").exists());
}

#[test]
fn rut_usb_giua_luc_khoi_phuc_thi_bao_khong_thay_thu_muc_va_khong_de_lai_gi() {
    let mut f = Fixture::new();
    f.add("a.md", "Bai a");
    f.add("b.md", "Bai b");
    f.backup().unwrap();
    let path = snapshots(&f.usb()).unwrap()[0].path.clone();
    let (usb, gone) = (f.usb(), f.path("da-rut"));
    let result = restore(&path, &f.path("lai"), &test_disk::Plenty, |done, _| {
        if done == 1 {
            std::fs::rename(&usb, &gone).unwrap();
        }
    });
    assert!(matches!(result, Err(Error::BackupFolderMissing(_))), "{result:?}");
    assert!(!f.path("lai").exists());
}

#[test]
fn may_khong_co_thu_muc_backup_cu_thi_nhac_chon_lai() {
    let mut f = Fixture::new();
    f.backup().unwrap();
    let old = f.usb();
    std::fs::rename(&old, f.path("usb-may-moi")).unwrap();
    let found = snapshots(&f.path("usb-may-moi")).unwrap();
    let report = restore(&found[0].path, &f.path("lai"), &test_disk::Plenty, |_, _| {}).unwrap();
    assert_eq!(report.missing_backup_folder, Some(old));
}

#[test]
fn manifest_tro_ra_ngoai_thu_vien_thi_khong_nhan() {
    let hash = "a".repeat(64);
    let entry = |path: &str, sha256: &str| Entry { path: path.into(), sha256: sha256.into(), size: 1, modified_ms: None };
    assert!(entry("views/12/index.html", &hash).is_safe());
    let paths = ["../x", "views/../../x", "C:/x", "/x", "library.db", "views/a:b", r"\\may\x", "tmp/x"];
    for bad in paths {
        assert!(!entry(bad, &hash).is_safe(), "{bad}");
    }
    assert!(!entry("views/1/x", "../../../../x").is_safe());
}

/// Thư mục backup tạo trên Windows, để biết bản Linux khôi phục được Thư viện mang từ Windows sang.
fn windows_sample() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-backup-windows")
}

/// Chạy trên Windows với TEMP là một thư mục không có tên người dùng, vì đường dẫn thư mục backup nằm trong database.
#[test]
#[ignore = "chỉ chạy khi cần tạo lại mẫu"]
fn tao_mau_backup_windows() {
    let mut f = Fixture::new();
    f.add("Ghi chú mạng.md", "# Mạng

Chữ tiếng Việt.");
    let docx = f.path("Báo cáo.docx");
    std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/mau-office/word.docx"), &docx).unwrap();
    let item = f.lib.import_begin(ImportTarget::SectionId(f.first), &[docx]).unwrap().pop().unwrap();
    let converted = Converted { html: Some("<h1>Báo cáo</h1><p>Nội dung</p>".into()), ..Default::default() };
    f.lib.import_commit(item.item_id.as_deref().unwrap(), false, Some(&converted), None).unwrap();
    f.backup().unwrap();
    let _ = std::fs::remove_dir_all(windows_sample());
    for file in files::walk(&f.usb()) {
        let to = windows_sample().join(&file);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::write(to, std::fs::read(f.usb().join(&file)).unwrap()).unwrap();
    }
}

#[test]
fn khoi_phuc_duoc_backup_tao_tren_windows() {
    let dir = tempfile::tempdir().unwrap();
    let found = snapshots(&windows_sample()).unwrap();
    assert_eq!(found.len(), 1);
    let to = dir.path().join("Thư viện");
    let report = restore(&found[0].path, &to, &test_disk::Plenty, |_, _| {}).unwrap();
    assert!(report.damaged.is_empty() && report.covers.is_empty(), "{report:?}");
    let lib = Library::reopen_for_test(&to);
    let books = lib.books(None).unwrap();
    assert_eq!((books.len(), books[0].title.as_str(), books[0].document_count), (1, "Học Docker", 2));
    let revisions: Vec<i64> = {
        let c = lib.db.conn();
        let mut q = c.prepare("SELECT id FROM revisions ORDER BY id").unwrap();
        q.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
    };
    assert!(lib.view_html(revisions[0]).unwrap().unwrap().contains("Chữ tiếng Việt."));
    assert!(lib.view_html(revisions[1]).unwrap().unwrap().contains("Nội dung"));
}
