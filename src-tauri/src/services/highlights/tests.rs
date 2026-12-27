//! Test Đoạn tô trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::{Converted, ConvertedText, ImportTarget, Kind};

const V1: &str = "# Mở đầu\n\nĐoạn một nói về Image, là bản khuôn **chỉ đọc** để tạo ra Container.\n\n\
    Đoạn hai nói về Compose.\n\nĐoạn hai nói về Compose.\n";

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

    /// PDF mẫu: mỗi phần tử của `pages` là chữ một Trang.
    fn commit(&mut self, target: ImportTarget, name: &str, text: &str, pages: &[&str]) -> i64 {
        let path = self.dir.path().join(name);
        std::fs::write(&path, text).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        let converted = (item.kind == Some(Kind::Pdf)).then(|| {
            let text = |(i, body): (usize, &&str)| ConvertedText { page_no: Some(i as u32 + 1), body: (*body).into() };
            Converted { page_count: Some(pages.len() as u32), texts: pages.iter().enumerate().map(text).collect(), html: None }
        });
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, converted.as_ref(), None).unwrap().document.id
    }

    fn add_md(&mut self, text: &str) -> i64 {
        self.commit(ImportTarget::SectionId(self.section_id), "a.md", text, &[])
    }

    fn add_pdf(&mut self, pages: &[&str]) -> i64 {
        self.commit(ImportTarget::SectionId(self.section_id), "a.pdf", &pdf(pages), pages)
    }

    fn paint(&mut self, id: i64, at: Position, quote: &str) -> Result<AddedHighlight, Error> {
        let revision = live_document(self.lib.db.conn(), id).unwrap().revision_id;
        self.lib.add_highlight(id, revision, at, quote, Color::Yellow)
    }

    fn list(&self, id: i64) -> Vec<Highlight> {
        list(self.lib.db.conn(), id).unwrap()
    }
}

fn pdf(pages: &[&str]) -> String {
    format!("%PDF-1.4\n% {pages:?}\n%%EOF\n")
}

fn at_char(n: i64) -> Position {
    Position { char_offset: Some(n), ..Default::default() }
}

fn at_page(n: i64) -> Position {
    Position { page_no: Some(n), ratio: Some(0.25), ..Default::default() }
}

/// Vị trí ký tự của lần thứ `nth` gặp `what`.
fn at(text: &str, what: &str, nth: usize) -> i64 {
    text[..text.match_indices(what).nth(nth).unwrap().0].chars().count() as i64
}

#[test]
fn to_doi_mau_ghi_chu_bo_to_hoan_tac() {
    let mut f = Fixture::new();
    let id = f.add_md(V1);
    let place = at_char(at(V1, "là bản khuôn", 0));
    let a = f.paint(id, place, " là bản\n khuôn chỉ đọc ").unwrap();
    assert_eq!(a.highlights[0].quote, "là bản khuôn chỉ đọc");
    let revision = live_document(f.lib.db.conn(), id).unwrap().revision_id;
    let again = f.lib.add_highlight(id, revision, place, "là bản khuôn chỉ đọc", Color::Pink).unwrap();
    assert_eq!((again.id, again.highlights.len(), again.highlights[0].color), (a.id, 1, Color::Pink));

    let noted = f.lib.update_highlight(a.id, None, Some("  Dòng một\nDòng hai \n")).unwrap();
    assert_eq!((noted[0].note.as_str(), noted[0].color), ("Dòng một\nDòng hai", Color::Pink));
    let blue = f.lib.update_highlight(a.id, Some(Color::Blue), None).unwrap();
    assert_eq!((blue[0].note.as_str(), blue[0].color), ("Dòng một\nDòng hai", Color::Blue));

    assert!(f.lib.delete_highlight(a.id).unwrap().is_empty());
    let back = f.lib.restore_highlight(a.id).unwrap();
    assert_eq!((back[0].id, &back[0].note, back[0].color, back[0].is_lost), (a.id, &blue[0].note, Color::Blue, false));
    assert!(matches!(f.lib.restore_highlight(a.id), Err(Error::HighlightNotFound(_))));
    assert_eq!(f.lib.open_document(id).unwrap().highlights, back);
}

#[test]
fn tu_choi_doan_trong_doan_dai_ghi_chu_dai_va_loai_khong_to_duoc() {
    let mut f = Fixture::new();
    let id = f.add_md(V1);
    assert!(matches!(f.paint(id, at_char(0), " \n"), Err(Error::PositionInvalid)));
    assert!(matches!(f.paint(id, at_page(1), "a"), Err(Error::PositionInvalid)));
    assert!(matches!(f.paint(id, at_char(0), &"ữ".repeat(MAX_QUOTE + 1)), Err(Error::QuoteTooLong { .. })));
    let longest = f.paint(id, at_char(0), &"ữ".repeat(MAX_QUOTE)).unwrap().id;
    let note = "ữ".repeat(MAX_NOTE);
    assert!(f.lib.update_highlight(longest, None, Some(&note)).is_ok());
    assert!(matches!(f.lib.update_highlight(longest, None, Some(&(note + "a"))), Err(Error::NoteTooLong { max: MAX_NOTE })));
    assert!(matches!(f.lib.update_highlight(99, None, None), Err(Error::HighlightNotFound(99))));
    assert!(matches!(f.lib.add_highlight(id, 99, at_char(0), "a", Color::Green), Err(Error::RevisionNotFound(99))));
}

