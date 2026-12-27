//! Test Bookmark trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::{Committed, Converted, ConvertedText, ImportTarget, Kind};

const V1: &str = "# Mở đầu\n\nĐoạn một nói về Image, là bản khuôn chỉ đọc để tạo ra Container.\n\n\
    Đoạn hai nói về Compose, viết mọi dịch vụ trong một file rồi bật cùng lúc bằng một lệnh duy nhất.\n\n\
    ## Kết\n\nĐoạn ba nhắc lại vài lệnh hay dùng.\n";

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    section_id: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        let mut lib = Library::create_for_test(&library);
        let book = lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        Fixture { dir, lib, section_id: book.sections[0].id }
    }

    /// PDF mẫu: số trong tên file là số Trang.
    fn commit(&mut self, target: ImportTarget, name: &str, bytes: &[u8]) -> Committed {
        let path = self.dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        let converted = (item.kind == Some(Kind::Pdf)).then(|| {
            let pages = name.chars().filter(char::is_ascii_digit).collect::<String>().parse().unwrap();
            let texts = (1..=pages).map(|n| ConvertedText { page_no: Some(n), body: format!("Trang {n}") }).collect();
            Converted { page_count: Some(pages), texts, html: None }
        });
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, converted.as_ref(), None).unwrap()
    }

    fn add(&mut self, name: &str, bytes: &[u8]) -> i64 {
        self.commit(ImportTarget::SectionId(self.section_id), name, bytes).document.id
    }

    fn replace(&mut self, id: i64, name: &str, bytes: &[u8]) -> u32 {
        self.commit(ImportTarget::DocumentId(id), name, bytes).lost_bookmarks
    }

    fn revision(&self, id: i64) -> i64 {
        live_document(self.lib.db.conn(), id).unwrap().revision_id
    }

    fn mark(&mut self, id: i64, at: Position) -> Result<Added, Error> {
        self.lib.add_bookmark(id, self.revision(id), at)
    }

    fn mark_at(&mut self, id: i64, text: &str, what: &str) -> i64 {
        self.mark(id, at_char(at(text, what))).unwrap().id
    }

    fn list(&self, id: i64) -> Vec<Bookmark> {
        list(self.lib.db.conn(), id).unwrap()
    }

    /// Chữ trong `text` ở chỗ Bookmark `id`. `None` khi nó không còn đúng vị trí.
    fn shows<'a>(&self, document: i64, id: i64, text: &'a str) -> Option<&'a str> {
        let b = self.list(document).into_iter().find(|b| b.id == id).unwrap();
        let n = b.position.char_offset.unwrap() as usize;
        (!b.is_lost).then(|| &text[text.char_indices().nth(n).unwrap().0..])
    }

    /// Kiểu file của bản đang dùng, để thử loại cần Office mà không cần Office.
    fn pretend(&self, id: i64, kind: &str, file_name: &str, has_layout: bool) {
        let c = self.lib.db.conn();
        c.execute(
            "UPDATE revisions SET kind = ?2, file_name = ?3, has_layout = ?4 WHERE id = ?1",
            rusqlite::params![self.revision(id), kind, file_name, has_layout],
        )
        .unwrap();
    }
}

fn pdf(seed: &str) -> Vec<u8> {
    format!("%PDF-1.4\n% {seed}\n%%EOF\n").into_bytes()
}

fn at(text: &str, what: &str) -> i64 {
    text[..text.find(what).unwrap()].chars().count() as i64
}

fn at_char(n: i64) -> Position {
    Position { char_offset: Some(n), ..Default::default() }
}

fn at_page(page_no: i64, ratio: f64) -> Position {
    Position { page_no: Some(page_no), ratio: Some(ratio), ..Default::default() }
}

fn at_ms(n: i64) -> Position {
    Position { time_ms: Some(n), ..Default::default() }
}

#[test]
fn danh_dau_nhieu_cho_liet_ke_tu_dau_toi_cuoi_khong_danh_dau_trung() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let end = f.mark_at(id, V1, "Đoạn ba");
    let first = f.mark_at(id, V1, "Đoạn một");
    let again = f.mark(id, at_char(at(V1, "Đoạn ba"))).unwrap();
    assert_eq!(again.id, end, "chỗ này có Bookmark rồi");
    let ids: Vec<i64> = again.bookmarks.iter().map(|b| b.id).collect();
    assert_eq!(ids, [first, end]);
    assert_eq!(again.bookmarks[1].quote, "Đoạn ba nhắc lại vài lệnh hay dùng.");
    assert_eq!(f.lib.open_document(id).unwrap().bookmarks, again.bookmarks);
}

