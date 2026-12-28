use std::io::Read;

use super::*;
use crate::services::BookInput;
use crate::services::import::ImportTarget;
use crate::services::library::test_disk;
use crate::services::reader::Position;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nanh mot";
const PNG2: &[u8] = b"\x89PNG\r\n\x1a\nanh hai";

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
        let input = BookInput { title: "Học Docker".into(), ..Default::default() };
        let book_id = lib.create_book("r1", &input).unwrap().book.id;
        let section_id = lib.book(book_id).unwrap().sections[0].id;
        Fixture { dir, lib, book_id, section_id }
    }

    fn library_dir(&self) -> PathBuf {
        self.dir.path().join("BokStorage")
    }

    fn add(&mut self, name: &str, bytes: &[u8]) -> i64 {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        let items = self.lib.import_begin(ImportTarget::SectionId(self.section_id), &[path]).unwrap();
        self.lib.import_commit(items[0].item_id.as_ref().unwrap(), true, None, None).unwrap().document.id
    }

    fn note(&mut self) -> EditSession {
        self.lib.create_note(NoteTarget::SectionId(self.section_id)).unwrap()
    }

    /// Tên các Tài liệu theo thứ tự trong Mục.
    fn titles(&self) -> Vec<String> {
        self.lib.book(self.book_id).unwrap().sections[0].documents.iter().map(|d| d.title.clone()).collect()
    }

    fn row(&self, id: i64) -> OpenRow {
        live_document(self.lib.db.conn(), id).unwrap()
    }

    fn original(&self, id: i64) -> Vec<u8> {
        std::fs::read(files::original_path(&self.lib.path, &self.row(id).blob_hash)).unwrap()
    }

    fn count(&self, sql: &str) -> i64 {
        self.lib.db.conn().query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn html(&self, id: i64) -> String {
        self.lib.view_html(self.row(id).revision_id).unwrap().unwrap()
    }

    /// Tên và nội dung mọi file trong .zip của Tài liệu.
    fn zip(&self, id: i64) -> Vec<(String, Vec<u8>)> {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(self.original(id))).unwrap();
        let mut all: Vec<_> = (0..zip.len())
            .map(|i| {
                let mut f = zip.by_index(i).unwrap();
                let mut bytes = Vec::new();
                f.read_to_end(&mut bytes).unwrap();
                (f.name().unwrap().to_string(), bytes)
            })
            .collect();
        all.sort();
        all
    }

    /// Tắt app đột ngột rồi mở lại.
    fn reopen(self) -> Self {
        let Fixture { dir, lib, book_id, section_id } = self;
        drop(lib);
        let lib = Library::reopen_for_test(&dir.path().join("BokStorage"));
        Fixture { dir, lib, book_id, section_id }
    }
}

fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in files {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

// US-37: Viết mới.

#[test]
fn bai_viet_moi_nam_cuoi_muc_hoac_ngay_sau_tai_lieu_dang_doc() {
    let mut f = Fixture::new();
    let a = f.add("a.md", b"# A");
    f.add("b.md", b"# B");
    let s = f.note();
    assert_eq!((s.is_new, s.changed, s.title.as_str(), s.body.as_str(), s.kind.as_str()), (true, false, "", "", "md"));
    f.lib.finish_edit(&s.session_id, "Cuối", Some("x\n"), None).unwrap();
    let s = f.lib.create_note(NoteTarget::AfterDocumentId(a)).unwrap();
    f.lib.finish_edit(&s.session_id, "Giữa", Some("y\n"), None).unwrap();
    assert_eq!(f.titles(), ["a", "Giữa", "b", "Cuối"]);
}

#[test]
fn bam_xong_thi_la_tai_lieu_binh_thuong_da_doc_va_tim_duoc_chu() {
    let mut f = Fixture::new();
    let s = f.note();
    let done = f.lib.finish_edit(&s.session_id, "Tóm tắt: Cơ bản?", Some("## Ý chính\n\n- Image\n"), None).unwrap();
    let doc = done.document.unwrap();
    assert_eq!((doc.title.as_str(), doc.kind.as_str(), doc.status), ("Tóm tắt: Cơ bản?", "md", ReadStatus::Done));
    assert_eq!(done.old_revision, None, "bản trống lúc tạo không phải Bản cũ");
    assert_eq!(f.original(doc.id), "## Ý chính\n\n- Image\n".as_bytes());
    assert_eq!(f.row(doc.id).file_name, "Tóm tắt Cơ bản.md");
    assert!(f.html(doc.id).contains("Ý chính"));
    assert_eq!(f.count("SELECT count(*) FROM doc_texts WHERE body LIKE '%Image%'"), 1);
    assert_eq!(f.count("SELECT count(*) FROM revisions WHERE origin = 'written'"), 1);
    assert_eq!(f.count("SELECT count(*) FROM trash_items"), 0);
    assert_eq!(f.count("SELECT count(*) FROM edit_sessions"), 0);
    // File trống lúc tạo không còn ai dùng.
    assert_eq!(files::original_hashes(&f.library_dir()).len(), 1);
    assert_eq!(f.lib.open_document(doc.id).unwrap().status, ReadStatus::Done);
}

#[test]
fn ten_trong_thi_lay_dong_chu_dau_khong_co_chu_thi_chua_dat_ten() {
    for (title, body, expected) in [
        ("", "## Ý **chính** của `bài`\n\nx\n", "Ý chính của bài"),
        ("  ", "---\ntitle: x\n---\n\n![ảnh](a.png)\n\nDòng một  \ndòng hai\n", "Dòng một"),
        ("", "- [ ] Mua sữa\n- [ ] Trả sách\n", "Mua sữa"),
        ("", "| VLAN | Dải |\n| --- | --- |\n", "VLAN"),
        ("", "```\n\nnpm test\n```\n", "npm test"),
        ("", "![](a.png)\n", "Chưa đặt tên"),
        (" Có   tên ", "x\n", "Có tên"),
    ] {
        let mut f = Fixture::new();
        let s = f.note();
        let done = f.lib.finish_edit(&s.session_id, title, Some(body), None).unwrap();
        assert_eq!(done.document.unwrap().title, expected, "{body}");
    }
    let mut f = Fixture::new();
    let s = f.note();
    let done = f.lib.finish_edit(&s.session_id, "", Some(&"ă".repeat(300)), None).unwrap();
    assert_eq!(done.document.unwrap().title.chars().count(), 200);
}

#[test]
fn ten_dai_qua_200_ky_tu_thi_bao_loi_va_giu_ban_nhap() {
    let mut f = Fixture::new();
    let s = f.note();
    let long = "a".repeat(201);
    assert!(matches!(f.lib.finish_edit(&s.session_id, &long, Some("x"), None), Err(Error::TitleInvalid { max: 200 })));
    assert!(f.lib.finish_edit(&s.session_id, &long[1..], Some("x"), None).is_ok());
}

#[test]
fn chua_go_gi_ma_roi_di_thi_khong_tao_bai_viet() {
    let mut f = Fixture::new();
    for body in [None, Some(""), Some(" \n")] {
        let s = f.note();
        let done = f.lib.finish_edit(&s.session_id, " ", body, None).unwrap();
        assert!(done.document.is_none());
        assert_eq!(f.titles(), Vec::<String>::new());
        assert_eq!(f.count("SELECT count(*) FROM documents") + f.count("SELECT count(*) FROM trash_items"), 0);
        assert!(files::original_hashes(&f.library_dir()).is_empty());
    }
    // Có tên mà chưa có chữ thì vẫn là đã gõ.
    let s = f.note();
    let done = f.lib.finish_edit(&s.session_id, "Để sau", None, None).unwrap();
    let doc = done.document.unwrap();
    assert_eq!((doc.title.as_str(), doc.status), ("Để sau", ReadStatus::Done));
    assert!(!f.lib.open_document(doc.id).unwrap().damaged);
}

#[test]
fn bai_co_anh_luu_thanh_zip_gom_md_va_anh() {
    let mut f = Fixture::new();
    let s = f.note();
    let src = f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    assert_eq!(f.lib.add_edit_image(&s.session_id, PNG).unwrap(), src, "dán hai lần chỉ có một file");
    let unused = f.lib.add_edit_image(&s.session_id, PNG2).unwrap();
    assert!(src.starts_with("images/") && src.ends_with(".png"), "{src}");
    let shown = f.lib.draft_image(&s.session_id, &src).unwrap().unwrap().read().unwrap().unwrap();
    assert_eq!(shown, ("image/png", PNG.to_vec()));
    assert!(f.lib.draft_image(&s.session_id, "images/khac.png").unwrap().is_none());
    assert!(f.lib.draft_image(&s.session_id, "https://x.vn/a.png").unwrap().is_none());

    let body = format!("Chữ\n\n![]({src})\n");
    let doc = f.lib.finish_edit(&s.session_id, "Bài/có ảnh", Some(&body), None).unwrap().document.unwrap();
    assert_eq!(f.zip(doc.id), [("Bài có ảnh.md".into(), body.into_bytes()), (src.clone(), PNG.to_vec())]);
    assert_ne!(src, unused);
    assert!(f.html(doc.id).contains(&format!("view:{src}")));
    assert_eq!(f.row(doc.id).file_name, "Bài có ảnh.zip");
    assert!(!files::draft_dir(&f.library_dir(), &s.session_id).exists());

    // Sửa tiếp: ảnh cũ vẫn hiện trong khung soạn; bỏ hết ảnh thì lại thành .md.
    let s = f.lib.begin_edit(doc.id).unwrap();
    let shown = f.lib.draft_image(&s.session_id, &src).unwrap().unwrap().read().unwrap().unwrap();
    assert_eq!(shown.1, PNG);
    f.lib.finish_edit(&s.session_id, &s.title, Some("Chữ\n"), None).unwrap();
    assert_eq!(f.original(doc.id), "Chữ\n".as_bytes());
    assert_eq!(f.row(doc.id).file_name, "Bài có ảnh.md");
}

#[test]
fn anh_theo_gioi_han_cua_them_file() {
    let mut f = Fixture::new();
    let s = f.note();
    let add = |f: &mut Fixture, bytes: &[u8]| f.lib.add_edit_image(&s.session_id, bytes);
    assert!(matches!(add(&mut f, b"khong phai anh"), Err(Error::FileTypeMismatch { .. })));
    assert!(matches!(add(&mut f, b"BM bitmap"), Err(Error::FileTypeMismatch { .. })));
    assert!(matches!(add(&mut f, b""), Err(Error::FileEmpty)));
    assert!(add(&mut f, b"<svg xmlns='http://www.w3.org/2000/svg'/>").unwrap().ends_with(".svg"));
    f.lib.db.conn().execute("INSERT INTO settings (key, value) VALUES ('max_file_mb', '0')", []).unwrap();
    assert!(matches!(add(&mut f, PNG), Err(Error::FileTooLarge { max_mb: 0, .. })));
    let path = f.dir.path().join("a.png");
    std::fs::write(&path, PNG).unwrap();
    assert!(matches!(read_image(&path, 3), Err(Error::FileTooLarge { .. })));
    assert_eq!(read_image(&path, 100).unwrap(), PNG);
    assert!(matches!(read_image(f.dir.path(), 100), Err(Error::FolderNotAccepted)));
}

// US-38: Sửa.

#[test]
fn chi_md_va_txt_sua_duoc() {
    let mut f = Fixture::new();
    let html = f.add("a.html", b"<p>x</p>");
    let png = f.add("a.png", PNG);
    let txt = f.add("a.txt", b"mot\nhai");
    for id in [html, png] {
        assert!(matches!(f.lib.begin_edit(id), Err(Error::NotEditable)));
    }
    let s = f.lib.begin_edit(txt).unwrap();
    assert_eq!((s.kind.as_str(), s.body.as_str(), s.is_new), ("txt", "mot\nhai", false));
    assert!(matches!(f.lib.add_edit_image(&s.session_id, PNG), Err(Error::NotEditable)));
    assert!(matches!(f.lib.begin_edit(999), Err(Error::DocumentNotFound(999))));
}

#[test]
fn bam_xong_thi_ban_truoc_thanh_ban_cu_va_trang_thai_doc_giu_nguyen() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"# A\n\ncu\n");
    f.lib.open_document(id).unwrap();
    let old = f.row(id).revision_id;
    let s = f.lib.begin_edit(id).unwrap();
    let done = f.lib.finish_edit(&s.session_id, "a", Some("# A\n\nmoi\n"), Some(5)).unwrap();
    let old_revision = done.old_revision.unwrap();
    assert_eq!(old_revision.id, old);
    assert_eq!(done.document.unwrap().status, ReadStatus::Reading);
    let row = f.row(id);
    assert_eq!((row.position.char_offset, row.file_name.as_str()), (Some(5), "a.md"));
    assert_eq!(f.original(id), b"# A\n\nmoi\n");
    assert_eq!(f.count("SELECT count(*) FROM revisions WHERE origin = 'edited' AND trash_id IS NULL"), 1);
    // Bản cũ còn nguyên, giữ 30 ngày.
    assert!(f.lib.view_html(old).unwrap().unwrap().contains("cu"));
    assert_eq!(
        f.count("SELECT count(*) FROM trash_items WHERE kind = 'revision' AND label = 'a' AND place = 'Học Docker › Nội dung' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+29 days')"),
        1
    );
}

