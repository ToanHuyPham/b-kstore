//! Test Thêm file trên Thư viện mẫu trong %TEMP%, ngoài OneDrive.

use super::*;
use crate::services::BookInput;
use crate::services::library::test_disk;
use tempfile::TempDir;

/// Một PDF nhỏ nhất pdf.js mở được không quan trọng ở đây: Rust chỉ xem phần đầu, Trang do giao diện đếm.
const PDF: &[u8] = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";
const JPG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 0, 16, b'J', b'F', b'I', b'F', 0, 1];
const GIF: &[u8] = b"GIF89a\x01\0\x01\0\x80\0\0\xff\xff\xff\0\0\0!\xf9\x04\x01\0\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02D\x01\0;";
const WEBP: &[u8] = b"RIFF\x1a\0\0\0WEBPVP8L\x0d\0\0\0\x2f\0\0\0\x10\x07\x10\x11\x11\x88\x88\xfe\x07\0";
const SVG: &[u8] = b"<?xml version=\"1.0\"?>\n<!-- ve tay -->\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"4\" height=\"4\"/>";
const EXE: &[u8] = b"MZ\x90\0\x03\0\0\0\x04\0\0\0\xff\xff\0\0This program cannot be run in DOS mode.";

/// Thư viện mẫu có một Sách "Học Docker" với Mục "Nội dung", và một thư mục "Tai" giả làm Downloads.
struct Fixture {
    dir: TempDir,
    lib: Library,
    section_id: i64,
    book_id: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("BookStore");
        std::fs::create_dir(&path).unwrap();
        std::fs::create_dir(dir.path().join("Tai")).unwrap();
        let mut lib = Library::create_for_test(&path);
        let input = BookInput { title: "Học Docker".into(), ..Default::default() };
        let book = lib.create_book("r1", &input).unwrap();
        Fixture { dir, section_id: book.sections[0].id, book_id: book.book.id, lib }
    }

    fn library_dir(&self) -> PathBuf {
        self.lib.path.clone()
    }

    /// File của người dùng trong thư mục Tai.
    fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.dir.path().join("Tai").join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    fn begin(&mut self, paths: &[PathBuf]) -> Vec<ImportItem> {
        self.lib.import_begin(ImportTarget { section_id: self.section_id }, paths).unwrap()
    }

    fn begin_one(&mut self, name: &str, bytes: &[u8]) -> ImportItem {
        let path = self.file(name, bytes);
        self.begin(&[path]).pop().unwrap()
    }

    /// Thêm một file và ghi luôn. PDF thì giả như pdf.js đếm được 3 Trang.
    fn add(&mut self, name: &str, bytes: &[u8]) -> Committed {
        let item = self.begin_one(name, bytes);
        assert!(matches!(item.state, ItemState::Ready), "{name}: {:?}", item.state);
        self.commit(&item, false).unwrap()
    }

    fn commit(&mut self, item: &ImportItem, allow_duplicate: bool) -> Result<Committed, Error> {
        let converted = (item.kind == Some(Kind::Pdf)).then(pdf_converted);
        self.lib.import_commit(item.item_id.as_deref().unwrap(), allow_duplicate, converted.as_ref(), None)
    }

    /// Lỗi của file bị từ chối.
    fn rejected(&mut self, name: &str, bytes: &[u8]) -> Error {
        match self.begin_one(name, bytes).state {
            ItemState::Rejected(e) => e,
            other => panic!("{name}: cần bị từ chối, nhận {other:?}"),
        }
    }

    /// Tên các Tài liệu trong Mục, theo thứ tự.
    fn titles(&self) -> Vec<String> {
        let book = self.lib.book(self.book_id).unwrap();
        let section = book.sections.iter().find(|s| s.id == self.section_id).unwrap();
        section.documents.iter().map(|d| d.title.clone()).collect()
    }

    fn count(&self, table: &str) -> i64 {
        self.lib.db.conn().query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0)).unwrap()
    }

    fn tmp_files(&self) -> usize {
        std::fs::read_dir(files::tmp_dir(&self.library_dir())).map(|d| d.count()).unwrap_or(0)
    }

    fn original_files(&self) -> Vec<String> {
        let mut all = files::original_hashes(&self.library_dir());
        all.sort();
        all
    }

    /// Tắt app (kể cả tắt ngang: không có bước đóng nào) rồi mở lại.
    fn restart(&mut self) {
        let path = self.library_dir();
        self.lib = Library::reopen_for_test(&path);
    }

    fn sql(&self, sql: &str) {
        self.lib.db.conn().execute_batch(sql).unwrap();
    }
}