#[test]
fn doan_chu_giu_lai_bat_dau_o_dau_mot_tu() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    // Giữa chữ "Compose".
    let b = f.mark(id, at_char(at(V1, "pose, viết"))).unwrap();
    assert!(b.bookmarks[0].quote.starts_with("Compose, viết"), "{:?}", b.bookmarks[0].quote);
    assert!(b.bookmarks[0].quote.chars().count() <= QUOTE);
}

#[test]
fn ghi_chu_khong_bat_buoc_toi_da_200_ky_tu() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let b = f.mark_at(id, V1, "Đoạn hai");
    assert_eq!(f.list(id)[0].note, "");
    assert_eq!(f.lib.set_bookmark_note(b, "  Compose\n mẫu ").unwrap()[0].note, "Compose mẫu");
    let longest = "ữ".repeat(MAX_NOTE);
    assert_eq!(f.lib.set_bookmark_note(b, &longest).unwrap()[0].note, longest);
    assert!(matches!(f.lib.set_bookmark_note(b, &(longest.clone() + "a")), Err(Error::NoteTooLong { max: 200 })));
    assert_eq!(f.list(id)[0].note, longest);
    assert_eq!(f.lib.set_bookmark_note(b, "").unwrap()[0].note, "");
}

#[test]
fn xoa_roi_hoan_tac_thi_tro_lai_nguyen_ven() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.mark_at(id, V1, "Đoạn một");
    let b = f.mark_at(id, V1, "Đoạn ba");
    f.lib.set_bookmark_note(b, "Nhớ").unwrap();
    let before = f.list(id);

    assert_eq!(f.lib.delete_bookmark(b).unwrap().len(), 1);
    // Đánh dấu chỗ khác trước khi Hoàn tác: `id` cũ không bị dùng lại.
    let other = f.mark_at(id, V1, "Đoạn hai");
    assert_ne!(other, b);
    f.lib.delete_bookmark(other).unwrap();
    assert!(matches!(f.lib.restore_bookmark(b), Err(Error::BookmarkNotFound(_))), "chỉ Hoàn tác lần xóa gần nhất");
    f.lib.restore_bookmark(other).unwrap();
    f.lib.delete_bookmark(other).unwrap();
    f.lib.delete_bookmark(before[0].id).unwrap();
    assert_eq!(f.lib.restore_bookmark(before[0].id).unwrap(), before[..1]);
    assert!(matches!(f.lib.restore_bookmark(before[0].id), Err(Error::BookmarkNotFound(_))), "chỉ một lần");
    assert_eq!(f.lib.db.conn().query_row("SELECT count(*) FROM trash_items", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
}

#[test]
fn hoan_tac_sau_khi_doi_ban_file_thi_do_lai() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let b = f.mark_at(id, V1, "Đoạn ba");
    f.lib.delete_bookmark(b).unwrap();
    let v2 = format!("Một đoạn mới ở đầu.\n\n{V1}");
    assert_eq!(f.replace(id, "b.md", v2.as_bytes()), 0);
    f.lib.restore_bookmark(b).unwrap();
    assert!(f.shows(id, b, &v2).unwrap().starts_with("Đoạn ba"));
}

#[test]
fn am_thanh_theo_giay_anh_va_bang_tinh_khong_co_bookmark() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    f.pretend(id, "audio", "a.mp3", false);
    let b = f.mark(id, Position { char_offset: Some(3), ..at_ms(720_000) }).unwrap().bookmarks.remove(0);
    assert_eq!((b.position, b.quote.as_str()), (at_ms(720_000), ""));
    assert!(matches!(f.mark(id, at_char(3)), Err(Error::PositionInvalid)));
    for (kind, name) in [("image", "a.png"), ("sheet", "a.xlsx")] {
        f.pretend(id, kind, name, true);
        for at in [at_char(0), at_page(1, 0.0), at_ms(0)] {
            assert!(matches!(f.mark(id, at), Err(Error::NotBookmarkable)), "{kind}");
        }
    }
}

