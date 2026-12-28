//! Test tìm kiếm trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::{Committed, Converted, ConvertedText, ImportTarget, Kind};
use crate::store::import as import_sql;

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

    fn commit(&mut self, target: ImportTarget, name: &str, bytes: &[u8], pages: &[&str]) -> Committed {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        let converted = (item.kind == Some(Kind::Pdf)).then(|| Converted {
            page_count: Some(pages.len() as u32),
            texts: (1..).zip(pages).map(|(n, b)| ConvertedText { page_no: Some(n), body: (*b).into() }).collect(),
            html: None,
        });
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, converted.as_ref(), None).unwrap()
    }

    fn add(&mut self, name: &str, text: &str) -> i64 {
        self.commit(ImportTarget::SectionId(self.section_id), name, text.as_bytes(), &[]).document.id
    }

    fn add_pdf(&mut self, name: &str, pages: &[&str]) -> i64 {
        let bytes = format!("%PDF-1.4 {name}");
        self.commit(ImportTarget::SectionId(self.section_id), name, bytes.as_bytes(), pages).document.id
    }

    fn find(&self, q: &str) -> Vec<Found> {
        self.lib.search(q, 50, 0).unwrap().results
    }

    fn titles(&self, q: &str) -> Vec<String> {
        self.find(q).into_iter().map(|f| f.title).collect()
    }
}

/// Đoạn trích thành một dòng, từ khóa nằm trong `<>`.
fn shown(f: &Found) -> String {
    f.snippet.iter().map(|(t, hit)| if *hit { format!("<{t}>") } else { t.clone() }).collect()
}

#[test]
fn go_khong_dau_van_ra_va_dung_dau_xep_truoc() {
    let mut f = Fixture::new();
    f.add("a.md", "Nói về cầu hình vòm bắc qua sông.\n");
    f.add("b.md", "Mở đầu.\n\nPhần này nói về Cấu hình Reverse Proxy cho máy chủ.\n");
    f.add("c.txt", "Đường dẫn tới file.\n");

    assert_eq!(f.titles("cấu hình"), ["b", "a"]);
    assert_eq!(f.titles("CẦU HÌNH"), ["a", "b"]);
    let mut both = f.titles("cau hinh");
    both.sort();
    assert_eq!(both, ["a", "b"]);
    assert_eq!(f.titles("duong dan"), ["c"]);

    let hit = &f.find("cau hinh reverse proxy")[0];
    assert_eq!(shown(hit), "Phần này nói về <Cấu hình Reverse Proxy> cho máy chủ.");
    assert_eq!((hit.what, hit.place.as_str(), hit.page_no), (FoundKind::Document, "Học Docker › Nội dung", None));
    // Mở ra đúng chỗ của từ khóa, tính theo ký tự trong file.
    assert_eq!(hit.char_offset, Some("Mở đầu.\n\nPhần này nói về ".chars().count() as i64));
}

#[test]
fn chu_go_dau_to_hop_van_khop_va_dung_dau() {
    let mut f = Fixture::new();
    f.add("a.txt", &"Phần cấu hình riêng".nfd().collect::<String>());
    f.add("b.txt", "cầu hinh");
    assert_eq!(f.titles("cấu hình"), ["a", "b"]);
    assert_eq!(shown(&f.find("cau hinh")[1]).nfc().collect::<String>(), "Phần <cấu hình> riêng");
}

#[test]
fn moi_tu_phai_nam_trong_cung_mot_doan_hay_mot_trang() {
    let mut f = Fixture::new();
    f.add("doan.md", "Đoạn một có Docker.\n\nĐoạn hai có Compose.\n");
    let pdf = f.add_pdf("sach.pdf", &["Docker ở đây", "Compose ở kia", "Compose viết cho Docker"]);
    let found = f.find("docker compose");
    assert_eq!(found.iter().map(|f| (f.document_id, f.page_no, f.char_offset)).collect::<Vec<_>>(), [(Some(pdf), Some(3), None)]);
    assert_eq!(shown(&found[0]), "<Compose> viết cho <Docker>");
}

#[test]
fn trong_ngoac_kep_thi_tim_dung_cum() {
    let mut f = Fixture::new();
    f.add("lien.txt", "bản khuôn chỉ đọc");
    f.add("roi.txt", "chỉ có bản này, đọc bằng khuôn");
    assert_eq!(f.titles("ban khuon")[0], "lien");
    assert_eq!(f.titles("ban khuon").len(), 2);
    assert_eq!(f.titles("\"ban khuon\""), ["lien"]);
    assert_eq!(f.titles("“ban khuon” doc"), ["lien"]);
    // Cụm chưa đóng ngoặc: từ cuối còn đang gõ. Đóng rồi thì phải đủ từ.
    assert_eq!(f.titles("\"ban khu"), ["lien"]);
    assert!(f.titles("\"ban khu\"").is_empty());
}

