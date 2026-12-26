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
        html: None,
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
    let converted = Converted { page_count: Some(2), texts: vec![ConvertedText { page_no: Some(1), body: "  ".into() }], html: None };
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
        Some(Converted { page_count: Some(0), texts: vec![], html: None }),
        Some(Converted { page_count: Some(2), texts: vec![ConvertedText { page_no: Some(3), body: "x".into() }], html: None }),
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
    for (name, ext) in [("setup.exe", "exe"), ("Bao cao.docm", "docm"), ("Bao cao.RTF", "rtf"), ("README", "")] {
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

// US-12: .zip có một .md hay .html kèm ảnh. US-17: .html.

fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
    use std::io::Write;
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, content) in files {
        if name.ends_with('/') {
            zip.add_directory(*name, zip::write::SimpleFileOptions::default()).unwrap();
            continue;
        }
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(content).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// (`kind`, `is_zip`, `had_script`, `missing_images`) của bản mới nhất.
fn last_revision(f: &Fixture) -> (i64, String, bool, bool, String) {
    let c = f.lib.db.conn();
    c.query_row("SELECT id, kind, is_zip, had_script, missing_images FROM revisions ORDER BY id DESC LIMIT 1", [], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
    })
    .unwrap()
}

#[test]
fn zip_co_mot_md_kem_anh_thanh_mot_tai_lieu_doc_duoc_anh() {
    let mut f = Fixture::new();
    let zip = zip_of(&[
        ("Cài đặt/", b""),
        ("Cài đặt/Bài.md", "# Đầu\n\n![Sơ đồ](images/so-do.png)\n\n![](images/thieu.png)\n".as_bytes()),
        ("Cài đặt/images/so-do.png", PNG),
        ("Cài đặt/images/gia.png", b"khong phai anh"),
        ("Cài đặt/a.js", b"alert(1)"),
        ("__MACOSX/Cài đặt/._Bài.md", b"rac"),
        ("Cài đặt/.nhap.md", b"rac"),
    ]);
    let done = f.add("Cai dat.zip", &zip);
    assert_eq!((done.document.title.as_str(), done.document.kind), ("Cai dat", Kind::Md));
    assert_eq!(done.missing_images, ["images/thieu.png"]);
    assert_eq!(f.titles(), ["Cai dat"]);

    let (id, kind, is_zip, had_script, missing) = last_revision(&f);
    assert_eq!((kind.as_str(), is_zip, had_script, missing.as_str()), ("md", true, false, "[\"images/thieu.png\"]"));
    assert_eq!(f.original_files().len(), 1, "cả .zip là một File gốc");
    let html = f.lib.view_html(id).unwrap().unwrap();
    assert!(html.contains("src=\"view:C%C3%A0i%20%C4%91%E1%BA%B7t/images/so-do.png\""), "{html}");
    let read = |path: &str| f.lib.attached_image(id, path).unwrap().unwrap().read().unwrap();
    assert_eq!(read("Cài đặt/images/so-do.png"), Some(("image/png", PNG.to_vec())));
    // Chỉ ảnh thật trong .zip mới đọc được qua địa chỉ này.
    for path in ["Cài đặt/images/gia.png", "Cài đặt/Bài.md", "Cài đặt/a.js", "../library.db", "không có.png"] {
        assert_eq!(read(path), None, "{path}");
    }
}

#[test]
fn zip_co_html_thi_nhan_ca_css_va_bao_co_script() {
    let mut f = Fixture::new();
    let page = b"<link rel=stylesheet href=a.css><script>x()</script><p>Trang</p><img src=a.svg>";
    let done = f.add("Trang.zip", &zip_of(&[("index.htm", page), ("a.css", b"p{color:red}"), ("a.svg", SVG)]));
    assert_eq!(done.document.kind, Kind::Html);
    assert!(done.missing_images.is_empty());
    let (id, _, is_zip, had_script, _) = last_revision(&f);
    assert!(is_zip && had_script);
    assert!(f.lib.view_html(id).unwrap().unwrap().contains("p{color:red}"));
    assert_eq!(f.lib.attached_image(id, "a.svg").unwrap().unwrap().read().unwrap().unwrap().0, "image/svg+xml");
    assert!(f.lib.open_document(done.document.id).unwrap().had_script);
}