#[test]
fn chen_chu_phia_truoc_thi_doan_to_di_theo_dung_cho_giong_nhau_gan_nhat() {
    let mut f = Fixture::new();
    let id = f.add_md(V1);
    f.paint(id, at_char(at(V1, "Đoạn hai", 1)), "Đoạn hai nói về Compose.").unwrap();
    let v2 = V1.replace("# Mở đầu\n", "# Mở đầu\n\nThêm.\n");
    f.commit(ImportTarget::DocumentId(id), "a.md", &v2, &[]);
    let h = f.list(id).pop().unwrap();
    assert!(!h.is_lost);
    assert_eq!(h.position.char_offset, Some(at(&v2, "Đoạn hai", 1)));
}

#[test]
fn sua_mat_doan_do_thi_mat_cho_dung_lai_ban_cu_thi_dung_tro_lai() {
    let mut f = Fixture::new();
    let id = f.add_md(V1);
    let was = at(V1, "bản khuôn", 0);
    f.paint(id, at_char(was), "bản khuôn chỉ đọc").unwrap();
    f.commit(ImportTarget::DocumentId(id), "a.md", &V1.replace("khuôn", "mẫu"), &[]);
    assert!(f.list(id)[0].is_lost);
    f.commit(ImportTarget::DocumentId(id), "a.md", V1, &[]);
    let h = f.list(id).pop().unwrap();
    assert!(!h.is_lost);
    // Dấu Markdown trong đoạn làm chỗ tính ra lệch vài ký tự.
    assert!(h.position.char_offset.unwrap().abs_diff(was) < 5, "{h:?}");
}

#[test]
fn pdf_chen_them_trang_thi_theo_trang_con_doan_do() {
    let mut f = Fixture::new();
    let id = f.add_pdf(&["Mở đầu", "Máy ảo\nvà container", "Kết"]);
    f.paint(id, at_page(2), "Máy ảo và container").unwrap();
    assert!(matches!(f.paint(id, at_page(4), "a"), Err(Error::PositionInvalid)));
    let v2 = ["Bìa", "Mở đầu", "Máy ảo và\ncontainer", "Kết"];
    f.commit(ImportTarget::DocumentId(id), "b.pdf", &pdf(&v2), &v2);
    let h = f.list(id).pop().unwrap();
    assert_eq!((h.position.page_no, h.is_lost), (Some(3), false));
    let v3 = ["Bìa"];
    f.commit(ImportTarget::DocumentId(id), "c.pdf", &pdf(&v3), &v3);
    assert!(f.list(id)[0].is_lost);
    // Đổi sang loại khác thì mất chỗ.
    f.commit(ImportTarget::DocumentId(id), "d.md", "Máy ảo và container", &[]);
    assert!(f.list(id)[0].is_lost);
}

#[test]
fn ca_sach_theo_thu_tu_muc_luc_chi_tai_lieu_co_doan_to() {
    let mut f = Fixture::new();
    let a = f.add_md(V1);
    f.add_pdf(&["Trống"]);
    let c = f.add_pdf(&["Kubernetes"]);
    f.paint(c, at_page(1), "Kubernetes").unwrap();
    f.paint(a, at_char(at(V1, "Đoạn hai", 0)), "Đoạn hai").unwrap();
    f.paint(a, at_char(at(V1, "Đoạn một", 0)), "Đoạn một").unwrap();
    let all = f.lib.book_highlights(f.book_id).unwrap();
    let shown: Vec<_> = all.iter().map(|d| (d.document_id, d.highlights.iter().map(|h| h.quote.as_str()).collect::<Vec<_>>())).collect();
    assert_eq!(shown, [(a, vec!["Đoạn một", "Đoạn hai"]), (c, vec!["Kubernetes"])]);
    assert_eq!(all[0].section_title, "Nội dung");
    f.lib.delete_documents(&[a]).unwrap();
    assert_eq!(f.lib.book_highlights(f.book_id).unwrap().len(), 1);
    assert!(matches!(f.lib.book_highlights(99), Err(Error::BookNotFound(99))));
}

#[test]
fn to_qua_link_bang_va_khoi_code_cua_markdown() {
    let text = "Xem [trang chủ](https://a.vn/b_c) nhé.

| Cột | Số |
|---|---|
| *một* | 1 |

```sh
ls *.md

rm a_b_c
```
";
    let mut f = Fixture::new();
    let id = f.add_md(text);
    for (what, quote) in [("Xem", "Xem trang chủ nhé."), ("| Cột", "Cột Số một 1"), ("ls", "ls *.md rm a_b_c")] {
        f.paint(id, at_char(at(text, what, 0)), quote).unwrap();
    }
    f.commit(ImportTarget::DocumentId(id), "a.md", &format!("Đầu.

{text}"), &[]);
    let lost: Vec<_> = f.list(id).into_iter().filter(|h| h.is_lost).map(|h| h.quote).collect();
    assert!(lost.is_empty(), "{lost:?}");
}