fn pdf_converted() -> Converted {
    Converted {
        page_count: Some(3),
        texts: vec![
            ConvertedText { page_no: Some(1), body: "Docker là gì".into() },
            ConvertedText { page_no: Some(3), body: "Image và container".into() },
        ],
    }
}

/// Mọi Tài liệu có đúng một bản đang dùng, File gốc của bản đó còn trên đĩa và đúng mã băm.
fn assert_no_empty_document(f: &Fixture) {
    let c = f.lib.db.conn();
    let mut stmt = c
        .prepare(
            "SELECT d.id, (SELECT count(*) FROM revisions r WHERE r.document_id = d.id AND r.trash_id IS NULL),
                    (SELECT r.blob_hash FROM revisions r WHERE r.document_id = d.id AND r.trash_id IS NULL)
             FROM documents d",
        )
        .unwrap();
    let rows: Vec<(i64, i64, Option<String>)> =
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().map(Result::unwrap).collect();
    for (id, live, hash) in rows {
        assert_eq!(live, 1, "Tài liệu {id} phải có đúng một bản đang dùng");
        let hash = hash.unwrap();
        let bytes = std::fs::read(files::original_path(&f.library_dir(), &hash)).expect("File gốc còn trên đĩa");
        assert_eq!(files::sha256_hex(&bytes), hash, "File gốc của Tài liệu {id} đủ từng byte");
    }
}

// US-09: thêm nhiều file vào Mục

#[test]
fn them_pdf_md_txt_va_anh_thi_moi_file_thanh_mot_tai_lieu_ten_bo_duoi() {
    let mut f = Fixture::new();
    let paths = [
        f.file("Docker Handbook.pdf", PDF),
        f.file("Cheatsheet.md", b"# Lenh hay dung\n\ndocker ps\n"),
        f.file("ghi chu.txt", "Ghi chú".as_bytes()),
        f.file("So do mang.png", PNG),
        f.file("anh.jpg", JPG),
        f.file("dong.gif", GIF),
        f.file("nen.webp", WEBP),
        f.file("ve tay.svg", SVG),
    ];
    let items = f.begin(&paths);
    assert!(items.iter().all(|i| matches!(i.state, ItemState::Ready)), "{items:?}");
    for item in &items {
        f.commit(item, false).unwrap();
    }

    let book = f.lib.book(f.book_id).unwrap();
    let docs = &book.sections[0].documents;
    let got: Vec<(&str, Option<&str>)> = docs.iter().map(|d| (d.title.as_str(), d.kind.as_deref())).collect();
    assert_eq!(
        got,
        [
            ("anh", Some("image")),
            ("Cheatsheet", Some("md")),
            ("Docker Handbook", Some("pdf")),
            ("dong", Some("image")),
            ("ghi chu", Some("txt")),
            ("nen", Some("image")),
            ("So do mang", Some("image")),
            ("ve tay", Some("image")),
        ]
    );
    let pdf = docs.iter().find(|d| d.title == "Docker Handbook").unwrap();
    assert_eq!(pdf.page_count, Some(3));
    assert!(docs.iter().all(|d| d.status == ReadStatus::Unread));
    assert_eq!(f.tmp_files(), 0, "tmp/ trống sau khi ghi xong");
    assert_no_empty_document(&f);
}

#[test]
fn file_moi_nam_cuoi_muc_xep_theo_ten_voi_so_doc_nhu_so() {
    let mut f = Fixture::new();
    f.add("Gioi thieu.md", b"a");
    let paths = [f.file("10 Mang.md", b"10"), f.file("2 Volume.md", b"2"), f.file("1 Cai dat.md", b"1")];
    let items = f.begin(&paths);
    let names: Vec<&str> = items.iter().map(|i| i.file_name.as_str()).collect();
    assert_eq!(names, ["1 Cai dat.md", "2 Volume.md", "10 Mang.md"]);
    for item in &items {
        f.commit(item, false).unwrap();
    }
    assert_eq!(f.titles(), ["Gioi thieu", "1 Cai dat", "2 Volume", "10 Mang"]);
}