#[test]
fn khong_doi_gi_thi_khong_tao_ban_moi() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"* a\n* b\n");
    f.lib.open_document(id).unwrap();
    let before = f.row(id).revision_id;
    for body in [None, Some("* a\n* b\n")] {
        let s = f.lib.begin_edit(id).unwrap();
        let done = f.lib.finish_edit(&s.session_id, &s.title, body, Some(3)).unwrap();
        assert_eq!(done.old_revision, None);
        assert_eq!(f.row(id).position.char_offset, Some(3), "vẫn đọc tiếp ở chỗ đang xem");
    }
    assert_eq!(f.row(id).revision_id, before);
    assert_eq!(f.count("SELECT count(*) FROM revisions"), 1);
    // Chỉ đổi tên cũng không tạo bản mới.
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.finish_edit(&s.session_id, "Tên khác", None, None).unwrap();
    assert_eq!(f.titles(), ["Tên khác"]);
    assert_eq!(f.count("SELECT count(*) FROM revisions"), 1);
}

#[test]
fn file_xuong_dong_kieu_windows_thi_giu_kieu_do() {
    let mut f = Fixture::new();
    let id = f.add("a.txt", b"mot\r\nhai\r\nba");
    f.lib.open_document(id).unwrap();
    f.lib.save_reading_now(id, Some(Position { char_offset: Some(5), ..Default::default() }), false).unwrap();
    let s = f.lib.begin_edit(id).unwrap();
    assert_eq!((s.body.as_str(), s.char_offset), ("mot\nhai\nba", Some(4)));
    f.lib.finish_edit(&s.session_id, "a", Some("mot\nhai\nbon"), Some(8)).unwrap();
    assert_eq!(f.original(id), b"mot\r\nhai\r\nbon");
    assert_eq!(f.row(id).position.char_offset, Some(10));
    assert_eq!(f.lib.begin_edit(id).unwrap().char_offset, Some(8));
}

