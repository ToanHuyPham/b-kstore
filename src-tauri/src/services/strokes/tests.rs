//! Test Nét bút trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::{Converted, ImportTarget, Kind};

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

    /// `pages` là số Trang của PDF, `None` thì là file .md.
    fn commit(&mut self, target: ImportTarget, pages: Option<u32>) -> i64 {
        let (name, text) = match pages {
            Some(n) => ("a.pdf", format!("%PDF-1.4\n% {n}\n%%EOF\n")),
            None => ("a.md", "# Bài".to_string()),
        };
        let path = self.dir.path().join(name);
        std::fs::write(&path, text).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        let converted =
            (item.kind == Some(Kind::Pdf)).then(|| Converted { page_count: pages, texts: vec![], html: None });
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, converted.as_ref(), None).unwrap().document.id
    }

    fn add(&mut self, pages: Option<u32>) -> i64 {
        self.commit(ImportTarget::SectionId(self.section_id), pages)
    }

    fn draw(&mut self, id: i64, page_no: i64, points: &[i64]) -> Result<i64, Error> {
        let revision = live_document(self.lib.db.conn(), id).unwrap().revision_id;
        self.lib.add_stroke(id, revision, on_page(page_no), Pen::Red, points, None)
    }

    fn add_md(&mut self, target: ImportTarget, text: &str) -> i64 {
        let path = self.dir.path().join("a.md");
        std::fs::write(&path, text).unwrap();
        let item = self.lib.import_begin(target, &[path]).unwrap().pop().unwrap();
        self.lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id
    }

    /// Vẽ lên đoạn `quote` nằm ở ký tự `at`.
    fn mark(&mut self, id: i64, at: usize, quote: &str, image_width: Option<i64>) -> Result<i64, Error> {
        let revision = live_document(self.lib.db.conn(), id).unwrap().revision_id;
        let anchor = Some(Anchor { char_offset: at as i64, quote: quote.into(), image_width });
        self.lib.add_stroke(id, revision, StrokePlace { page_no: None, anchor }, Pen::Blue, &[-50, -20, 300, 40], None)
    }

    /// Chỗ bám của các nét, theo ký tự.
    fn places(&self, id: i64) -> Vec<i64> {
        self.lib.strokes(id).unwrap().into_iter().map(|s| s.place.anchor.unwrap().char_offset).collect()
    }
}

fn on_page(n: i64) -> StrokePlace {
    StrokePlace { page_no: Some(n), anchor: None }
}

/// Vị trí ký tự của `what`.
fn at(text: &str, what: &str) -> usize {
    text[..text.find(what).unwrap()].chars().count()
}

const V1: &str = "# Mở đầu

Image là **bản khuôn** chỉ đọc.

Container là bản đang chạy của image đó.
";

#[test]
fn ve_roi_tay() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    let a = f.draw(id, 2, &[0, 0, 10_000, 14_142]).unwrap();
    // Vẽ ra lề Trang cũng được.
    let b = f.draw(id, 1, &[-900, -40, 12_500, 6]).unwrap();
    let all = f.lib.strokes(id).unwrap();
    assert_eq!(all.iter().map(|s| (s.id, s.place.page_no.unwrap(), s.color)).collect::<Vec<_>>(), [(a, 2, Pen::Red), (b, 1, Pen::Red)]);
    assert_eq!(all[0].points, [0, 0, 10_000, 14_142]);
    assert_eq!(all[1].points, [-900, -40, 12_500, 6]);
    f.lib.delete_stroke(a).unwrap();
    assert!(matches!(f.lib.delete_stroke(a), Err(Error::StrokeNotFound(_))));
    assert_eq!(f.lib.strokes(id).unwrap().len(), 1);
}

#[test]
fn tu_choi_net_sai() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    let long = vec![1; MAX_POINTS * 2 + 2];
    for points in [&[][..], &[1], &[1, 2, 3], &[-100_001, 0], &[100_001, 0], &[0, 100_001], &long] {
        assert!(matches!(f.draw(id, 1, points), Err(Error::PositionInvalid)), "{points:?}");
    }
    for page in [0, 4] {
        assert!(matches!(f.draw(id, page, &[1, 1]), Err(Error::PositionInvalid)));
    }
    assert!(matches!(f.lib.add_stroke(id, 999, on_page(1), Pen::Red, &[1, 1], None), Err(Error::RevisionNotFound(999))));
    let md = f.add(None);
    assert!(matches!(f.draw(md, 1, &[1, 1]), Err(Error::PositionInvalid)));
    assert!(f.lib.strokes(md).unwrap().is_empty());
}