#[test]
fn pdf_theo_trang_word_theo_ca_hai_che_do() {
    let mut f = Fixture::new();
    let id = f.add("60.pdf", &pdf("a"));
    assert!(matches!(f.mark(id, at_page(61, 0.0)), Err(Error::PositionInvalid)));
    assert!(matches!(f.mark(id, at_char(0)), Err(Error::PositionInvalid)));
    f.mark(id, at_page(47, 0.5)).unwrap();
    f.mark(id, at_page(47, 0.25)).unwrap();
    let pages: Vec<Position> = f.mark(id, at_page(3, 0.9)).unwrap().bookmarks.iter().map(|b| b.position).collect();
    assert_eq!(pages, [at_page(3, 0.9), at_page(47, 0.25), at_page(47, 0.5)]);

    let word = f.add("a.md", V1.as_bytes());
    f.pretend(word, "word", "a.docx", true);
    f.mark(word, at_page(2, 0.0)).unwrap();
    assert_eq!(f.mark(word, at_char(12)).unwrap().bookmarks[1].position, at_page(2, 0.0));
    f.pretend(word, "word", "a.docx", false);
    assert!(matches!(f.mark(word, at_page(1, 0.0)), Err(Error::PositionInvalid)), "không có Đúng bố cục");
}

#[test]
fn ban_vua_bi_thay_hay_tai_lieu_trong_thung_rac_thi_khong_danh_dau() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let old = f.revision(id);
    let b = f.mark_at(id, V1, "Đoạn ba");
    f.replace(id, "b.md", b"# Khac");
    assert!(matches!(f.lib.add_bookmark(id, old, at_char(3)), Err(Error::RevisionNotFound(_))));
    f.lib
        .db
        .conn()
        .execute_batch(&format!(
            "INSERT INTO trash_items (id, kind, label, place, document_count, deleted_at, expires_at)
             VALUES (900, 'document', 'a', 'b', 1, '2026-12-26', '2027-01-25');
             UPDATE documents SET trash_id = 900 WHERE id = {id};"
        ))
        .unwrap();
    assert!(matches!(f.lib.set_bookmark_note(b, "x"), Err(Error::DocumentInTrash)));
    assert!(matches!(f.lib.delete_bookmark(b), Err(Error::DocumentInTrash)));
}

#[test]
fn thay_file_chu_thi_do_theo_doan_chu_xung_quanh() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let one = f.mark_at(id, V1, "Đoạn một");
    let two = f.mark_at(id, V1, "Đoạn hai");
    let three = f.mark_at(id, V1, "Đoạn ba");
    f.lib.set_bookmark_note(three, "Còn đây").unwrap();

    // Thêm chữ ở đầu, sửa một chữ ngay đầu đoạn hai, bỏ phần kết.
    let v2 = "Lời nói đầu rất dài.\n\nThêm một đoạn nữa.\n\n# Mở đầu\n\n\
        Đoạn một nói về Image, là bản khuôn chỉ đọc để tạo ra Container.\n\n\
        Phần hai nói về Compose, viết mọi dịch vụ trong một file rồi bật cùng lúc bằng một lệnh duy nhất.\n";
    assert_eq!(f.replace(id, "b.md", v2.as_bytes()), 1);
    assert!(f.shows(id, one, v2).unwrap().starts_with("Đoạn một"));
    let near = v2.len() - f.shows(id, two, v2).unwrap().len();
    assert!(near.abs_diff(v2.find("Phần hai").unwrap()) < 12, "lệch {near}");
    let all = f.list(id);
    assert_eq!((all[2].id, all[2].is_lost, all[2].note.as_str()), (three, true, "Còn đây"));

    // Đã mất từ trước thì không báo lần nữa. Dùng lại bản đầu thì đúng trở lại, đúng chỗ cũ.
    assert_eq!(f.replace(id, "c.md", format!("{v2}\nThêm.\n").as_bytes()), 0);
    let olds = f.lib.old_versions(id).unwrap();
    assert_eq!(f.lib.restore_trash(olds.last().unwrap().trash_id, None).unwrap().lost_bookmarks, 0);
    for (b, text) in [(one, "Đoạn một"), (two, "Đoạn hai"), (three, "Đoạn ba")] {
        assert!(f.shows(id, b, V1).unwrap().starts_with(text), "{text}");
    }
}

#[test]
fn nhieu_doan_giong_nhau_thi_lay_doan_gan_nhat() {
    let mut f = Fixture::new();
    let line = "Ghi chú tuần này\n\n";
    let v1 = line.repeat(9);
    let id = f.add("a.txt", v1.as_bytes());
    let size = line.chars().count() as i64;
    let b = f.mark(id, at_char(8 * size)).unwrap().id;
    assert_eq!(f.replace(id, "b.txt", (v1 + "Hết").as_bytes()), 0);
    let found = f.list(id).into_iter().find(|x| x.id == b).unwrap().position.char_offset.unwrap();
    assert_eq!(found, 8 * size);
}