#[test]
fn sua_md_trong_zip_giu_moi_file_khac_va_bo_anh_khong_dung_nua() {
    let mut f = Fixture::new();
    let text = "![](anh/1.png)\n\n![](anh/2.png)\n";
    let zip = zip_of(&[
        ("ghi/bai.md", text.as_bytes()),
        ("ghi/anh/1.png", PNG),
        ("ghi/anh/2.png", PNG2),
        ("ghi/anh/du.png", PNG2),
        ("ghi/so-lieu.csv", b"1,2"),
    ]);
    let id = f.add("bai.zip", &zip);
    let s = f.lib.begin_edit(id).unwrap();
    assert_eq!(s.body, text);
    let new = f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    let body = format!("![](anh/2.png)\n\n![]({new})\n");
    f.lib.finish_edit(&s.session_id, "bai", Some(&body), None).unwrap();
    let names: Vec<String> = f.zip(id).into_iter().map(|(n, _)| n).collect();
    let expected = ["ghi/anh/2.png", "ghi/anh/du.png", "ghi/bai.md", &format!("ghi/{new}"), "ghi/so-lieu.csv"];
    assert_eq!(names, expected);
    assert_eq!(f.row(id).file_name, "bai.zip");
    assert!(f.html(id).contains("view:ghi/anh/2.png") && f.html(id).contains(&format!("view:ghi/{new}")));
}

#[test]
fn file_goc_hong_thi_khong_mo_lan_sua_nao() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"abc");
    files::remove_original(&f.library_dir(), &f.row(id).blob_hash).unwrap();
    assert!(matches!(f.lib.begin_edit(id), Err(Error::OriginalDamaged(_))));
    assert_eq!(f.count("SELECT count(*) FROM edit_sessions"), 0);
}