#[test]
fn zip_phai_co_dung_mot_md_hoac_html() {
    let mut f = Fixture::new();
    let cases: [&[(&str, &[u8])]; 4] =
        [&[], &[("a.png", PNG)], &[("a.md", b"a"), ("b.md", b"b")], &[("a.md", b"a"), ("sau/b.html", b"<p>b</p>")]];
    for files in cases {
        assert!(matches!(f.rejected("a.zip", &zip_of(files)), Error::ZipContentInvalid), "{files:?}");
    }
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn zip_qua_500_file_hoac_giai_nen_qua_lon_thi_tu_choi() {
    let mut f = Fixture::new();
    let names: Vec<String> = (0..500).map(|i| format!("{i}.png")).collect();
    let mut files: Vec<(&str, &[u8])> = names.iter().map(|n| (n.as_str(), PNG)).collect();
    files[0] = ("a.md", b"a");
    f.add("vua du.zip", &zip_of(&files));
    files.push(("them.txt", b"x"));
    assert!(matches!(f.rejected("a.zip", &zip_of(&files)), Error::ZipTooLarge { max_files: 500, max_mb: 300 }));

    // Hạ giới hạn xuống 1 MB để khỏi phải tạo 300 MB. File nén còn vài KB.
    f.sql("INSERT INTO settings (key, value) VALUES ('max_file_mb', '1')");
    let big = vec![b' '; 1024 * 1024];
    let zip = zip_of(&[("a.md", b"a"), ("b.css", &big)]);
    assert!(zip.len() < 100_000);
    assert!(matches!(f.rejected("b.zip", &zip), Error::ZipTooLarge { max_mb: 1, .. }));

    // Ghi cỡ giả trong .zip (khai 1 byte) cũng không lọt.
    let mut fake = zip;
    let size = u32::to_le_bytes(big.len() as u32);
    let mut i = 0;
    while let Some(at) = fake[i..].windows(4).position(|w| w == size) {
        fake[i + at..i + at + 4].copy_from_slice(&1u32.to_le_bytes());
        i += at + 4;
    }
    assert!(matches!(f.rejected("c.zip", &fake), Error::ZipTooLarge { .. } | Error::FileCorrupt));
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn zip_hong_hoac_khong_phai_zip_thi_tu_choi() {
    let mut f = Fixture::new();
    assert!(matches!(f.rejected("a.zip", EXE), Error::FileTypeMismatch { expected: "ZIP" }));
    let good = zip_of(&[("a.md", b"noi dung dai mot chut de nen"), ("a.png", PNG)]);
    assert!(matches!(f.rejected("cut.zip", &good[..good.len() / 2]), Error::FileCorrupt));
    let mut wrong = good.clone();
    let at = wrong.windows(PNG.len()).position(|w| w == PNG).unwrap_or(40);
    wrong[at + 5] ^= 0xFF;
    assert!(matches!(f.rejected("sai.zip", &wrong), Error::FileCorrupt));
    assert!(matches!(f.rejected("trong.zip", &zip_of(&[("a.md", b"")])), Error::FileEmpty));
    assert!(matches!(f.rejected("gia.zip", &zip_of(&[("a.html", EXE)])), Error::FileTypeMismatch { expected: "HTML" }));
}

#[test]
fn md_va_html_le_thieu_anh_van_duoc_them_kem_danh_sach_anh_thieu() {
    let mut f = Fixture::new();
    let md = f.add("a.md", b"![](images/a.png) ![](images/b.png) ![](images/a.png) ![](https://a.vn/c.png)");
    assert_eq!(md.missing_images, ["images/a.png", "images/b.png"]);
    let html = f.add("a.html", b"<p>a</p><img src='c.png'>");
    assert_eq!(html.missing_images, ["c.png"]);
    assert_eq!(f.add("b.md", b"khong anh").missing_images, Vec::<String>::new());
}

#[test]
fn html_duoc_kiem_theo_noi_dung_va_doc_dung_bang_ma() {
    let mut f = Fixture::new();
    for bytes in [EXE, b"chi co chu, 1 < 2".as_slice()] {
        assert!(matches!(f.rejected("a.html", bytes), Error::FileTypeMismatch { expected: "HTML" }));
    }
    // "é" viết bằng ISO-8859-1, bảng mã ghi trong <meta>.
    f.add("tay.htm", b"<meta charset=\"iso-8859-1\"><title>x</title><p>caf\xe9 \xfe</p>");
    let (id, kind, ..) = last_revision(&f);
    assert_eq!(kind, "html");
    assert!(f.lib.view_html(id).unwrap().unwrap().contains("café þ"));
    let text: String = f.lib.db.conn().query_row("SELECT body FROM doc_texts WHERE revision_id = ?1", [id], |r| r.get(0)).unwrap();
    assert_eq!(text, "café þ");
}

// US-16, US-42, US-44: Word, bảng tính, EPUB

fn sample(name: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("mau").join(name)).unwrap()
}

/// `id` bản mới nhất, và thư mục Bản đọc của nó.
fn last_view(f: &Fixture) -> (i64, PathBuf) {
    let id = last_revision(f).0;
    (id, files::view_dir(&f.library_dir(), id))
}

fn word(html: &str) -> Converted {
    Converted { html: Some(html.into()), ..Default::default() }
}

/// Mã CRC-32 và cỡ của ảnh trong `mau.docx`, như giao diện tính ra.
fn sample_image() -> (Vec<u8>, String) {
    let mut docx = zip::ZipArchive::new(std::io::Cursor::new(sample("mau.docx"))).unwrap();
    let mut file = docx.by_name("word/media/image1.png").unwrap();
    let id = format!("crc:{:08x}-{}", file.crc32(), file.size());
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut file, &mut bytes).unwrap();
    (bytes, id)
}

