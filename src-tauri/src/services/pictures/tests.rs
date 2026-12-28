//! Test Ảnh dán trên Thư viện mẫu trong %TEMP%.

use super::*;
use crate::services::BookInput;
use crate::services::import::ImportTarget;
use crate::services::strokes::{Anchor, DraftStroke, Pen, StrokePlace};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n mot";
const FRAME: [i64; 4] = [100, 200, 900, 800];

struct Fixture {
    dir: tempfile::TempDir,
    lib: Library,
    /// Một Tài liệu .md.
    id: i64,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let library = dir.path().join("BokStorage");
        std::fs::create_dir_all(&library).unwrap();
        let mut lib = Library::create_for_test(&library);
        let book = lib.create_book("r1", &BookInput { title: "Học Docker".into(), ..Default::default() }).unwrap();
        let path = dir.path().join("a.md");
        std::fs::write(&path, "Một đoạn chữ.\n").unwrap();
        let item = lib.import_begin(ImportTarget::SectionId(book.sections[0].id), &[path]).unwrap().pop().unwrap();
        let id = lib.import_commit(item.item_id.as_deref().unwrap(), true, None, None).unwrap().document.id;
        Fixture { dir, lib, id }
    }

    fn put(&mut self, points: &[i64], hash: &str) -> Result<i64, Error> {
        let revision = crate::services::reader::live_document(self.lib.db.conn(), self.id).unwrap().revision_id;
        let place = StrokePlace { page_no: None, anchor: Some(anchor()) };
        self.lib.add_stroke(self.id, revision, place, Pen::Black, points, Some(hash))
    }

    /// Tắt app rồi mở lại.
    fn reopen(self) -> Self {
        let library = self.lib.path().to_owned();
        drop(self.lib);
        Fixture { dir: self.dir, lib: Library::reopen_for_test(&library), id: self.id }
    }

    fn on_disk(&self, hash: &str) -> bool {
        files::original_path(self.lib.path(), hash).exists()
    }

    fn shown(&self) -> Vec<Option<String>> {
        self.lib.strokes(self.id).unwrap().into_iter().map(|s| s.picture).collect()
    }
}

fn anchor() -> Anchor {
    Anchor { char_offset: 0, quote: "Mộtđoạnchữ.".into(), image_width: None }
}

#[test]
fn dan_anh_roi_mo_lai_van_con() {
    let mut f = Fixture::new();
    let hash = f.lib.add_picture(PNG).unwrap();
    f.put(&FRAME, &hash).unwrap();
    // Dán hai lần một ảnh thì dùng chung một file.
    assert_eq!(f.lib.add_picture(PNG).unwrap(), hash);
    f.put(&[0, 0, 5, 5], &hash).unwrap();
    let f = f.reopen();
    assert_eq!(f.shown(), [Some(hash.clone()), Some(hash.clone())]);
    let (path, mime) = f.lib.picture_file(&hash).unwrap().unwrap();
    assert_eq!((std::fs::read(path).unwrap(), mime), (PNG.to_vec(), "image/png"));
}

#[test]
fn bo_anh_thi_hoan_tac_duoc_va_lan_mo_sau_moi_don_file() {
    let mut f = Fixture::new();
    let hash = f.lib.add_picture(PNG).unwrap();
    let stroke = f.put(&FRAME, &hash).unwrap();
    f.lib.delete_stroke(stroke).unwrap();
    assert!(f.on_disk(&hash));
    let stroke = f.put(&FRAME, &hash).unwrap();
    f.lib.delete_stroke(stroke).unwrap();
    let f = f.reopen();
    assert!(!f.on_disk(&hash));
    assert_eq!(f.lib.picture_file(&hash).unwrap(), None);
}

#[test]
fn anh_trong_ban_nhap_khong_bi_don() {
    let mut f = Fixture::new();
    let hash = f.lib.add_picture(PNG).unwrap();
    let s = f.lib.begin_edit(f.id).unwrap();
    let draft = |picture: &str| DraftStroke { anchor: anchor(), color: Pen::Black, points: FRAME.to_vec(), picture: Some(picture.into()) };
    f.lib.save_draft_strokes(&s.session_id, Some(&[draft(&hash)])).unwrap();
    let mut f = f.reopen();
    assert!(f.on_disk(&hash));
    let s = f.lib.begin_edit(f.id).unwrap();
    assert_eq!(s.strokes[0].picture.as_deref(), Some(hash.as_str()));
    f.lib.finish_edit(&s.session_id, "a", None, None).unwrap();
    assert_eq!(f.reopen().shown(), [Some(hash)]);
}

#[test]
fn xoa_han_tai_lieu_thi_anh_dan_cung_duoc_don() {
    let mut f = Fixture::new();
    let hash = f.lib.add_picture(PNG).unwrap();
    f.put(&FRAME, &hash).unwrap();
    f.lib.db.conn().execute("DELETE FROM documents", []).unwrap();
    assert!(!f.reopen().on_disk(&hash));
}

#[test]
fn anh_bia_trung_noi_dung_voi_anh_dan_khong_mat_theo() {
    let mut f = Fixture::new();
    let hash = f.lib.add_picture(PNG).unwrap();
    let cover = f.dir.path().join("bia.png");
    std::fs::write(&cover, PNG).unwrap();
    let book: i64 = f.lib.db.conn().query_row("SELECT id FROM books", [], |r| r.get(0)).unwrap();
    f.lib.set_cover(book, Some(&cover)).unwrap();
    let mut f = f.reopen();
    assert!(f.on_disk(&hash) && f.lib.picture_file(&hash).unwrap().is_none());
    // Chiều ngược lại: bỏ bìa khi ảnh còn đang dán.
    f.lib.add_picture(PNG).unwrap();
    f.put(&FRAME, &hash).unwrap();
    f.lib.set_cover(book, None).unwrap();
    assert!(f.on_disk(&hash) && f.reopen().on_disk(&hash));
}

#[test]
fn tu_choi_file_khong_phai_anh_va_khung_sai() {
    let mut f = Fixture::new();
    assert!(matches!(f.lib.add_picture(b""), Err(Error::FileEmpty)));
    assert!(matches!(f.lib.add_picture(b"xin chao"), Err(Error::FileTypeMismatch { .. })));
    assert!(matches!(f.lib.add_picture(b"BM anh bmp"), Err(Error::FileTypeMismatch { .. })));
    let hash = f.lib.add_picture(PNG).unwrap();
    for points in [&[0, 0][..], &[0, 0, 0, 10], &[10, 0, 5, 10], &[0, 0, 5, 5, 9, 9]] {
        assert!(matches!(f.put(points, &hash), Err(Error::PositionInvalid)), "{points:?}");
    }
    assert!(matches!(f.put(&FRAME, &"0".repeat(64)), Err(Error::PositionInvalid)));
}
