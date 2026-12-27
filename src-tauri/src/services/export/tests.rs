//! Test Lưu file gốc và Xuất sách trên Thư viện mẫu trong %TEMP%.

use std::io::{Read, Write};

use super::*;
use crate::services::BookInput;
use crate::services::edit::NoteTarget;
use crate::services::import::ImportTarget;
use crate::services::library::test_disk;

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    book_id: i64,
    first: i64,
}

impl Fixture {
    fn new(title: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        std::fs::create_dir_all(dir.path().join("ra")).unwrap();
        let mut lib = Library::create_for_test(&library);
        let b = lib.create_book("r", &BookInput { title: title.into(), ..Default::default() }).unwrap();
        Fixture { dir, lib, book_id: b.book.id, first: b.sections[0].id }
    }

    fn out(&self) -> PathBuf {
        self.dir.path().join("ra")
    }

    fn add(&mut self, section_id: i64, name: &str, bytes: &[u8]) -> i64 {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        let item = self.lib.import_begin(ImportTarget::SectionId(section_id), &[path]).unwrap().pop().unwrap();
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id
    }

    fn section(&mut self, title: &str) -> i64 {
        self.lib.create_section(self.book_id, title).unwrap().sections.last().unwrap().id
    }

    fn original(&self, document_id: i64) -> PathBuf {
        self.lib.save_plan(document_id).unwrap().source.original
    }

    /// Làm File gốc sai nội dung mà vẫn đúng độ dài.
    fn damage(&self, document_id: i64) {
        let path = self.original(document_id);
        let len = std::fs::metadata(&path).unwrap().len() as usize;
        self.unlock(&path);
        std::fs::write(&path, vec![b'x'; len]).unwrap();
    }

    #[expect(clippy::permissions_set_readonly_false, reason = "file tạm của test")]
    fn unlock(&self, path: &Path) {
        let mut perms = std::fs::metadata(path).unwrap().permissions();
        perms.set_readonly(false);
        std::fs::set_permissions(path, perms).unwrap();
    }

    fn export(&self) -> Result<Exported, Error> {
        self.lib.export_plan(self.book_id).unwrap().run(&self.out(), |_, _| {})
    }
}

/// Mọi file và folder bên trong `dir`, xếp theo tên.
fn tree(dir: &Path) -> Vec<String> {
    fn walk(dir: &Path, root: &Path, all: &mut Vec<String>) {
        for e in std::fs::read_dir(dir).unwrap().flatten() {
            all.push(e.path().strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/"));
            if e.path().is_dir() {
                walk(&e.path(), root, all);
            }
        }
    }
    let mut all = Vec::new();
    walk(dir, dir, &mut all);
    all.sort();
    all
}

fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in files {
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

#[test]
fn luu_ra_giong_tung_byte_va_ten_dien_san_la_ten_luc_them() {
    let mut f = Fixture::new("Học Docker");
    let bytes = "Dòng một\r\nDòng hai\r\n".as_bytes();
    let id = f.add(f.first, "Ghi chú.md", bytes);
    f.lib.rename_document(id, "Tên khác").unwrap();
    assert_eq!(f.lib.original_name(id).unwrap(), "Ghi chú.md");

    let target = f.out().join("a.md");
    f.lib.save_plan(id).unwrap().run(&target).unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), bytes);
    // File lưu ra là của người dùng: sửa được, không như File gốc.
    assert!(!std::fs::metadata(&target).unwrap().permissions().readonly());
    assert_eq!(tree(&f.out()), ["a.md"], "không để lại file tạm");

    // Lưu đè: hộp lưu của Windows đã hỏi.
    std::fs::write(&target, "cũ").unwrap();
    f.lib.save_plan(id).unwrap().run(&target).unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), bytes);
}

#[test]
fn tai_lieu_zip_thi_luu_ra_dung_zip_do() {
    let mut f = Fixture::new("Học Docker");
    let bytes = zip_of(&[("bai.md", b"![](a.png)\n"), ("a.png", PNG)]);
    let id = f.add(f.first, "bai.zip", &bytes);
    assert_eq!(f.lib.original_name(id).unwrap(), "bai.zip");
    let target = f.out().join("bai.zip");
    f.lib.save_plan(id).unwrap().run(&target).unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), bytes);
}