#[test]
fn bo_thay_doi_thi_nhu_chua_sua() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"cu");
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    f.lib.save_draft(&s.session_id, "ten", Some("moi")).unwrap();
    f.lib.discard_edit(&s.session_id).unwrap();
    assert_eq!((f.titles(), f.original(id)), (vec!["a".to_owned()], b"cu".to_vec()));
    assert!(!files::draft_dir(&f.library_dir(), &s.session_id).exists());
    assert!(matches!(f.lib.discard_edit(&s.session_id), Err(Error::EditSessionInvalid)));
    assert!(matches!(f.lib.save_draft(&s.session_id, "", None), Err(Error::EditSessionInvalid)));
    assert!(matches!(f.lib.finish_edit(&s.session_id, "", None, None), Err(Error::EditSessionInvalid)));

    let s = f.note();
    f.lib.save_draft(&s.session_id, "Nháp", Some("x")).unwrap();
    f.lib.discard_edit(&s.session_id).unwrap();
    assert_eq!(f.titles(), ["a"]);
}

// US-39: tự lưu.

#[test]
fn mat_dien_giua_chung_thi_lan_mo_sau_con_ban_nhap_va_anh() {
    let mut f = Fixture::new();
    let s = f.note();
    let src = f.lib.add_edit_image(&s.session_id, PNG).unwrap();
    let body = format!("Dòng đầu\n\n![]({src})\n");
    f.lib.save_draft(&s.session_id, "", Some(&body)).unwrap();
    let mut f = f.reopen();
    let drafts = f.lib.home().unwrap().drafts;
    assert_eq!(
        drafts,
        [Draft { session_id: s.session_id.clone(), document_id: s.document_id, book_id: f.book_id, title: "Dòng đầu".into() }]
    );
    let again = f.lib.begin_edit(s.document_id).unwrap();
    assert_eq!((again.session_id.as_str(), again.body.as_str(), again.changed), (s.session_id.as_str(), body.as_str(), true));
    assert!(again.is_new && again.saved_at.is_some());
    assert!(f.lib.draft_image(&s.session_id, &src).unwrap().is_some());
    f.lib.finish_edit(&s.session_id, "", Some(&body), None).unwrap();
    assert!(f.lib.home().unwrap().drafts.is_empty());
    assert_eq!(f.titles(), ["Dòng đầu"]);
}

#[test]
fn mat_dien_luc_chua_sua_gi_thi_khong_nhac() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"x");
    f.lib.begin_edit(id).unwrap();
    f.note();
    let s = f.lib.begin_edit(id).unwrap();
    // Sửa rồi hoàn tác về như cũ: bản nháp cũng trống.
    f.lib.save_draft(&s.session_id, "a", Some("y")).unwrap();
    f.lib.save_draft(&s.session_id, "a", None).unwrap();
    std::fs::create_dir_all(f.library_dir().join("drafts").join("thua")).unwrap();
    let f = f.reopen();
    assert!(f.lib.home().unwrap().drafts.is_empty());
    assert_eq!(f.titles(), ["a"]);
    assert_eq!(f.count("SELECT count(*) FROM edit_sessions"), 0);
    assert!(files::draft_ids(&f.library_dir()).is_empty());
}

#[test]
fn o_dia_day_thi_khong_xong_duoc_nhung_ban_nhap_van_con() {
    let mut f = Fixture::new();
    let id = f.add("a.md", b"cu");
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.save_draft(&s.session_id, "a", Some("moi")).unwrap();
    let Fixture { dir, lib, book_id, section_id } = f;
    drop(lib);
    let lib = Library::reopen_with_disk_for_test(&dir.path().join("BokStorage"), Arc::new(test_disk::Free(1 << 30)));
    let mut f = Fixture { dir, lib, book_id, section_id };
    assert!(matches!(f.lib.finish_edit(&s.session_id, "a", Some("moi"), None), Err(Error::DiskLow { .. })));
    assert_eq!(f.original(id), b"cu");
    assert_eq!(f.lib.begin_edit(id).unwrap().body, "moi");
    f.lib.save_draft(&s.session_id, "a", Some("moi nua")).unwrap();
    assert_eq!(files::file_names(&files::tmp_dir(&f.library_dir())).len(), 0);
}