#[test]
fn file_cua_nguoi_dung_giu_nguyen_file_goc_la_ban_chep_chi_doc() {
    let mut f = Fixture::new();
    let path = f.file("Docker Handbook.pdf", PDF);
    let item = f.begin(std::slice::from_ref(&path)).pop().unwrap();
    f.commit(&item, false).unwrap();

    assert_eq!(std::fs::read(&path).unwrap(), PDF, "file ban đầu còn nguyên chỗ cũ");
    let hash = files::sha256_hex(PDF);
    assert_eq!(f.original_files(), std::slice::from_ref(&hash));
    let original = files::original_path(&f.library_dir(), &hash);
    assert_eq!(std::fs::read(&original).unwrap(), PDF);
    assert!(std::fs::metadata(&original).unwrap().permissions().readonly());
}

#[test]
fn qua_100_file_thi_bao_va_chua_them_file_nao() {
    let mut f = Fixture::new();
    let paths: Vec<PathBuf> = (0..101).map(|i| f.file(&format!("{i}.md"), b"x")).collect();
    match f.lib.import_begin(ImportTarget { section_id: f.section_id }, &paths) {
        Err(Error::TooManyFiles { max: 100, count: 101 }) => {}
        other => panic!("cần TooManyFiles, nhận {other:?}"),
    }
    assert_eq!(f.tmp_files(), 0);
    assert_eq!(f.count("documents"), 0);

    let items = f.begin(&paths[..100]);
    assert_eq!(items.len(), 100, "đúng 100 file thì được");
}

#[test]
fn dung_giua_chung_thi_file_da_xong_duoc_giu_file_con_lai_bo_qua() {
    let mut f = Fixture::new();
    let paths = [f.file("1.md", b"1"), f.file("2.md", b"2"), f.file("3.md", b"3")];
    let items = f.begin(&paths);
    f.commit(&items[0], false).unwrap();

    let rest: Vec<String> = items[1..].iter().map(|i| i.item_id.clone().unwrap()).collect();
    f.lib.import_cancel(&rest);

    assert_eq!(f.titles(), ["1"]);
    assert_eq!(f.tmp_files(), 0, "file chưa ghi được xóa khỏi tmp/");
    assert!(matches!(f.commit(&items[1], false), Err(Error::ImportItemInvalid(_))), "đã hủy thì không ghi được nữa");
    assert_eq!(f.original_files().len(), 1);
}

#[test]
fn gui_lai_cung_item_id_thi_nhan_lai_tai_lieu_da_ghi() {
    let mut f = Fixture::new();
    let item = f.begin_one("a.md", b"a");
    let first = f.commit(&item, false).unwrap();
    let again = f.commit(&item, false).unwrap();
    assert_eq!(first.document.id, again.document.id);
    assert_eq!(f.count("documents"), 1);
}

#[test]
fn item_id_la_thi_bao_import_item_invalid() {
    let mut f = Fixture::new();
    assert!(matches!(f.lib.import_commit("khong-co", false, None, None), Err(Error::ImportItemInvalid(_))));
}

#[test]
fn muc_khong_co_hoac_trong_thung_rac_thi_khong_nhan_file() {
    let mut f = Fixture::new();
    let path = f.file("a.md", b"a");
    assert!(matches!(
        f.lib.import_begin(ImportTarget { section_id: 999 }, std::slice::from_ref(&path)),
        Err(Error::SectionNotFound(999))
    ));
    let other = f.lib.create_section(f.book_id, "Nâng cao").unwrap().sections[1].id;
    f.lib.delete_section(other).unwrap();
    assert!(matches!(f.lib.import_begin(ImportTarget { section_id: other }, &[path]), Err(Error::ItemInTrash)));
}