#[test]
fn tu_cuoi_dang_go_do_van_ra_va_dau_cau_khong_lam_hong() {
    let mut f = Fixture::new();
    f.add("a.txt", "Cấu hình IP 192.168.1.10 bằng C++");
    for q in ["cau hin", "192.168.1", "c++", "(cau)", "cau AND hinh*", "\"", "a\"b", "NEAR(cau", "--", "body_norm:cau"] {
        let found = f.lib.search(q, 50, 0);
        assert!(q == "\"" || found.is_ok(), "{q}: {found:?}");
    }
    assert_eq!(f.titles("cau hin"), ["a"]);
    assert!(f.titles("hin cau").is_empty());
    assert_eq!(shown(&f.find("192.168.1")[0]), "Cấu hình IP <192.168.1>.10 bằng C++");
}

#[test]
fn tim_ca_ten_sach_ten_muc_ten_tai_lieu_va_moi_tai_lieu_mot_dong() {
    let mut f = Fixture::new();
    let id = f.add("Ghi chú Docker.md", "Docker là gì.\n\nDocker chạy ở đâu.\n");
    f.lib.create_section(f.book_id, "Docker nâng cao").unwrap();
    let found = f.find("docker");
    assert_eq!(
        found.iter().map(|f| (f.what, f.title.as_str(), f.place.as_str())).collect::<Vec<_>>(),
        [
            (FoundKind::Book, "Học Docker", ""),
            (FoundKind::Section, "Docker nâng cao", "Học Docker"),
            (FoundKind::Document, "Ghi chú Docker", "Học Docker › Nội dung"),
        ]
    );
    // Khớp cả tên lẫn nội dung thì vẫn một dòng, có đoạn trích.
    assert_eq!((found[2].document_id, shown(&found[2]).as_str()), (Some(id), "<Docker> là gì."));
    // Khớp tên ở giữa một từ.
    assert_eq!(f.titles("ocke").len(), 3);
}

#[test]
fn anh_va_pdf_scan_chi_tim_duoc_theo_ten() {
    let mut f = Fixture::new();
    f.add_pdf("Hợp đồng scan.pdf", &[""]);
    let found = f.find("hop dong");
    assert_eq!((found.len(), found[0].page_no, found[0].snippet.len()), (1, None, 0));
}

#[test]
fn bang_tinh_ra_ten_sheet_va_dung_dong() {
    let mut f = Fixture::new();
    let mut rows = vec!["Tên,Ghi chú".to_owned()];
    rows.extend((1..=450).map(|n| if n == 417 { "Bàn phím,\"mua ở\nHà Nội\"".into() } else { format!("Món {n},bàn") }));
    f.add("kho.csv", &rows.join("\n"));
    let hit = &f.find("ban phim ha noi")[0];
    assert_eq!((hit.page_no, hit.row, hit.char_offset), (Some(1), Some(417), None));
    assert!(hit.sheet.is_some());
    assert_eq!(shown(hit), "<Bàn phím> mua ở <Hà Nội>");
}

#[test]
fn ban_cu_va_thu_trong_thung_rac_khong_hien() {
    let mut f = Fixture::new();
    let id = f.add("a.md", "Nội dung ban đầu nói về container.\n");
    f.commit(ImportTarget::DocumentId(id), "b.md", "Nội dung mới nói về kubernetes.\n".as_bytes(), &[]);
    assert!(f.titles("container").is_empty());
    assert_eq!(f.titles("kubernetes"), ["a"]);

    let second = f.lib.create_section(f.book_id, "Tạm").unwrap().sections.last().unwrap().id;
    f.commit(ImportTarget::SectionId(second), "tam.md", "Chữ helm ở đây.\n".as_bytes(), &[]);
    assert_eq!(f.titles("helm"), ["tam"]);
    f.lib.delete_section(second).unwrap();
    assert!(f.titles("helm").is_empty());
    assert!(f.titles("tạm").is_empty());
}

#[test]
fn chi_muc_di_theo_doc_texts() {
    let mut f = Fixture::new();
    f.add("a.md", "Một đoạn.\n\nHai đoạn.\n");
    let count = |f: &Fixture, sql: &str| f.lib.db.conn().query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap();
    let rows = "SELECT count(*) FROM search_fts WHERE search_fts MATCH 'doan'";
    assert_eq!(count(&f, rows), 2);
    // Xóa hẳn Tài liệu thì chữ trong chỉ mục cũng mất, qua ON DELETE CASCADE.
    f.lib.db.conn().execute("DELETE FROM documents", []).unwrap();
    assert_eq!((count(&f, rows), count(&f, "SELECT count(*) FROM doc_texts")), (0, 0));
}