#[test]
fn bai_viet_luu_ra_md_co_anh_thi_zip_va_them_lai_duoc() {
    let mut f = Fixture::new("Học Docker");
    let s = f.lib.create_note(NoteTarget::SectionId(f.first)).unwrap();
    let plain = f.lib.finish_edit(&s.session_id, "Bài một", Some("Chữ.\n"), None).unwrap().document.unwrap().id;
    assert_eq!(f.lib.original_name(plain).unwrap(), "Bài một.md");

    let s = f.lib.create_note(NoteTarget::SectionId(f.first)).unwrap();
    let image = f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    let body = format!("Xem ![]({image})\n");
    let id = f.lib.finish_edit(&s.session_id, "Bài hai", Some(&body), None).unwrap().document.unwrap().id;
    assert_eq!(f.lib.original_name(id).unwrap(), "Bài hai.zip");

    let target = f.out().join("Bài hai.zip");
    f.lib.save_plan(id).unwrap().run(&target).unwrap();
    let mut zip = zip::ZipArchive::new(std::fs::File::open(&target).unwrap()).unwrap();
    let mut text = String::new();
    zip.by_name("Bài hai.md").unwrap().read_to_string(&mut text).unwrap();
    assert_eq!(text, body);
    let again = f.add(f.first, "Lại.zip", &std::fs::read(&target).unwrap());
    assert_eq!(std::fs::read(f.original(again)).unwrap(), std::fs::read(&target).unwrap());
}

#[test]
fn file_goc_hong_hay_mat_thi_bao_va_khong_dung_toi_file_dang_co() {
    let mut f = Fixture::new("Học Docker");
    let id = f.add(f.first, "a.md", b"Noi dung");
    let target = f.out().join("a.md");
    std::fs::write(&target, "đang có").unwrap();
    f.damage(id);
    assert!(matches!(f.lib.save_plan(id).unwrap().run(&target), Err(Error::OriginalDamaged(_))));
    std::fs::remove_file(f.original(id)).unwrap();
    assert!(matches!(f.lib.save_plan(id).unwrap().run(&target), Err(Error::OriginalDamaged(_))));
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "đang có");
    assert_eq!(tree(&f.out()), ["a.md"]);
}

#[test]
fn khong_ghi_vao_trong_thu_vien() {
    let mut f = Fixture::new("Học Docker");
    let id = f.add(f.first, "a.md", b"Noi dung");
    let inside = f.lib.path.join("originals");
    assert!(matches!(f.lib.save_plan(id).unwrap().run(&inside.join("a.md")), Err(Error::DirNotWritable(_))));
    let plan = f.lib.export_plan(f.book_id).unwrap();
    assert!(matches!(plan.run(&f.lib.path, |_, _| {}), Err(Error::DirNotWritable(_))));
    assert!(matches!(plan.run(Path::new("ra"), |_, _| {}), Err(Error::DirNotWritable(_))));
}

#[test]
fn file_tai_tu_mang_thi_ban_luu_ra_van_co_dau() {
    let mut f = Fixture::new("Học Docker");
    let path = f.dir.path().join("mang.md");
    std::fs::write(test_disk::Web::beside(&path), "").unwrap();
    let id = f.add(f.first, "mang.md", b"Tai ve");
    let target = f.out().join("mang.md");
    f.lib.save_plan(id).unwrap().run(&target).unwrap();
    assert!(test_disk::Web::beside(&target).is_file());
}

#[test]
fn xuat_sach_danh_so_theo_muc_luc_ke_ca_muc_trong() {
    let mut f = Fixture::new("Học Docker");
    f.lib.rename_section(f.first, "Cơ bản").unwrap();
    let advanced = f.section("Nâng cao");
    f.section("Để sau");
    let a = f.add(f.first, "gioi thieu.md", b"Bai a");
    let b = f.add(f.first, "b.txt", b"Bai b");
    f.add(advanced, "c.md", b"Bai c");
    f.lib.rename_document(a, "Giới thiệu").unwrap();
    f.lib.move_documents(&[b], f.first, Some(a)).unwrap();
    let gone = f.add(f.first, "bo.md", b"Bai bo");
    f.lib.delete_documents(&[gone]).unwrap();

    let mut steps = Vec::new();
    let made = f.lib.export_plan(f.book_id).unwrap().run(&f.out(), |done, total| steps.push((done, total))).unwrap();
    assert_eq!(made, Exported { folder: f.out().join("Học Docker"), document_count: 3, damaged: vec![] });
    assert_eq!(steps, [(0, 3), (1, 3), (2, 3), (3, 3)]);
    assert_eq!(
        tree(&made.folder),
        ["01 Cơ bản", "01 Cơ bản/01 b.txt", "01 Cơ bản/02 Giới thiệu.md", "02 Nâng cao", "02 Nâng cao/01 c.md", "03 Để sau"]
    );
    assert_eq!(std::fs::read(made.folder.join("01 Cơ bản/02 Giới thiệu.md")).unwrap(), b"Bai a");
}

