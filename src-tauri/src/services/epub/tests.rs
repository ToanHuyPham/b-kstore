use std::io::Write as _;
use std::path::PathBuf;

use super::*;

const CONTAINER: &str = r#"<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#;

const OPF: &str = r#"<?xml version="1.0"?><opf:package xmlns:opf="http://www.idpf.org/2007/opf"><opf:manifest>
<opf:item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<opf:item id="bia" href="text/bia.xhtml" media-type="application/xhtml+xml"/>
<opf:item id="c1" href="text/chuong%201.xhtml" media-type="application/xhtml+xml"/>
<opf:item id="c2" href="text/chuong2.xhtml" media-type="application/xhtml+xml"/>
<opf:item id="mat" href="text/khong-co.xhtml" media-type="application/xhtml+xml"/>
<opf:item id="anh" href="images/a.png" media-type="image/png"/></opf:manifest>
<opf:spine><opf:itemref idref="bia"/><opf:itemref idref="c1"/><opf:itemref idref="mat"/><opf:itemref idref="c2"/></opf:spine></opf:package>"#;

const NAV: &str = r#"<html xmlns:epub="http://www.idpf.org/2007/ops"><head><title/></head><body>
<nav epub:type="landmarks"><ol><li><a href="text/bia.xhtml">Bìa</a></li></ol></nav>
<nav epub:type="toc"><h1>Mục lục</h1><ol>
<li><a href="text/chuong%201.xhtml">Chương 1: <b>Mở</b> &amp; đầu</a>
  <ol><li><a href="text/chuong%201.xhtml#phan-2">Phần 2</a></li></ol></li>
<li><a href="text/chuong2.xhtml">Chương 2</a></li></ol></nav></body></html>"#;

const COVER: &str = r#"<html><body><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 6 9"><image width="6" height="9" xlink:href="../images/a.png"/></svg></body></html>"#;

const ONE: &str = r##"<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml">
<head><title/><link rel="stylesheet" href="../a.css"/><style>p{color:red}</style><script src="a.js"/></head>
<body style="background:#000" class="x"><h1 id="dau">Mở đầu</h1><a id="neo"/>
<p style="color:red" onclick="x()">Đoạn <font color="red">một</font>.</p>
<p id="phan-2">Xem <a href="chuong2.xhtml#dau">chương 2</a>, <a href="#dau">đầu</a>, <a href="chuong2.xhtml">hai</a>, <a href="https://a.vn/x">mạng</a>.</p>
<img src="../images/a.png" alt="Hình"/><img src="../images/mat.png"/><img src="https://a.vn/x.png"/>
<script>alert(1)</script></body></html>"##;

const TWO: &str = "<html><body><h1 id='dau'>Chương hai</h1><p>Hết.</p></body></html>";