#[test]
fn ten_file_bo_ky_tu_windows_khong_cho() {
    assert_eq!(text::file_stem("a/b:c*?\"<>|d"), "a b c d");
    assert_eq!(text::file_stem("..."), "Bài viết");
    assert_eq!(text::file_stem(".gitignore. "), "gitignore");
}

// US-52: Sơ đồ.

#[test]
fn so_do_moi_la_file_svg_tim_duoc_chu_ben_trong() {
    let mut f = Fixture::new();
    let s = f.lib.create_diagram(NoteTarget::SectionId(f.section_id)).unwrap();
    assert_eq!((s.is_new, s.kind.as_str(), s.body.as_str()), (true, "diagram", ""));
    let svg = diagram::tests::svg(&["Máy chủ web", "Cơ sở dữ liệu"]);
    assert!(f.lib.finish_edit(&s.session_id, "", Some("<svg></svg>"), None).is_err(), "không phải Sơ đồ");
    let doc = f.lib.finish_edit(&s.session_id, "", Some(&svg), None).unwrap().document.unwrap();
    assert_eq!((doc.title.as_str(), doc.kind.as_str()), ("Máy chủ web", "diagram"));
    assert_eq!((f.original(doc.id), f.row(doc.id).file_name.as_str()), (svg.into_bytes(), "Máy chủ web.svg"));
    let found = f.lib.search("co so du lieu", 50, 0).unwrap().results;
    assert_eq!(found.iter().map(|r| r.document_id).collect::<Vec<_>>(), [Some(doc.id)]);
    assert_eq!(f.lib.original_file(f.row(doc.id).revision_id).unwrap().unwrap().1, "image/svg+xml");
}