#[test]
fn folder_trung_ten_thi_them_so_khong_ghi_de() {
    let mut f = Fixture::new("Học Docker");
    f.add(f.first, "a.md", b"Bai a");
    let old = f.out().join("Học Docker");
    std::fs::create_dir(&old).unwrap();
    std::fs::write(old.join("cua toi.txt"), "giữ").unwrap();
    assert_eq!(f.export().unwrap().folder, f.out().join("Học Docker (2)"));
    assert_eq!(f.export().unwrap().folder, f.out().join("Học Docker (3)"));
    assert_eq!(tree(&old), ["cua toi.txt"]);
}

#[test]
fn khong_du_cho_thi_bao_truoc_khi_chep() {
    let mut f = Fixture::new("Học Docker");
    f.add(f.first, "a.md", b"12345");
    let id = f.add(f.first, "b.md", b"1234567");
    let path = f.lib.path.clone();
    drop(f.lib);
    f.lib = Library::reopen_with_disk_for_test(&path, Arc::new(test_disk::Free(11)));
    assert!(matches!(f.export(), Err(Error::NoRoom { need_bytes: 12, free_bytes: 11 })));
    assert!(tree(&f.out()).is_empty());
    f.lib.save_plan(id).unwrap().run(&f.out().join("b.md")).unwrap();
}

#[test]
fn mot_file_goc_hong_thi_van_xuat_phan_con_lai_va_bao_ten() {
    let mut f = Fixture::new("Học Docker");
    let bad = f.add(f.first, "hong.md", b"Bai hong");
    f.add(f.first, "tot.md", b"Bai tot");
    f.damage(bad);
    let made = f.export().unwrap();
    assert_eq!((made.document_count, made.damaged.as_slice()), (1, &["hong".to_owned()][..]));
    assert_eq!(tree(&made.folder), ["01 Nội dung", "01 Nội dung/02 tot.md"]);
}

#[test]
fn loi_giua_chung_thi_xoa_folder_do() {
    let mut f = Fixture::new("Học Docker");
    f.add(f.first, "a.md", b"Bai a");
    f.add(f.first, "b.md", b"Bai b");
    let folder = f.out().join("Học Docker");
    // Có ai đó đặt thư mục trùng tên file thứ hai trong lúc đang chép.
    let blocker = folder.join("01 Nội dung").join("02 b.md");
    let made = f.lib.export_plan(f.book_id).unwrap().run(&f.out(), |done, _| {
        if done == 1 {
            std::fs::create_dir(&blocker).unwrap();
        }
    });
    assert!(matches!(made, Err(Error::Io { .. })));
    assert!(!folder.exists());
}

#[test]
fn ten_dat_duoc_tren_windows() {
    assert_eq!(windows_name(r#"a\b/c:d*e?f"g<h>i|j"#, 80), "a-b-c-d-e-f-g-h-i-j");
    assert_eq!(windows_name("Hết rồi... ", 80), "Hết rồi");
    assert_eq!(windows_name("con", 80), "-con");
    assert_eq!(windows_name("LPT1.x", 80), "-LPT1.x");
    assert_eq!(windows_name("Console", 80), "Console");
    assert_eq!(windows_name("...", 80), "-");
    assert_eq!(windows_name(&"ề".repeat(200), 80).chars().count(), 80);
    // Emoji chiếm hai đơn vị, không bị cắt đôi.
    assert_eq!(windows_name("abc📦", 4), "abc");
}

#[test]
fn tu_100_thu_tro_len_thi_so_co_ba_chu_so() {
    assert_eq!(numbered(0, 99, "a"), "01 a");
    assert_eq!(numbered(8, 100, "a"), "009 a");
    assert_eq!(numbered(99, 100, "a"), "100 a");
}

#[test]
fn ten_dai_nhat_van_xuat_duoc() {
    let mut f = Fixture::new(&"Sách ".repeat(40));
    f.lib.rename_section(f.first, &"Mục ".repeat(50)).unwrap();
    let id = f.add(f.first, "a.md", b"Bai a");
    f.lib.rename_document(id, &"Bài? ".repeat(40)).unwrap();
    let made = f.export().unwrap();
    let longest = tree(&made.folder).into_iter().map(|p| p.encode_utf16().count()).max().unwrap();
    let book = made.folder.file_name().unwrap().to_str().unwrap().encode_utf16().count();
    assert!(book + 1 + longest <= 205, "{book} + {longest}");
}