#[test]
fn thay_file_thi_net_o_lai_trang_cu() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    f.draw(id, 1, &[1, 1]).unwrap();
    f.draw(id, 3, &[1, 1]).unwrap();
    let pages = |f: &Fixture| f.lib.strokes(id).unwrap().iter().map(|s| s.place.page_no.unwrap()).collect::<Vec<_>>();
    f.commit(ImportTarget::DocumentId(id), Some(2));
    assert_eq!(pages(&f), [1]);
    f.commit(ImportTarget::DocumentId(id), None);
    assert!(pages(&f).is_empty());
    f.commit(ImportTarget::DocumentId(id), Some(5));
    assert_eq!(pages(&f), [1, 3]);
}

#[test]
fn ve_len_chu_va_len_anh() {
    let mut f = Fixture::new();
    let id = f.add_md(ImportTarget::SectionId(f.section_id), V1);
    f.mark(id, at(V1, "bản khuôn"), "bản khuôn chỉ đọc.", None).unwrap();
    f.mark(id, 0, "anh/so-do.png", Some(7000)).unwrap();
    let all = f.lib.strokes(id).unwrap();
    let anchor = all[0].place.anchor.clone().unwrap();
    assert_eq!((anchor.quote.as_str(), anchor.image_width, all[0].place.page_no), ("bản khuôn chỉ đọc.", None, None));
    assert_eq!(all[0].points, [-50, -20, 300, 40]);
    assert_eq!(all[1].place.anchor.as_ref().unwrap().image_width, Some(7000));
    let json = serde_json::to_value(&all[0]).unwrap();
    assert_eq!((json["page_no"].is_null(), json["anchor"]["char_offset"].as_i64()), (true, Some(anchor.char_offset)));
}

#[test]
fn tu_choi_cho_bam_sai() {
    let mut f = Fixture::new();
    let id = f.add_md(ImportTarget::SectionId(f.section_id), V1);
    let pdf = f.add(Some(3));
    let invalid = |r: Result<i64, Error>| assert!(matches!(r, Err(Error::PositionInvalid)), "{r:?}");
    invalid(f.mark(pdf, 0, "a", None));
    invalid(f.mark(id, 0, &"ữ".repeat(MAX_QUOTE + 1), None));
    invalid(f.mark(id, 0, "a.png", Some(0)));
    let revision = live_document(f.lib.db.conn(), id).unwrap().revision_id;
    let anchor = Some(Anchor { char_offset: 0, quote: String::new(), image_width: None });
    let both = StrokePlace { page_no: Some(1), anchor: anchor.clone() };
    invalid(f.lib.add_stroke(id, revision, both, Pen::Red, &[1, 1], None));
    invalid(f.lib.add_stroke(id, revision, StrokePlace::default(), Pen::Red, &[1, 1], None));
    let place = StrokePlace { page_no: None, anchor };
    invalid(f.lib.add_stroke(id, revision, place.clone(), Pen::Red, &[MAX_AWAY + 1, 0], None));
    f.lib.add_stroke(id, revision, place, Pen::Red, &[MAX_AWAY, -MAX_AWAY], None).unwrap();
}

#[test]
fn sua_file_thi_net_di_theo_chu() {
    let mut f = Fixture::new();
    let id = f.add_md(ImportTarget::SectionId(f.section_id), V1);
    let was = at(V1, "bản khuôn");
    f.mark(id, was, "bản khuôn chỉ đọc. Container là bản", None).unwrap();
    let near = |f: &Fixture, want: usize| {
        let at = f.places(id)[0];
        assert!(at.abs_diff(want as i64) < 5, "{at} {want}");
    };
    // Chèn chữ ở trên, và sửa phần sau của đoạn bám.
    let v2 = V1.replace("Image", "Thêm một câu dài ở phía trước.

Image").replace("Container", "Hộp");
    f.add_md(ImportTarget::DocumentId(id), &v2);
    near(&f, at(&v2, "bản khuôn"));
    // Mất hẳn chữ thì nét vẫn còn, dùng lại chữ cũ thì về đúng chỗ.
    f.add_md(ImportTarget::DocumentId(id), "# Khác hẳn
");
    assert_eq!(f.places(id).len(), 1);
    f.add_md(ImportTarget::DocumentId(id), V1);
    near(&f, was);
}

#[test]
fn tai_lieu_trong_thung_rac_thi_khong_ve_duoc() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    let a = f.draw(id, 1, &[1, 1]).unwrap();
    f.lib.delete_documents(&[id]).unwrap();
    assert!(matches!(f.lib.strokes(id), Err(Error::DocumentInTrash)));
    assert!(matches!(f.lib.delete_stroke(a), Err(Error::DocumentInTrash)));
}