#[test]
fn sua_so_do_giu_ban_cu_va_chua_ve_gi_thi_khong_tao() {
    let mut f = Fixture::new();
    let first = diagram::tests::svg(&["Một"]);
    let id = f.add("mang.svg", first.as_bytes());
    assert_eq!(f.row(id).kind, "diagram", "thêm lại file Sơ đồ thì vẫn sửa được");
    let s = f.lib.begin_edit(id).unwrap();
    assert_eq!((s.body.as_str(), s.title.as_str()), (first.as_str(), "mang"));
    let done = f.lib.finish_edit(&s.session_id, "mang", Some(&diagram::tests::svg(&["Hai"])), None).unwrap();
    assert!(done.old_revision.is_some());
    assert_eq!(f.row(id).file_name, "mang.svg");

    let s = f.lib.create_diagram(NoteTarget::AfterDocumentId(id)).unwrap();
    assert!(f.lib.finish_edit(&s.session_id, "Có tên", None, None).unwrap().document.is_none());
    assert_eq!(f.titles(), ["mang"]);

    let plain = f.add("anh.svg", b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>");
    assert_eq!(f.row(plain).kind, "image");
    assert!(matches!(f.lib.begin_edit(plain), Err(Error::NotEditable)));
}

#[test]
fn so_do_ve_do_thi_man_hinh_chinh_nhac_bang_ten_khoi_dau() {
    let mut f = Fixture::new();
    let s = f.lib.create_diagram(NoteTarget::SectionId(f.section_id)).unwrap();
    f.lib.save_draft(&s.session_id, "", Some(&diagram::tests::svg(&["Router"]))).unwrap();
    let f = f.reopen();
    assert_eq!(f.lib.drafts().unwrap()[0].title, "Router");
}

// US-53: vẽ thẳng lên bài đang viết.

fn drawn(at: i64, quote: &str) -> DraftStroke {
    let anchor = strokes::Anchor { char_offset: at, quote: quote.into(), image_width: None };
    DraftStroke { anchor, color: strokes::Pen::Red, points: vec![0, 0, 300, 40], picture: None }
}

/// Chữ mà các nét của Tài liệu đang bám vào, và chỗ của chúng.
fn drawn_on(f: &Fixture, id: i64) -> Vec<(String, i64)> {
    let anchors = f.lib.strokes(id).unwrap().into_iter().map(|s| s.place.anchor.unwrap());
    anchors.map(|a| (a.quote, a.char_offset)).collect()
}

#[test]
fn net_ve_nam_trong_ban_nhap_xong_moi_vao_tai_lieu() {
    let mut f = Fixture::new();
    let id = f.add("a.md", "Một.\n\nHai con mèo.\n".as_bytes());
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.save_draft_strokes(&s.session_id, Some(&[drawn(0, "Hai con mèo.")])).unwrap();
    assert!(drawn_on(&f, id).is_empty());

    let mut f = f.reopen();
    let s = f.lib.begin_edit(id).unwrap();
    assert!((s.drawn, s.changed, s.strokes.len()) == (true, false, 1), "tắt ngang thì còn nét, chữ vẫn là chưa sửa");
    let done = f.lib.finish_edit(&s.session_id, "a", None, None).unwrap();
    assert_eq!(done.old_revision, None, "chỉ vẽ thì không tạo bản mới");
    assert_eq!(drawn_on(&f, id), [("Hai con mèo.".to_string(), 6)]);

    // Sửa chữ phía trước: chỗ bám đi theo chữ. Tẩy hết thì Tài liệu cũng hết nét.
    let s = f.lib.begin_edit(id).unwrap();
    assert_eq!((s.drawn, s.strokes.len()), (false, 1));
    f.lib.save_draft_strokes(&s.session_id, Some(&[drawn(0, "Hai con mèo."), drawn(0, "Mới")])).unwrap();
    f.lib.finish_edit(&s.session_id, "a", Some("Mới thêm.\n\nMột.\n\nHai con mèo.\n"), None).unwrap();
    assert_eq!(drawn_on(&f, id), [("Hai con mèo.".to_string(), 17), ("Mới".to_string(), 0)]);
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.save_draft_strokes(&s.session_id, Some(&[])).unwrap();
    f.lib.finish_edit(&s.session_id, "a", None, None).unwrap();
    assert!(drawn_on(&f, id).is_empty());
}

#[test]
fn bo_thay_doi_thi_net_nhu_truoc_net_sai_thi_khong_cat() {
    let mut f = Fixture::new();
    let id = f.add("a.md", "Một.\n".as_bytes());
    let revision = f.row(id).revision_id;
    let place = strokes::StrokePlace { page_no: None, anchor: Some(drawn(0, "Một.").anchor) };
    f.lib.add_stroke(id, revision, place, strokes::Pen::Blue, &[1, 2], None).unwrap();
    let s = f.lib.begin_edit(id).unwrap();
    f.lib.save_draft_strokes(&s.session_id, Some(&[])).unwrap();
    let wrong = DraftStroke { points: vec![1], ..drawn(0, "Một.") };
    assert!(matches!(f.lib.save_draft_strokes(&s.session_id, Some(&[wrong])), Err(Error::PositionInvalid)));
    f.lib.discard_edit(&s.session_id).unwrap();
    assert_eq!(drawn_on(&f, id), [("Một.".to_string(), 0)]);
}

#[test]
fn bai_moi_chi_co_net_ve_thi_van_la_mot_tai_lieu() {
    let mut f = Fixture::new();
    let s = f.note();
    f.lib.save_draft_strokes(&s.session_id, Some(&[drawn(0, "")])).unwrap();
    let id = f.lib.finish_edit(&s.session_id, "", None, None).unwrap().document.unwrap().id;
    assert_eq!((f.titles(), f.lib.strokes(id).unwrap().len()), (vec!["Chưa đặt tên".to_string()], 1));
    // Vẽ rồi tẩy hết thì như chưa làm gì.
    let s = f.note();
    f.lib.save_draft_strokes(&s.session_id, Some(&[])).unwrap();
    assert!(f.lib.finish_edit(&s.session_id, "", None, None).unwrap().document.is_none());
}

#[test]
fn lui_dau_dong_va_dong_trong_con_nguyen_luc_doc() {
    let mut f = Fixture::new();
    let s = f.note();
    let body = "\u{2003}\u{2003}Lùi vào.\n\n&nbsp;\n\na \u{a0}\u{a0}b\n";
    let id = f.lib.finish_edit(&s.session_id, "A", Some(body), None).unwrap().document.unwrap().id;
    let html = f.html(id);
    assert!(html.contains(">\u{2003}\u{2003}Lùi vào.</p>"), "{html}");
    assert!(html.contains("a \u{a0}\u{a0}b") || html.contains("a &nbsp;&nbsp;b"), "{html}");
    assert_eq!(html.matches("<p").count(), 3, "{html}");
}