#[test]
fn thay_pdf_thi_theo_so_trang_doi_loai_file_thi_mat_het() {
    let mut f = Fixture::new();
    let id = f.add("60.pdf", &pdf("a"));
    let near = f.mark(id, at_page(12, 0.5)).unwrap().id;
    let far = f.mark(id, at_page(47, 0.0)).unwrap().id;
    let lost = |f: &Fixture| f.list(id).iter().map(|b| (b.id, b.is_lost, b.position)).collect::<Vec<_>>();
    assert_eq!(f.replace(id, "40.pdf", &pdf("b")), 1);
    assert_eq!(lost(&f), [(near, false, at_page(12, 0.5)), (far, true, at_page(47, 0.0))]);
    assert_eq!(f.replace(id, "50.pdf", &pdf("c")), 0);
    assert_eq!(lost(&f)[1], (far, false, at_page(47, 0.0)));

    assert_eq!(f.replace(id, "a.md", V1.as_bytes()), 2);
    assert!(f.list(id).iter().all(|b| b.is_lost));
    // Đổi về PDF thì các Bookmark của PDF lại dùng được, Bookmark của .md thì không.
    let md = f.mark_at(id, V1, "Đoạn ba");
    assert_eq!(f.replace(id, "60.pdf", &pdf("d")), 1);
    assert_eq!(f.list(id).iter().map(|b| (b.id, b.is_lost)).collect::<Vec<_>>(), [(near, false), (far, false), (md, true)]);
    // Loại khác cũng đọc theo chữ, có đúng đoạn đó: vẫn là đổi loại file.
    f.replace(id, "b.txt", V1.as_bytes());
    assert!(f.list(id).iter().all(|b| b.is_lost));
}

#[test]
fn sua_trong_app_thi_do_lai_trong_cung_giao_dich() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let two = f.mark_at(id, V1, "Đoạn hai");
    let three = f.mark_at(id, V1, "Đoạn ba");
    let session = f.lib.begin_edit(id).unwrap().session_id;
    let v2 = V1.replace("# Mở đầu\n", "# Mở đầu\n\nMột câu chen vào.\n").replace("Đoạn ba nhắc lại vài lệnh hay dùng.\n", "Hết.\n");

    // Hỏng ở bước dò lại: không đổi gì.
    f.lib
        .db
        .conn()
        .execute_batch("CREATE TRIGGER hong BEFORE UPDATE ON bookmarks BEGIN SELECT RAISE(ABORT, 'thử'); END")
        .unwrap();
    let before = (f.revision(id), f.list(id));
    assert!(f.lib.finish_edit(&session, "a", Some(&v2), None).is_err());
    assert_eq!((f.revision(id), f.list(id)), before);
    f.lib.db.conn().execute_batch("DROP TRIGGER hong").unwrap();

    assert_eq!(f.lib.finish_edit(&session, "a", Some(&v2), None).unwrap().lost_bookmarks, 1);
    assert!(f.shows(id, two, &v2).unwrap().starts_with("Đoạn hai"));
    assert_eq!(f.shows(id, three, &v2), None);
}

#[test]
fn doc_thu_ban_cu_khong_co_bookmark() {
    let mut f = Fixture::new();
    let id = f.add("a.md", V1.as_bytes());
    let old = f.revision(id);
    f.mark_at(id, V1, "Đoạn một");
    f.replace(id, "b.md", format!("{V1}\nThêm.\n").as_bytes());
    assert!(f.lib.open_old_version(id, old).unwrap().bookmarks.is_empty());
    assert_eq!(f.lib.open_document(id).unwrap().bookmarks.len(), 1);
}

#[test]
fn thay_tai_lieu_dai_nhieu_bookmark_van_nhanh() {
    let mut f = Fixture::new();
    let v1: String = (0..5_000).map(|n| format!("Dòng số {n} có vài chữ cho đủ dài một chút.\n\n")).collect();
    let id = f.add("a.txt", v1.as_bytes());
    for n in 0..100 {
        f.mark_at(id, &v1, &format!("Dòng số {} có", n * 50 + 7));
    }
    let start = std::time::Instant::now();
    assert_eq!(f.replace(id, "b.txt", v1.replace("Dòng số 7 có", "Câu khác hẳn").as_bytes()), 0);
    assert!(start.elapsed() < std::time::Duration::from_secs(10), "{:?}", start.elapsed());
}