#[test]
fn nang_cap_thu_vien_cu_thi_chu_da_co_cung_tim_duoc() {
    let mut f = Fixture::new();
    f.add("a.md", "Cấu hình máy chủ.
");
    let library = f.dir.path().join("BokStorage");
    drop(f.lib);
    // Đưa về bản chưa có chỉ mục tìm kiếm, là bản 7.
    let old = rusqlite::Connection::open(library.join("library.db")).unwrap();
    old.execute_batch("DROP TRIGGER doc_texts_added; DROP TRIGGER doc_texts_removed; DROP TABLE search_fts; DROP TABLE backups; DROP TABLE highlights; DROP TABLE strokes; DROP TABLE pictures; DROP TABLE ocr_pages; ALTER TABLE revisions DROP COLUMN is_diagram; ALTER TABLE edit_sessions DROP COLUMN strokes; PRAGMA user_version = 7;").unwrap();
    drop(old);
    let db = crate::store::Db::open(&library).unwrap();
    assert_eq!(sql::matches(db.conn(), "\"may chu\"").unwrap().len(), 1);
}

#[test]
fn moi_luot_50_ket_qua_va_xin_tiep_duoc() {
    let mut f = Fixture::new();
    for n in 0..120 {
        f.add(&format!("bai {n}.txt"), &format!("ghi chép số {n}"));
    }
    let (mut seen, mut cursor, mut pages) = (Vec::new(), 0, Vec::new());
    loop {
        let page = f.lib.search("ghi chep", 50, cursor).unwrap();
        pages.push(page.results.len());
        seen.extend(page.results.into_iter().filter_map(|r| r.document_id));
        let Some(next) = page.next_cursor else { break };
        cursor = next;
    }
    seen.sort();
    seen.dedup();
    assert_eq!((pages, seen.len()), (vec![50, 50, 20], 120));
    assert_eq!(f.lib.search("ghi chep", 50, 999).unwrap(), SearchPage { results: vec![], next_cursor: None });
}

#[test]
fn go_it_hon_2_ky_tu_thi_tu_choi() {
    let f = Fixture::new();
    for q in ["", "a", "  a  "] {
        assert!(matches!(f.lib.search(q, 50, 0), Err(Error::SearchTooShort { min: 2 })), "{q:?}");
    }
    assert!(f.find("không có đâu").is_empty());
}

#[test]
fn doan_trich_cat_o_dau_tu_va_gop_khoang_trang() {
    let long = format!("{} cấu\n   hình {}", "đầu ".repeat(60).trim(), "cuối ".repeat(60).trim());
    let text: String = Query::new("cau hinh").snippet(&long).into_iter().map(|(t, hit)| if hit { format!("<{t}>") } else { t }).collect();
    assert!(text.starts_with("…đầu đầu") && text.ends_with("cuối…"), "{text}");
    assert!(text.contains("đầu <cấu hình> cuối"), "{text}");
    assert!(text.chars().count() < SNIPPET + 10);
}

/// Đo trên 1.000 Tài liệu, 120.000 đoạn, khoảng 90 MB chữ.
#[test]
#[ignore = "đo tốc độ, chạy với --release"]
fn do_toc_do() {
    let mut f = Fixture::new();
    let words = ["cấu", "hình", "máy", "chủ", "đọc", "viết", "ghi", "chép", "docker", "và", "của", "những", "một", "không", "được", "container"];
    let mut seed = 7u64;
    let mut word = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let n = (seed >> 33) as usize;
        if n.is_multiple_of(3) { words[n / 3 % words.len()].to_owned() } else { format!("từ{}", n % 20_000) }
    };
    let ids: Vec<i64> = (0..1000).map(|n| f.add(&format!("bai {n}.txt"), &format!("bài {n}"))).collect();
    let started = std::time::Instant::now();
    for id in ids {
        let texts: Vec<_> = (0..120)
            .map(|i| import_sql::TextPart { page_no: None, char_start: i * 1000, body: (0..110).map(|_| word() + " ").collect() })
            .collect();
        let tx = f.lib.db.transaction().unwrap();
        let rev: i64 = tx.query_row("SELECT id FROM revisions WHERE document_id = ?1", [id], |r| r.get(0)).unwrap();
        tx.execute("DELETE FROM doc_texts WHERE revision_id = ?1", [rev]).unwrap();
        import_sql::insert_texts(&tx, rev, &texts).unwrap();
        tx.commit().unwrap();
    }
    println!("ghi: {:?}", started.elapsed());
    for table in ["doc_texts", "search_fts_data"] {
        let size: i64 = f.lib.db.conn().query_row(&format!("SELECT sum(length(CAST({} AS BLOB))) FROM {table}", if table == "doc_texts" { "body" } else { "block" }), [], |r| r.get(0)).unwrap();
        println!("{table}: {} MB", size >> 20);
    }
    for q in ["cau hinh", "cấu hình", "va", "vá", "tu123 docker", "\"may chu\"", "c", "khong co tu nay"] {
        let q = if q == "c" { "co" } else { q };
        let t = std::time::Instant::now();
        let n = f.lib.search(q, 50, 0).unwrap();
        println!("{q}: {:?}, {} dòng", t.elapsed(), n.results.len());
    }
}