#[test]
fn chu_trong_pdf_md_txt_duoc_ghi_lai_de_tim_anh_thi_khong_co_chu() {
    let mut f = Fixture::new();
    f.add("Docker Handbook.pdf", PDF);
    f.add("Cheatsheet.md", "\u{FEFF}# Lệnh\n\ndocker ps\ndocker images\n\n\n- Volume\n".as_bytes());
    f.add("So do.png", PNG);

    let c = f.lib.db.conn();
    let mut stmt = c
        .prepare(
            "SELECT v.kind, v.has_text, t.page_no, t.char_start, t.body FROM revisions v
             LEFT JOIN doc_texts t ON t.revision_id = v.id ORDER BY v.id, t.seq",
        )
        .unwrap();
    type Row = (String, bool, Option<i64>, Option<i64>, Option<String>);
    let rows: Vec<Row> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    let s = |x: &str| Some(x.to_owned());
    assert_eq!(
        rows,
        [
            ("pdf".into(), true, Some(1), Some(0), s("Docker là gì")),
            ("pdf".into(), true, Some(3), Some(12), s("Image và container")),
            ("md".into(), true, None, Some(0), s("# Lệnh")),
            ("md".into(), true, None, Some(8), s("docker ps\ndocker images")),
            ("md".into(), true, None, Some(34), s("- Volume")),
            ("image".into(), false, None, None, None),
        ]
    );
}

#[test]
fn pdf_scan_khong_co_chu_thi_has_text_la_0() {
    let mut f = Fixture::new();
    let item = f.begin_one("Scan.pdf", PDF);
    let converted = Converted { page_count: Some(2), texts: vec![ConvertedText { page_no: Some(1), body: "  ".into() }] };
    f.lib.import_commit(item.item_id.as_deref().unwrap(), false, Some(&converted), None).unwrap();
    let has_text: bool = f.lib.db.conn().query_row("SELECT has_text FROM revisions", [], |r| r.get(0)).unwrap();
    assert!(!has_text);
}

#[test]
fn pdf_khong_co_so_trang_hoac_trang_ngoai_file_thi_khong_ghi_va_van_giu_file() {
    let mut f = Fixture::new();
    let item = f.begin_one("a.pdf", PDF);
    let id = item.item_id.clone().unwrap();
    let bad = [
        None,
        Some(Converted { page_count: Some(0), texts: vec![] }),
        Some(Converted { page_count: Some(2), texts: vec![ConvertedText { page_no: Some(3), body: "x".into() }] }),
    ];
    for converted in &bad {
        assert!(matches!(f.lib.import_commit(&id, false, converted.as_ref(), None), Err(Error::ConvertedInvalid(_))));
    }
    assert_eq!(f.count("documents"), 0);
    f.commit(&item, false).unwrap();
    assert_eq!(f.titles(), ["a"]);
}

// US-10: từ chối file không đọc được

#[test]
fn noi_dung_khong_khop_duoi_thi_bao_file_nay_khong_phai() {
    let mut f = Fixture::new();
    for (name, bytes, expected) in [
        ("setup.pdf", EXE, "PDF"),
        ("anh.png", b"chi la chu".as_slice(), "ảnh"),
        ("anh.jpg", PDF, "ảnh"),
        ("ve.svg", b"<html><body>khong phai svg</body></html>".as_slice(), "ảnh SVG"),
        ("ve.svg", PNG, "ảnh SVG"),
        ("ghi chu.txt", EXE, "file chữ"),
        ("Cheatsheet.md", PNG, "Markdown"),
    ] {
        match f.rejected(name, bytes) {
            Error::FileTypeMismatch { expected: e } => assert_eq!(e, expected, "{name}"),
            other => panic!("{name}: cần FileTypeMismatch, nhận {other:?}"),
        }
    }
    assert_eq!(f.tmp_files(), 0, "file bị từ chối không để lại gì trong tmp/");
}

#[test]
fn anh_dung_duoi_khac_loai_anh_van_nhan_vi_van_la_anh() {
    let mut f = Fixture::new();
    f.add("chup man hinh.jpg", PNG);
    let (_, mime) = f.lib.original_file(1).unwrap().unwrap();
    assert_eq!(mime, "image/png", "kiểu ảnh theo nội dung, không theo đuôi");
}

#[test]
fn loai_chua_doc_duoc_thi_bao_theo_duoi() {
    let mut f = Fixture::new();
    for (name, ext) in [("setup.exe", "exe"), ("Bao cao.docm", "docm"), ("Bao cao.DOCX", "docx"), ("README", "")] {
        match f.rejected(name, b"noi dung") {
            Error::FileTypeUnsupported { ext: e } => assert_eq!(e, ext, "{name}"),
            other => panic!("{name}: cần FileTypeUnsupported, nhận {other:?}"),
        }
    }
}

