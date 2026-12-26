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
        let library = dir.path().join("BookStore");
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
        self.lib.add_stroke(id, revision, page_no, Pen::Red, points)
    }
}

#[test]
fn ve_roi_tay() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    let a = f.draw(id, 2, &[0, 0, 10_000, 14_142]).unwrap();
    let b = f.draw(id, 1, &[5, 6]).unwrap();
    let all = f.lib.strokes(id).unwrap();
    assert_eq!(all.iter().map(|s| (s.id, s.page_no, s.color)).collect::<Vec<_>>(), [(a, 2, Pen::Red), (b, 1, Pen::Red)]);
    assert_eq!(all[0].points, [0, 0, 10_000, 14_142]);
    f.lib.delete_stroke(a).unwrap();
    assert!(matches!(f.lib.delete_stroke(a), Err(Error::StrokeNotFound(_))));
    assert_eq!(f.lib.strokes(id).unwrap().len(), 1);
}

#[test]
fn tu_choi_net_sai() {
    let mut f = Fixture::new();
    let id = f.add(Some(3));
    let long = vec![1; MAX_POINTS * 2 + 2];
    for points in [&[][..], &[1], &[1, 2, 3], &[-1, 0], &[10_001, 0], &[0, 100_001], &long] {
        assert!(matches!(f.draw(id, 1, points), Err(Error::PositionInvalid)), "{points:?}");
    }
    for page in [0, 4] {
        assert!(matches!(f.draw(id, page, &[1, 1]), Err(Error::PositionInvalid)));
    }
    assert!(matches!(f.lib.add_stroke(id, 999, 1, Pen::Red, &[1, 1]), Err(Error::RevisionNotFound(999))));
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
    let pages = |f: &Fixture| f.lib.strokes(id).unwrap().iter().map(|s| s.page_no).collect::<Vec<_>>();
    f.commit(ImportTarget::DocumentId(id), Some(2));
    assert_eq!(pages(&f), [1]);
    f.commit(ImportTarget::DocumentId(id), None);
    assert!(pages(&f).is_empty());
    f.commit(ImportTarget::DocumentId(id), Some(5));
    assert_eq!(pages(&f), [1, 3]);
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