#[test]
fn docx_luu_ban_doc_da_loc_va_anh_lay_thang_tu_file_goc() {
    let mut f = Fixture::new();
    let (image, id) = sample_image();
    let item = f.begin_one("Báo cáo.docx", &sample("mau.docx"));
    assert!(matches!((item.kind, &item.state), (Some(Kind::Word), ItemState::Ready)), "{:?}", item.state);
    let item_id = item.item_id.clone().unwrap();
    // Thiếu HTML thì chưa ghi gì, gửi lại được.
    assert!(matches!(f.lib.import_commit(&item_id, false, None, None), Err(Error::ConvertedInvalid(_))));
    let html = format!(
        "<h1 id=\"a\">Kết quả</h1><p style=\"color:red\">Doanh thu <strong>tăng</strong></p><script>x()</script>\
         <p><img alt=\"Hình\" src=\"{id}\"><img src=\"crc:00000000-1\"></p><a href=\"#a\">lên</a>"
    );
    let done = f.lib.import_commit(&item_id, false, Some(&word(&html)), None).unwrap();
    assert_eq!((done.document.title.as_str(), done.missing_images.len()), ("Báo cáo", 0));

    let (revision_id, dir) = last_view(&f);
    assert!(dir.join("index.html").is_file());
    f.restart();
    let view = f.lib.view_html(revision_id).unwrap().unwrap();
    for part in ["<h1 data-sourcepos=\"0-7\" id=\"a\">", "<strong>tăng</strong>", "view:word/media/image1.png", "href=\"#a\"", "blocked:"] {
        assert!(view.contains(part), "thiếu {part} trong {view}");
    }
    assert!(!view.contains("script") && !view.contains("style"), "{view}");
    let (mime, bytes) = f.lib.attached_image(revision_id, "word/media/image1.png").unwrap().unwrap().read().unwrap().unwrap();
    assert_eq!((mime, bytes), ("image/png", image));
    // File khác trong .docx không phải ảnh thì không đưa ra.
    assert!(f.lib.attached_image(revision_id, "word/document.xml").unwrap().unwrap().read().unwrap().is_none());
    let text: String = f.lib.db.conn().query_row("SELECT group_concat(body, '|') FROM doc_texts", [], |r| r.get(0)).unwrap();
    assert!(text.starts_with("Kết quả|Doanh thu tăng"), "{text}");
    assert_eq!(f.tmp_files(), 0);
}