fn epub(files: &[(&str, &str)]) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.epub");
    let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
    for (name, content) in files {
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(content.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
    (dir, path)
}

fn book() -> Vec<(&'static str, &'static str)> {
    vec![
        ("mimetype", "application/epub+zip"),
        ("META-INF/container.xml", CONTAINER),
        ("OEBPS/content.opf", OPF),
        ("OEBPS/nav.xhtml", NAV),
        ("OEBPS/text/bia.xhtml", COVER),
        ("OEBPS/text/chuong 1.xhtml", ONE),
        ("OEBPS/text/chuong2.xhtml", TWO),
        ("OEBPS/images/a.png", "png"),
    ]
}

fn view(files: &[(&str, &str)]) -> Result<View, Error> {
    let (_dir, path) = epub(files);
    epub_view(&path, Some(Limits { max_files: 100, max_bytes: 1 << 20 }))
}

fn toc(v: &View) -> serde_json::Value {
    let raw = v.html.split_once("data-toc=\"").unwrap().1.split_once('"').unwrap().0;
    serde_json::from_str(&raw.replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")).unwrap()
}

#[test]
fn ca_cuon_la_mot_bai_cac_chuong_theo_thu_tu_doc() {
    let v = view(&book()).unwrap();
    let at = |s: &str| v.html.find(s).unwrap_or_else(|| panic!("thiếu {s} trong {}", v.html));
    assert!(at("<section id=\"c1\">") < at("<section id=\"c2\">") && at("Mở đầu") < at("<section id=\"c3\">"));
    assert!(at("<section id=\"c3\">") < at("Chương hai"));
    // Vị trí ký tự đếm liền qua các chương, khớp với chữ ghi lại để tìm.
    let starts: Vec<u64> = v.texts.iter().map(|(at, _)| *at).collect();
    assert!(starts.is_sorted() && starts.len() > 3, "{:?}", v.texts);
    let (last, _) = v.texts.iter().find(|(_, t)| t == "Hết.").unwrap();
    assert!(v.html.contains(&format!("<p data-sourcepos=\"{last}-{}\">Hết.", last + 4)), "{}", v.html);
}

#[test]
fn script_va_kieu_dang_rieng_bi_bo_the_tu_dong_khong_nuot_chu() {
    let v = view(&book()).unwrap();
    assert!(v.had_script);
    let low = v.html.to_lowercase();
    for bad in ["<script", "alert", "onclick", "style", "class=", "color", "<font", "<link"] {
        assert!(!low.contains(bad), "còn {bad} trong {}", v.html);
    }
    assert!(v.html.contains("Đoạn một."), "{}", v.html);
    let anchor = v.html.split_once("<a id=\"c2-neo\"").expect("còn chỗ neo").1;
    assert!(anchor.split_once('>').unwrap().1.starts_with("</a>"), "{}", v.html);
}

#[test]
fn link_giua_cac_chuong_thanh_link_nhay_trong_bai() {
    let v = view(&book()).unwrap();
    for part in ["id=\"c2-dau\"", "id=\"c3-dau\"", "href=\"#c3-dau\"", "href=\"#c2-dau\"", "href=\"#c3\"", "href=\"https://a.vn/x\""] {
        assert!(v.html.contains(part), "thiếu {part} trong {}", v.html);
    }
}

#[test]
fn anh_lay_trong_epub_anh_thieu_va_anh_mang_thi_khong_nap() {
    let v = view(&book()).unwrap();
    assert_eq!(v.html.matches("\"view:OEBPS/images/a.png\"").count(), 2, "ảnh bìa SVG và ảnh thường: {}", v.html);
    assert!(v.html.contains("src=\"missing:../images/mat.png\"") && v.html.contains("src=\"blocked:https://a.vn/x.png\""), "{}", v.html);
    assert_eq!(v.missing, ["../images/mat.png"]);
}

#[test]
fn danh_sach_chuong_tu_nav() {
    let v = view(&book()).unwrap();
    assert_eq!(
        toc(&v),
        serde_json::json!([
            { "text": "Chương 1: Mở & đầu", "level": 1, "href": "#c2" },
            { "text": "Phần 2", "level": 2, "href": "#c2-phan-2" },
            { "text": "Chương 2", "level": 1, "href": "#c3" },
        ])
    );
}

#[test]
fn epub_2_lay_danh_sach_chuong_tu_ncx_khong_co_thi_trong() {
    let ncx = r##"<ncx><head><meta name="x"/></head><docTitle><text>Sách</text></docTitle><navMap>
<navPoint id="a"><navLabel><text>Chương 1</text></navLabel><content src="text/chuong%201.xhtml"/>
<navPoint id="b"><navLabel><text>Phần 2</text></navLabel><content src="text/chuong%201.xhtml#phan-2"/></navPoint></navPoint>
<navPoint id="c"><navLabel><text>Chương 2</text></navLabel><content src="text/chuong2.xhtml"/></navPoint></navMap></ncx>"##;
    let opf = OPF.replace(
        r#"<opf:item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>"#,
        r#"<opf:item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>"#,
    );
    let mut files = book();
    files.retain(|(name, _)| !name.contains("nav") && !name.contains("opf"));
    files.push(("OEBPS/content.opf", &opf));
    assert_eq!(toc(&view(&files).unwrap()), serde_json::json!([]));
    files.push(("OEBPS/toc.ncx", ncx));
    let items = toc(&view(&files).unwrap());
    let rows: Vec<_> = items.as_array().unwrap().iter().map(|i| (i["level"].as_u64().unwrap(), i["href"].as_str().unwrap())).collect();
    assert_eq!(rows, [(1, "#c2"), (2, "#c2-phan-2"), (1, "#c3")]);
}

#[test]
fn khoa_ban_quyen_thi_tu_choi_con_font_bi_ma_hoa_thi_van_nhan() {
    let with = |algorithm: &str| {
        let xml = format!(
            r#"<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData>
<enc:EncryptionMethod Algorithm="{algorithm}"/><enc:CipherData><enc:CipherReference URI="OEBPS/x"/></enc:CipherData></enc:EncryptedData></encryption>"#
        );
        let mut files = book();
        files.push(("META-INF/encryption.xml", &xml));
        view(&files)
    };
    assert!(matches!(with("http://www.w3.org/2001/04/xmlenc#aes128-cbc"), Err(Error::FileDrm)));
    assert!(with("http://www.idpf.org/2008/embedding").is_ok());
    assert!(with("http://ns.adobe.com/pdf/enc#RC").is_ok());
    let mut apple = book();
    apple.push(("META-INF/sinf.xml", "<sinf/>"));
    assert!(matches!(view(&apple), Err(Error::FileDrm)));
}

#[test]
fn zip_khac_khong_phai_epub_va_epub_thieu_ruot() {
    assert!(matches!(view(&[("a.txt", "a")]), Err(Error::FileTypeMismatch { expected: "EPUB" })));
    assert!(matches!(view(&[("META-INF/container.xml", CONTAINER)]), Err(Error::FileCorrupt)));
    assert!(matches!(view(&[("META-INF/container.xml", CONTAINER), ("OEBPS/content.opf", OPF)]), Err(Error::FileCorrupt)));
}