#[test]
fn thu_muc_thi_khong_nhan() {
    let mut f = Fixture::new();
    let folder = f.dir.path().join("Tai").join("Anh chup");
    std::fs::create_dir(&folder).unwrap();
    let item = f.begin(&[folder]).pop().unwrap();
    assert!(matches!(item.state, ItemState::Rejected(Error::FolderNotAccepted)));
}

#[test]
fn file_trong_hoac_qua_lon_thi_khong_nhan() {
    let mut f = Fixture::new();
    assert!(matches!(f.rejected("trong.pdf", b""), Error::FileEmpty));

    f.sql("INSERT INTO settings (key, value) VALUES ('max_file_mb', '1')");
    let big = [PDF, &vec![b' '; 1024 * 1024]].concat();
    match f.rejected("Lon.pdf", &big) {
        Error::FileTooLarge { size_mb: 2, max_mb: 1 } => {}
        other => panic!("cần FileTooLarge, nhận {other:?}"),
    }
}

#[test]
fn file_chu_luu_bang_bang_ma_cu_van_nhan_va_chu_dung_dau() {
    let mut f = Fixture::new();
    // "Tiếng Việt" theo Windows-1258, và "Học" theo UTF-16 của Notepad.
    f.add("cu.txt", b"Ti\xea\xecng Vi\xea\xf2t");
    f.add("notepad.txt", b"\xff\xfeH\0\xcd\x1ec\0");
    let mut stmt = f.lib.db.conn().prepare("SELECT body FROM doc_texts ORDER BY revision_id").unwrap();
    let bodies: Vec<String> = stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
    assert_eq!(bodies, ["Tiếng Việt", "Học"]);
}

#[test]
fn file_khong_phai_chu_hoac_svg_sai_bang_ma_thi_tu_choi() {
    let mut f = Fixture::new();
    assert!(matches!(f.rejected("a.txt", b"\x01\x02\xff\x00"), Error::FileTypeMismatch { expected: "file chữ" }));
    assert!(matches!(f.rejected("b.svg", b"<svg>H\xf2c</svg>"), Error::TextNotUtf8));
}

#[test]
fn file_khong_doc_duoc_thi_bao_va_khong_dung_cac_file_khac() {
    let mut f = Fixture::new();
    let gone = f.dir.path().join("Tai").join("da xoa.pdf");
    let paths = [f.file("a.md", b"a"), gone, f.file("setup.pdf", EXE), f.file("b.md", b"b")];
    let items = f.begin(&paths);
    let states: Vec<(&str, bool)> =
        items.iter().map(|i| (i.file_name.as_str(), matches!(i.state, ItemState::Ready))).collect();
    assert_eq!(states, [("a.md", true), ("b.md", true), ("da xoa.pdf", false), ("setup.pdf", false)]);
    assert!(matches!(items[2].state, ItemState::Rejected(Error::FileUnreadable { .. })));
}

#[test]
fn pdf_co_password_hoac_hong_thi_bo_file_va_bao_ly_do() {
    let mut f = Fixture::new();
    for (failure, check) in [
        (ConvertFailure::Password, (|e| matches!(e, Error::FilePassword)) as fn(&Error) -> bool),
        (ConvertFailure::Corrupt, |e| matches!(e, Error::FileCorrupt)),
    ] {
        let item = f.begin_one("Hop dong.pdf", PDF);
        let id = item.item_id.unwrap();
        let err = f.lib.import_commit(&id, false, None, Some(failure)).unwrap_err();
        assert!(check(&err), "{err:?}");
        assert_eq!(f.tmp_files(), 0);
        assert!(matches!(f.lib.import_commit(&id, false, None, None), Err(Error::ImportItemInvalid(_))));
    }
    assert_eq!(f.count("documents"), 0);
    assert!(f.original_files().is_empty());
}

// US-11: báo file trùng