#[test]
fn bang_tinh_doc_tung_khoang_dong_va_mat_ban_doc_thi_tao_lai() {
    let mut f = Fixture::new();
    for (name, bytes) in [("a.xlsx", sample("mau.xlsx")), ("b.xls", sample("mau.xls")), ("c.csv", "Tên;Giá\nBút;5".into())] {
        let done = f.add(name, &bytes);
        let csv = name == "c.csv";
        assert_eq!((done.document.kind, done.document.page_count), (Kind::Sheet, Some(if csv { 1 } else { 2 })), "{name}");
        let sheet = if csv { 1 } else { 2 };
        let (revision_id, dir) = last_view(&f);
        let first = |f: &Fixture| f.lib.sheet_rows(revision_id, sheet, 0, 1).unwrap()[0][0].1.clone();
        assert_eq!(first(&f), "Tên");
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(first(&f), "Tên", "tạo lại từ File gốc");
        assert!(dir.join("sheets.zip").is_file());
        let opened = f.lib.open_document(done.document.id).unwrap();
        assert_eq!(opened.sheets[sheet as usize - 1].widths[0], if csv { 3 } else { 7 }, "{name}");
    }
    assert_eq!(f.tmp_files(), 0);
    assert!(matches!(f.lib.sheet_rows(999, 1, 0, 1), Err(Error::RevisionNotFound(999))));
}

#[test]
fn office_co_password_co_macro_hay_sai_loai_thi_tu_choi() {
    let mut f = Fixture::new();
    for name in ["mat-khau.docx", "mat-khau.xlsx", "mat-khau.xls"] {
        assert!(matches!(f.rejected(name, &sample(name)), Error::FilePassword), "{name}");
    }
    assert!(matches!(f.rejected("a.docm", &sample("co-macro.docm")), Error::FileTypeUnsupported { ext } if ext == "docm"));
    let docx = sample("mau.docx");
    let xls = sample("mau.xls");
    for (name, bytes, expected) in [
        // Đổi đuôi .docm thành .docx: Word cũng không mở.
        ("macro.docx", sample("co-macro.docm"), "Word"),
        ("zip.docx", zip_of(&[("a.txt", b"a")]), "Word"),
        ("exe.docx", EXE.to_vec(), "Word"),
        ("cu.docx", xls.clone(), "Word"),
        ("word.xlsx", docx.clone(), "Excel"),
        ("word.xls", docx.clone(), "Excel"),
        ("cu.xlsx", xls, "Excel"),
        ("word.epub", docx, "EPUB"),
        ("exe.epub", EXE.to_vec(), "EPUB"),
        ("exe.csv", EXE.to_vec(), "file CSV"),
    ] {
        match f.rejected(name, &bytes) {
            Error::FileTypeMismatch { expected: e } => assert_eq!(e, expected, "{name}"),
            other => panic!("{name}: {other:?}"),
        }
    }
    // Đúng phần đầu mà bị cắt giữa chừng thì là hỏng.
    assert!(matches!(f.rejected("cut.docx", &sample("mau.docx")[..3000]), Error::FileCorrupt));
    assert_eq!((f.count("documents"), f.tmp_files()), (0, 0));
}

#[test]
fn epub_thanh_mot_tai_lieu_co_chu_de_tim() {
    let mut f = Fixture::new();
    let epub = zip_of(&[
        ("META-INF/container.xml", br#"<container><rootfile full-path="a.opf"/></container>"#),
        ("a.opf", br#"<package><item id="x" href="c.xhtml" media-type="application/xhtml+xml"/><itemref idref="x"/></package>"#),
        ("c.xhtml", "<html><body><p>Chương một</p><img src=\"a.png\"/><img src=\"b.png\"/><script>x()</script></body></html>".as_bytes()),
        ("a.png", PNG),
    ]);
    let done = f.add("Sách.epub", &epub);
    assert_eq!((done.document.kind, done.missing_images), (Kind::Epub, vec!["b.png".to_owned()]));
    let (revision_id, dir) = last_view(&f);
    assert!(!dir.exists(), "Bản đọc của EPUB tạo ngay lúc xin");
    assert!(f.lib.view_html(revision_id).unwrap().unwrap().contains("Chương một"));
    assert!(f.lib.attached_image(revision_id, "a.png").unwrap().unwrap().read().unwrap().is_some());
    assert!(last_revision(&f).3, "có script");
    assert_eq!(f.count("doc_texts"), 1);
}

#[test]
fn bo_hay_hong_giua_chung_thi_khong_de_lai_ban_doc() {
    let mut f = Fixture::new();
    // Bỏ qua sau khi đã đọc bảng tính.
    let item = f.begin_one("a.csv", b"a,b");
    assert_eq!(f.tmp_files(), 2);
    f.lib.import_cancel(&[item.item_id.unwrap()]);
    assert_eq!(f.tmp_files(), 0);
    // Ghi database lỗi.
    let item = f.begin_one("b.csv", b"a,b");
    f.sql("CREATE TRIGGER hong BEFORE INSERT ON doc_texts BEGIN SELECT RAISE(ABORT, 'x'); END;");
    assert!(f.commit(&item, false).is_err());
    assert_eq!((f.tmp_files(), files::view_ids(&f.library_dir()).len()), (0, 0));
    f.sql("DROP TRIGGER hong");
    // Tắt máy ngay sau khi chuyển Bản đọc mà chưa COMMIT: lần mở sau dọn, Bản đọc đang dùng thì giữ.
    f.add("c.csv", b"a,b");
    let (kept, _) = last_view(&f);
    std::fs::create_dir_all(files::view_dir(&f.library_dir(), 999)).unwrap();
    f.restart();
    assert_eq!(files::view_ids(&f.library_dir()), [kept]);
}

// US-10, US-45: âm thanh, video

const MP4: &[u8] = include_bytes!("../../../mau/mau.mp4");
const MP3: &[u8] = &[0xFF, 0xFB, 0x90, 0x64, 0, 0, 0, 0];

#[test]
fn mp3_mp4_nhan_duoc_va_doc_dung_kieu() {
    let mut f = Fixture::new();
    f.add("Bai nghe.mp3", MP3);
    f.add("Bai giang.MP4", MP4);
    let kind = |f: &Fixture, id: i64| -> String {
        f.lib.db.conn().query_row("SELECT kind FROM revisions WHERE id = ?1", [id], |r| r.get(0)).unwrap()
    };
    assert_eq!((kind(&f, 1).as_str(), kind(&f, 2).as_str()), ("audio", "video"));
    assert_eq!(f.lib.original_file(1).unwrap().unwrap().1, "audio/mpeg");
    assert_eq!(f.lib.original_file(2).unwrap().unwrap().1, "video/mp4");
}

#[test]
fn mp3_mp4_sai_loai_thi_bao_theo_duoi() {
    let mut f = Fixture::new();
    for (name, bytes, expected) in [("a.mp3", MP4, "MP3"), ("a.mp4", MP3, "MP4"), ("b.mp3", PDF, "MP3")] {
        assert!(matches!(f.rejected(name, bytes), Error::FileTypeMismatch { expected: e } if e == expected), "{name}");
    }
}

#[test]
fn am_thanh_video_co_gioi_han_co_rieng() {
    let mut f = Fixture::new();
    f.sql("INSERT INTO settings (key, value) VALUES ('max_file_mb', '1'), ('max_media_mb', '2')");
    let of = |mb: usize| [MP3, &vec![0; mb * 1024 * 1024]].concat();
    f.add("vua.mp3", &of(1));
    assert!(matches!(f.rejected("lon.mp3", &of(2)), Error::FileTooLarge { size_mb: 3, max_mb: 2 }));
}

#[test]
fn webview_khong_phat_duoc_thi_bo_file_va_bao() {
    let mut f = Fixture::new();
    let item = f.begin(&[f.file("la.mp4", MP4)]).pop().unwrap();
    let id = item.item_id.unwrap();
    let result = f.lib.import_commit(&id, false, None, Some(ConvertFailure::Unsupported));
    assert!(matches!(result, Err(Error::MediaUnsupported)));
    assert!(matches!(f.lib.import_commit(&id, false, None, None), Err(Error::ImportItemInvalid(_))));
}