#[test]
fn file_giong_het_tung_byte_thi_bao_da_co_va_chi_them_khi_chon_van_them() {
    let mut f = Fixture::new();
    f.add("Cheatsheet.md", b"# Lenh");
    // Khác tên vẫn là trùng: chỉ xét nội dung.
    let item = f.begin_one("Ban sao.md", b"# Lenh");
    match &item.state {
        ItemState::Duplicate { found_in: Some(found) } => {
            assert_eq!(found, &FoundIn { book: "Học Docker".into(), section: "Nội dung".into() });
        }
        other => panic!("cần Duplicate, nhận {other:?}"),
    }
    assert!(matches!(f.commit(&item, false), Err(Error::DuplicateFile)));
    assert_eq!(f.count("documents"), 1, "chưa chọn Vẫn thêm thì chưa thêm");

    f.commit(&item, true).unwrap();
    assert_eq!(f.titles(), ["Cheatsheet", "Ban sao"]);
    assert_eq!(f.count("blobs"), 1, "trên đĩa chỉ một File gốc");
    assert_eq!(f.original_files().len(), 1);
    assert_eq!(f.count("revisions"), 2, "hai Tài liệu riêng, mỗi cái một bản");
    assert_no_empty_document(&f);
}

#[test]
fn bo_qua_file_trung_thi_khong_them_gi() {
    let mut f = Fixture::new();
    f.add("a.md", b"x");
    let item = f.begin_one("b.md", b"x");
    f.lib.import_cancel(&[item.item_id.unwrap()]);
    assert_eq!(f.titles(), ["a"]);
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn khac_mot_byte_thi_khong_trung() {
    let mut f = Fixture::new();
    f.add("a.md", b"# Lenh");
    assert!(matches!(f.begin_one("b.md", b"# Lenh ").state, ItemState::Ready));
}

#[test]
fn file_chi_con_trong_thung_rac_thi_bao_dang_o_trong_thung_rac() {
    let mut f = Fixture::new();
    let other = f.lib.create_section(f.book_id, "Cũ").unwrap().sections[1].id;
    let item = {
        let path = f.file("a.md", b"x");
        f.lib.import_begin(ImportTarget { section_id: other }, &[path]).unwrap().pop().unwrap()
    };
    f.commit(&item, false).unwrap();
    f.lib.delete_section(other).unwrap();

    let again = f.begin_one("a.md", b"x");
    assert!(matches!(again.state, ItemState::Duplicate { found_in: None }), "{:?}", again.state);
    f.commit(&again, true).unwrap();
    assert_eq!(f.titles(), ["a"]);
}

// US-13: tắt giữa chừng, hết ổ đĩa

#[test]
fn tat_app_khi_file_con_trong_tmp_thi_lan_mo_sau_don_va_khong_co_tai_lieu() {
    let mut f = Fixture::new();
    f.add("xong.md", b"xong");
    let paths = [f.file("do 1.pdf", PDF), f.file("do 2.md", b"do")];
    f.begin(&paths);
    assert_eq!(f.tmp_files(), 2);

    f.restart();
    assert_eq!(f.tmp_files(), 0);
    assert_eq!(f.titles(), ["xong"], "file xong thì còn, file dở coi như chưa thêm");
    assert_no_empty_document(&f);
}

#[test]
fn tat_app_sau_khi_chuyen_sang_originals_ma_chua_commit_thi_lan_mo_sau_xoa_file_thua() {
    let mut f = Fixture::new();
    f.add("xong.md", b"xong");
    let cover = f.file("bia.png", PNG);
    f.lib.set_cover(f.book_id, Some(&cover)).unwrap();
    let item = f.begin_one("do.pdf", PDF);
    // Tắt ngang đúng lúc File gốc đã nằm trong originals/ mà database chưa COMMIT.
    let p = &f.lib.imports.pending[item.item_id.as_deref().unwrap()];
    files::promote_to_original(&f.library_dir(), &p.tmp.clone(), &p.hash.clone()).unwrap();
    assert_eq!(f.original_files().len(), 3);

    f.restart();
    let mut kept = vec![files::sha256_hex(b"xong"), files::sha256_hex(PNG)];
    kept.sort();
    assert_eq!(f.original_files(), kept, "chỉ xóa File gốc không có dòng nào trỏ tới, ảnh bìa vẫn còn");
    assert_eq!(f.titles(), ["xong"]);
    assert_no_empty_document(&f);
}

#[test]
fn ghi_database_loi_giua_chung_thi_khong_co_tai_lieu_trong_va_khong_du_file() {
    let mut f = Fixture::new();
    f.sql("CREATE TRIGGER hong BEFORE INSERT ON doc_texts BEGIN SELECT RAISE(ABORT, 'o dia loi'); END;");
    let item = f.begin_one("a.md", b"noi dung");
    assert!(matches!(f.commit(&item, false), Err(Error::Database(_))));

    assert_eq!(f.count("documents"), 0);
    assert_eq!(f.count("revisions"), 0);
    assert_eq!(f.count("blobs"), 0);
    assert!(f.original_files().is_empty());
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn muc_vao_thung_rac_trong_luc_them_thi_bao_va_khong_de_lai_file() {
    let mut f = Fixture::new();
    let other = f.lib.create_section(f.book_id, "Nâng cao").unwrap().sections[1].id;
    let path = f.file("a.md", b"a");
    let item = f.lib.import_begin(ImportTarget { section_id: other }, &[path]).unwrap().pop().unwrap();
    f.lib.delete_section(other).unwrap();

    assert!(matches!(f.commit(&item, false), Err(Error::ItemInTrash)));
    assert_eq!(f.count("documents"), 0);
    assert!(f.original_files().is_empty());
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn o_dia_con_duoi_2_gb_sau_khi_them_thi_tu_choi() {
    let mut f = Fixture::new();
    let path = f.library_dir();
    let file = f.file("a.pdf", PDF);
    let size = PDF.len() as u64;

    f.lib = Library::reopen_with_disk_for_test(&path, Arc::new(test_disk::Free(2 * GIB + size)));
    assert!(matches!(f.begin(std::slice::from_ref(&file)).pop().unwrap().state, ItemState::Ready));

    f.lib = Library::reopen_with_disk_for_test(&path, Arc::new(test_disk::Free(2 * GIB + size - 1)));
    match f.begin(&[file]).pop().unwrap().state {
        ItemState::Rejected(Error::DiskLow { free_bytes, min_gb: 2 }) => assert_eq!(free_bytes, 2 * GIB + size - 1),
        other => panic!("cần DiskLow, nhận {other:?}"),
    }
}

// Khác

#[test]
fn file_goc_doc_duoc_qua_revision_id_kem_kieu_mime() {
    let mut f = Fixture::new();
    for (name, bytes) in [("a.pdf", PDF), ("b.md", b"b".as_slice()), ("c.txt", b"c"), ("d.gif", GIF), ("e.svg", SVG)] {
        f.add(name, bytes);
    }
    let got: Vec<&str> = (1..=5).map(|id| f.lib.original_file(id).unwrap().unwrap().1).collect();
    assert_eq!(
        got,
        ["application/pdf", "text/markdown; charset=utf-8", "text/plain; charset=utf-8", "image/gif", "image/svg+xml"]
    );
    let (path, _) = f.lib.original_file(1).unwrap().unwrap();
    assert_eq!(std::fs::read(path).unwrap(), PDF);
    assert!(f.lib.original_file(99).unwrap().is_none());
}

#[test]
fn file_dang_them_doc_duoc_qua_item_id_de_tao_ban_doc() {
    let mut f = Fixture::new();
    let item = f.begin_one("a.pdf", PDF);
    let id = item.item_id.unwrap();
    let (path, mime) = f.lib.import_file(&id).unwrap();
    assert_eq!((std::fs::read(path).unwrap().as_slice(), mime), (PDF, "application/pdf"));
    f.lib.import_cancel(std::slice::from_ref(&id));
    assert!(f.lib.import_file(&id).is_none());
}

#[test]
fn bo_anh_bia_ma_anh_do_dang_la_tai_lieu_thi_giu_file_goc() {
    let mut f = Fixture::new();
    let cover = f.file("bia.png", PNG);
    f.lib.set_cover(f.book_id, Some(&cover)).unwrap();
    f.add("So do.png", PNG);

    f.lib.set_cover(f.book_id, None).unwrap();
    assert_eq!(f.count("blobs"), 1);
    assert_eq!(f.original_files(), [files::sha256_hex(PNG)]);
    assert_no_empty_document(&f);
}

#[test]
fn ten_tai_lieu_lay_tu_ten_file() {
    assert_eq!(title_from_file_name("Docker  Handbook .pdf"), "Docker Handbook");
    assert_eq!(title_from_file_name("v1.2 Ghi chu.md"), "v1.2 Ghi chu");
    assert_eq!(title_from_file_name(".md"), ".md");
    assert_eq!(title_from_file_name(&format!("{}.txt", "a".repeat(250))).chars().count(), MAX_TITLE);
}
