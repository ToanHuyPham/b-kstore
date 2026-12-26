//! Bản đọc của .md và .txt (US-16, US-23): đổi chữ sang HTML, bỏ script và mọi thứ tự tải từ mạng.
//!
//! Mỗi khối mang thuộc tính `data-sourcepos="a-b"`: khối này là chữ từ ký tự `a` tới trước ký tự `b` của file.
//! Giao diện dùng nó để ghi Chỗ đang đọc theo nội dung. Cùng cách đếm với `doc_texts.char_start`.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::sync::{Arc, Mutex};

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use url::Url;

use super::archive::{Archive, key};
use super::bundle::Bundle;
use super::import::Kind;
use super::{Error, diagram, epub, html, text};

/// Tên Bản đọc của Word trong `views/{revision_id}/`.
pub const FILE: &str = "index.html";

/// Bản đọc của một file, và những gì app cần báo về nó.
#[derive(Debug)]
pub struct View {
    pub html: String,
    /// Ảnh đáng lẽ nằm cạnh file mà không có, theo thứ tự trong bài (US-12).
    pub missing: Vec<String>,
    /// File có script, đã bị bỏ (US-17).
    pub had_script: bool,
    /// Chữ để tìm, từng đoạn kèm vị trí ký tự đầu.
    pub texts: Vec<(u64, String)>,
}

/// Tạo Bản đọc của file .md, .txt, .html, .epub, hay .zip chứa một file như vậy. `None` với loại không có Bản đọc dạng này.
/// File của Thư viện đã kiểm lúc thêm, nên lỗi ở đây nghĩa là file đã hỏng.
pub fn of_file(path: &std::path::Path, kind: Kind, is_zip: bool) -> Result<Option<View>, Error> {
    if kind == Kind::Epub {
        return epub::epub_view(path, None).map(Some);
    }
    if kind == Kind::Diagram {
        let bytes = std::fs::read(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?;
        let texts = diagram::texts(&text::decode(&bytes).ok_or(Error::FileCorrupt)?).ok_or(Error::FileCorrupt)?;
        let texts = if texts.is_empty() { Vec::new() } else { vec![(0, texts.join("\n"))] };
        return Ok(Some(View { html: String::new(), missing: Vec::new(), had_script: false, texts }));
    }
    if !matches!(kind, Kind::Md | Kind::Txt | Kind::Html) {
        return Ok(None);
    }
    let mut bundle = if is_zip { Some(Bundle::open(path, None)?) } else { None };
    let bytes = match &mut bundle {
        Some(b) => b.main()?,
        None => std::fs::read(path).map_err(|e| Error::Io { path: path.to_owned(), reason: e.to_string() })?,
    };
    let attached = Arc::new(bundle.as_ref().map(|b| Attached::new(b.dir(), Arc::new(b.names()))).unwrap_or_default());
    of_bytes(&bytes, kind, &attached, &mut |css| {
        let bytes = bundle.as_mut()?.read(css).ok()??;
        text::decode_html(&bytes).map(Cow::into_owned)
    })
    .map(Some)
}

fn of_bytes(bytes: &[u8], kind: Kind, attached: &Arc<Attached>, css: &mut dyn FnMut(&str) -> Option<String>) -> Result<View, Error> {
    if kind == Kind::Html {
        return Ok(html::html_view(&text::decode_html(bytes).ok_or(Error::FileCorrupt)?, attached, css));
    }
    let text = text::decode(bytes).ok_or(Error::FileCorrupt)?;
    let mut view = match kind {
        Kind::Md => markdown_view(&text, attached),
        _ => View { html: text_html(&text), missing: Vec::new(), had_script: false, texts: Vec::new() },
    };
    view.texts = paragraphs(&text);
    Ok(view)
}

/// Bản đọc chế độ Dễ đọc của .docx (US-16). `html` là kết quả mammoth.js đổi trong giao diện, coi như không tin được.
/// Ảnh trong đó viết `crc:{mã CRC-32}-{số byte}`, dò lại đúng ảnh trong .docx.
pub fn word_view(path: &std::path::Path, html: &str) -> Result<View, Error> {
    let archive = Archive::open(path, None)?;
    let attached = Arc::new(Attached { contents: archive.names_by_content(), ..Default::default() });
    let part = html::plain(html, &attached, None, 0);
    let html = format!("<html><head></head><body>{}</body></html>", part.html);
    // Script không có trong .docx, nên có thì cũng do bước đổi, không phải do file.
    Ok(View { html, missing: attached.take_missing(), had_script: false, texts: part.texts })
}

/// Chia chữ thành đoạn văn, cách nhau bởi dòng trống. Vị trí đếm theo ký tự, sau khi bỏ BOM.
fn paragraphs(text: &str) -> Vec<(u64, String)> {
    let mut parts = Vec::new();
    let mut at = 0u64;
    let mut start: Option<u64> = None;
    let mut body = String::new();
    for line in text.split_inclusive('\n') {
        let n = line.chars().count() as u64;
        if line.trim().is_empty() {
            if let Some(s) = start.take() {
                parts.push((s, std::mem::take(&mut body).trim_end().to_owned()));
            }
        } else {
            start.get_or_insert(at);
            body.push_str(line);
        }
        at += n;
    }
    if let Some(s) = start {
        parts.push((s, body.trim_end().to_owned()));
    }
    parts
}

/// Các file đi kèm trong .zip, .epub, .docx, và cách hiểu một địa chỉ viết trong Tài liệu.
///
/// Địa chỉ ảnh trong Bản đọc chỉ có năm dạng: `data:`; `view:{đường dẫn}` là ảnh trong gói, giao diện đổi thành
/// `bookdoc://view/{revision_id}/{đường dẫn}`; `missing:{tên}` là ảnh thiếu; `blocked:{địa chỉ}` là ảnh trên mạng;
/// `unshown:{tên}` là loại ảnh WebView2 không vẽ được, như EMF của Word. Không có app nào nhận ba dạng sau, nên lỡ giao diện không thay chúng bằng khung trống thì cũng không gì được tải.
#[derive(Default)]
pub struct Attached {
    /// Thư mục chứa file chính.
    dir: String,
    /// Đường dẫn thật theo `archive::key`. Rỗng khi Tài liệu là một file lẻ.
    names: Arc<HashMap<String, String>>,
    /// Ảnh của .docx theo mã CRC-32 và cỡ.
    contents: HashMap<(u32, u64), String>,
    missing: Mutex<Vec<String>>,
    /// Ảnh trong gói mà bài có dùng.
    used: Mutex<HashSet<String>>,
}

enum Target {
    Remote,
    Missing(String),
    File(String),
}

const HOST: &str = "tai-lieu.invalid";
/// Ký tự được giữ nguyên trong đường dẫn của `view:`.
const PATH: &AsciiSet = &NON_ALPHANUMERIC.remove(b'/').remove(b'.').remove(b'-').remove(b'_');

impl Attached {
    pub fn new(dir: &str, names: Arc<HashMap<String, String>>) -> Self {
        Attached { dir: dir.to_owned(), names, ..Default::default() }
    }

    pub fn dir(&self) -> &str {
        &self.dir
    }

    pub fn take_missing(&self) -> Vec<String> {
        std::mem::take(&mut self.missing.lock().expect("không ai panic khi giữ khóa này"))
    }

    fn resolve(&self, dir: &str, address: &str) -> Target {
        let missing = || Target::Missing(percent_decode_str(address).decode_utf8_lossy().into_owned());
        let mut base = Url::parse(&format!("http://{HOST}/")).expect("địa chỉ cố định");
        base.path_segments_mut().expect("http luôn có đường dẫn").extend(dir.split('/').filter(|p| !p.is_empty())).push("");
        let Ok(url) = base.join(address) else { return missing() };
        match (url.scheme(), url.host_str()) {
            ("http", Some(HOST)) => {}
            ("http" | "https" | "ftp", _) => return Target::Remote,
            _ => return missing(),
        }
        let path = percent_decode_str(url.path().trim_start_matches('/')).decode_utf8_lossy();
        self.names.get(&key(&path)).map_or_else(missing, |name| Target::File(name.clone()))
    }

    /// Đường dẫn trong .zip của `address`, tính từ thư mục `dir`.
    pub fn file(&self, dir: &str, address: &str) -> Option<String> {
        match self.resolve(dir, address.trim()) {
            Target::File(name) => Some(name),
            _ => None,
        }
    }

    /// Địa chỉ ảnh dùng trong Bản đọc. Ảnh thiếu được ghi lại để báo lúc thêm file.
    pub fn image(&self, address: &str) -> String {
        let address = address.trim();
        if is_inline_image(address) {
            return address.to_owned();
        }
        if address.is_empty() {
            return "blocked:".to_owned();
        }
        if let Some(id) = address.strip_prefix("crc:") {
            return self.word_image(id);
        }
        match self.resolve(&self.dir, address) {
            Target::Remote => format!("blocked:{address}"),
            Target::File(name) => {
                let address = format!("view:{}", utf8_percent_encode(&name, PATH));
                self.used.lock().expect("không ai panic khi giữ khóa này").insert(name);
                address
            }
            Target::Missing(name) => {
                let mut all = self.missing.lock().expect("không ai panic khi giữ khóa này");
                if !all.contains(&name) {
                    all.push(name.clone());
                }
                format!("missing:{name}")
            }
        }
    }

    /// Ảnh của .docx theo `{mã CRC-32}-{số byte}`.
    fn word_image(&self, id: &str) -> String {
        let id = id.split_once('-').and_then(|(crc, len)| Some((u32::from_str_radix(crc, 16).ok()?, len.parse().ok()?)));
        let Some(name) = id.and_then(|id| self.contents.get(&id)) else { return "blocked:".to_owned() };
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
        if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp") {
            format!("view:{}", utf8_percent_encode(name, PATH))
        } else {
            format!("unshown:{}", name.rsplit('/').next().unwrap_or_default())
        }
    }

    /// Đổi mọi `url(…)` trong CSS: ảnh trong .zip thành `view:…`, `data:` và `#id` giữ nguyên, còn lại thành trống.
    /// Đây không phải chỗ chặn chính: CSP của Khung đọc chặn mọi thứ ngoài ảnh của chính Tài liệu.
    pub fn css(&self, dir: &str, css: &str) -> String {
        let mut out = String::with_capacity(css.len());
        let mut rest = css;
        while let Some(i) = find_url(rest) {
            let (before, after) = rest.split_at(i);
            out.push_str(before);
            let inner = after.trim_start();
            let (address, tail) = match inner.chars().next() {
                Some(q @ ('"' | '\'')) => {
                    let (address, tail) = inner[1..].split_once(q).unwrap_or((&inner[1..], ""));
                    (address, tail.split_once(')').map_or("", |(_, t)| t))
                }
                _ => inner.split_once(')').unwrap_or((inner, "")),
            };
            rest = tail;
            let address = address.trim();
            let kept = match address {
                a if a.starts_with('#') || is_inline_image(a) => a.replace('"', "%22"),
                a if a.is_empty() || a.contains('\\') => "data:,".to_owned(),
                a => match self.resolve(dir, a) {
                    Target::File(name) => format!("view:{}", utf8_percent_encode(&name, PATH)),
                    _ => "data:,".to_owned(),
                },
            };
            let _ = write!(out, "\"{kept}\")");
        }
        out.push_str(rest);
        out
    }
}

/// Vị trí ngay sau `url(` đầu tiên trong `css`.
fn find_url(css: &str) -> Option<usize> {
    css.as_bytes().windows(4).position(|w| w.eq_ignore_ascii_case(b"url(")).map(|i| i + 4)
}

/// Đổi chữ của file .txt: mỗi dòng một khối, giữ nguyên xuống dòng và dấu cách.
pub fn text_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + text.len() / 2);
    out.push_str("<div class=\"plain\">");
    let mut at = 0;
    for line in lines(text) {
        let end = at + line.chars().count();
        let _ = write!(out, "<p data-sourcepos=\"{at}-{end}\">");
        let content = line.trim_end_matches(['\r', '\n']);
        if content.is_empty() {
            out.push_str("<br>");
        }
        for c in content.chars() {
            match c {
                '&' => out.push_str("&amp;"),
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                c => out.push(c),
            }
        }
        out.push_str("</p>");
        at = end;
    }
    out.push_str("</div>");
    out
}

/// Đường dẫn của các ảnh trong gói mà bài Markdown `text` có dùng.
pub fn used_images(text: &str, attached: Attached) -> HashSet<String> {
    let attached = Arc::new(attached);
    markdown_view(text, &attached);
    std::mem::take(&mut attached.used.lock().expect("không ai panic khi giữ khóa này"))
}

/// Chữ người đọc thấy của một đoạn Markdown: bỏ dấu định dạng và địa chỉ link.
pub fn markdown_text(text: &str) -> String {
    use comrak::nodes::NodeValue as V;
    let mut o = comrak::Options::default();
    o.extension.table = true;
    o.extension.tasklist = true;
    o.extension.strikethrough = true;
    let arena = comrak::Arena::new();
    let mut out = String::new();
    for node in comrak::parse_document(&arena, text, &o).descendants() {
        match &node.data.borrow().value {
            V::Text(t) => out.push_str(t),
            V::Code(c) => out.push_str(&c.literal),
            V::CodeBlock(c) => out.push_str(&c.literal),
            V::SoftBreak | V::LineBreak | V::Paragraph | V::Heading(_) | V::TableCell | V::Item(_) => out.push(' '),
            _ => {}
        }
    }
    out
}

/// Dòng chữ đầu tiên của bài Markdown, không tính front matter, HTML và ảnh. `None` khi bài không có chữ.
pub fn first_line(text: &str) -> Option<String> {
    use comrak::nodes::NodeValue as V;
    let mut o = comrak::Options::default();
    o.extension.table = true;
    o.extension.tasklist = true;
    o.extension.strikethrough = true;
    o.extension.footnotes = true;
    o.extension.front_matter_delimiter = Some("---".into());
    let arena = comrak::Arena::new();
    let root = comrak::parse_document(&arena, text, &o);
    root.descendants().find_map(|block| {
        let line = match &block.data.borrow().value {
            V::CodeBlock(code) => code.literal.lines().find(|l| !l.trim().is_empty())?.to_owned(),
            V::Paragraph | V::Heading(_) | V::TableCell => {
                let mut line = String::new();
                for node in block.descendants() {
                    match &node.data.borrow().value {
                        V::Text(t) => {
                            let in_image = node.ancestors().any(|a| matches!(a.data.borrow().value, V::Image(_)));
                            line.push_str(if in_image { "" } else { t });
                        }
                        V::Code(c) => line.push_str(&c.literal),
                        V::SoftBreak | V::LineBreak if !line.trim().is_empty() => break,
                        _ => {}
                    }
                }
                line
            }
            _ => return None,
        };
        (!line.trim().is_empty()).then_some(line)
    })
}

/// Đổi Markdown sang HTML đã lọc.
pub fn markdown_view(text: &str, attached: &Arc<Attached>) -> View {
    let mut o = comrak::Options::default();
    o.extension.table = true;
    o.extension.tasklist = true;
    o.extension.strikethrough = true;
    o.extension.autolink = true;
    o.extension.footnotes = true;
    // Mỗi tiêu đề có id, cho link nhảy trong bài và mục lục trong bài.
    o.extension.header_id_prefix = Some(String::new());
    o.parse.sourcepos_chars = true;
    o.render.sourcepos = true;
    // Giữ HTML viết trong Markdown; `clean` ngay sau đó bỏ phần nguy hiểm.
    o.render.r#unsafe = true;
    let raw = comrak::markdown_to_html(text, &o);
    let html = clean(&raw, LineStarts::new(text), attached);
    View { html, missing: attached.take_missing(), had_script: html::scan(&raw).had_script, texts: Vec::new() }
}

/// Bỏ script, `on…=`, iframe, form, CSS và mọi địa chỉ tự tải. Chỉ thẻ trong danh sách được giữ.
fn clean(html: &str, starts: LineStarts, attached: &Arc<Attached>) -> String {
    let attached = Arc::clone(attached);
    let mut b = ammonia::Builder::default();
    b.add_tags(["input", "section"])
        .add_generic_attributes(["id", "data-sourcepos"])
        .add_tag_attributes("a", ["name"])
        .add_tag_attributes("input", ["checked"])
        // Ô việc cần làm chỉ để xem. HTML lạ có ô nhập nào thì cũng thành ô đánh dấu bị tắt.
        .set_tag_attribute_value("input", "type", "checkbox")
        .set_tag_attribute_value("input", "disabled", "")
        // Giữ địa chỉ file: để bấm vào thì báo "Link này không mở được."; Rust chỉ mở http, https, mailto.
        .url_schemes(HashSet::from(["http", "https", "mailto", "tel", "ftp", "file", "data"]))
        .attribute_filter(move |tag, name, value| match (tag, name) {
            (_, "data-sourcepos") => starts.range(value).map(|(a, b)| Cow::Owned(format!("{a}-{b}"))),
            ("img", "src") => Some(attached.image(value).into()),
            _ => Some(value.into()),
        });
    b.clean(html).to_string()
}

/// Ảnh nằm sẵn trong file dưới dạng `data:`. Không phải tải gì.
fn is_inline_image(url: &str) -> bool {
    url.get(..11).is_some_and(|s| s.eq_ignore_ascii_case("data:image/"))
}

/// Từng dòng kèm dấu xuống dòng của nó: `\n`, `\r\n` hoặc `\r`, như Markdown tính dòng.
fn lines(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let end = match rest.find(['\n', '\r']) {
            None => rest.len(),
            Some(i) if rest[i..].starts_with("\r\n") => i + 2,
            Some(i) => i + 1,
        };
        let (line, tail) = rest.split_at(end);
        rest = tail;
        Some(line)
    })
}

/// Vị trí ký tự đầu của mỗi dòng, để đổi "dòng:cột" của comrak ra vị trí ký tự trong file.
struct LineStarts {
    starts: Vec<usize>,
    total: usize,
}

impl LineStarts {
    fn new(text: &str) -> Self {
        let mut starts = Vec::new();
        let mut total = 0;
        for line in lines(text) {
            starts.push(total);
            total += line.chars().count();
        }
        LineStarts { starts, total }
    }

    /// "3:1-5:10" (đếm từ 1, tính cả hai đầu) thành khoảng ký tự `[a, b)`. Sai dạng hay ngoài file thì `None`.
    fn range(&self, sourcepos: &str) -> Option<(usize, usize)> {
        let (from, to) = sourcepos.split_once('-')?;
        let start = self.after(from)?.checked_sub(1)?;
        let end = self.after(to)?.min(self.total);
        (start <= end).then_some((start, end))
    }

    /// Vị trí ngay sau ký tự ở "dòng:cột".
    fn after(&self, line_column: &str) -> Option<usize> {
        let (line, column) = line_column.split_once(':')?;
        let line: usize = line.parse().ok()?;
        let column: usize = column.parse().ok()?;
        self.starts.get(line.checked_sub(1)?)?.checked_add(column)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn markdown_html(text: &str) -> String {
        markdown_view(text, &Arc::default()).html
    }

    /// Chữ của khối đầu tiên có thẻ `tag`, cắt ra từ `text` theo `data-sourcepos`.
    fn source_of(text: &str, html: &str, tag: &str) -> String {
        let at = html.find(&format!("<{tag} ")).unwrap_or_else(|| panic!("không có <{tag}> trong {html}"));
        let rest = html[at..].split_once("data-sourcepos=\"").unwrap().1;
        let (a, b) = rest.split_once('"').unwrap().0.split_once('-').unwrap();
        let (a, b): (usize, usize) = (a.parse().unwrap(), b.parse().unwrap());
        text.chars().skip(a).take(b - a).collect()
    }

    #[test]
    fn md_hien_tieu_de_danh_sach_bang_code_va_o_viec_can_lam() {
        let html = markdown_html(
            "# Cài đặt\n\n- một\n- hai\n\n| Cột | Số |\n|---|---|\n| a | 1 |\n\n```sh\ndocker <run>\n```\n\n- [x] xong\n- [ ] chưa\n",
        );
        for part in ["<h1", "Cài đặt", "<ul", "<li", "<table", "<th", "<td", "<pre", "docker &lt;run&gt;", "type=\"checkbox\""] {
            assert!(html.contains(part), "thiếu {part} trong {html}");
        }
        assert_eq!(html.matches("checked=").count(), 1, "{html}");
        assert_eq!(html.matches("disabled=").count(), 2, "{html}");
    }

    #[test]
    fn moi_khoi_biet_no_la_chu_nao_trong_file_ke_ca_chu_co_dau() {
        for eol in ["\n", "\r\n"] {
            let text = ["# Đường mạng", "", "Đoạn thứ nhất.", "", "> Trích dẫn ở đây", ""].join(eol);
            let html = markdown_html(&text);
            assert_eq!(source_of(&text, &html, "h1"), "# Đường mạng");
            assert_eq!(source_of(&text, &html, "p"), "Đoạn thứ nhất.");
            assert_eq!(source_of(&text, &html, "blockquote"), "> Trích dẫn ở đây");
        }
    }

    #[test]
    fn link_nhay_trong_bai_co_cho_de_nhay_toi() {
        let html = markdown_html("[tới](#cài-đặt)\n\n## Cài đặt\n");
        assert!(html.contains("href=\"#"), "{html}");
        assert!(html.contains("id=\"cài-đặt\""), "{html}");
    }

    #[test]
    fn script_su_kien_khung_form_va_css_bi_bo() {
        let html = markdown_html(
            "<script>alert(1)</script>\n\n<p onclick=\"x()\" style=\"color:red\">Chữ</p>\n\n<iframe src=\"https://a.vn\"></iframe>\n\n\
             <form action=\"https://a.vn\"><input type=\"text\" name=\"mk\"><button>Gửi</button></form>\n\n\
             <style>p{background:url(https://a.vn/x.png)}</style>\n\n<svg onload=\"x()\"></svg>\n\n[bấm](javascript:x())\n\n\
             <meta http-equiv=\"refresh\" content=\"0;url=https://a.vn\"><link rel=\"stylesheet\" href=\"https://a.vn/a.css\">\n",
        );
        let low = html.to_lowercase();
        for bad in [
            "<script", "alert(1)", "onclick", "onload", "style", "<iframe", "<form", "<button", "javascript:", "<meta", "<link",
            "<svg", "type=\"text\"", "a.vn",
        ] {
            assert!(!low.contains(bad), "còn {bad} trong {html}");
        }
        assert!(html.contains("Chữ") && html.contains("bấm"));
    }

    #[test]
    fn anh_tren_mang_va_anh_ngoai_file_khong_duoc_nap_nhung_van_biet_dia_chi() {
        let html = markdown_html(
            "![Sơ đồ](https://a.vn/x.png)\n\n![](anh/b.png)\n\n<img src=\"http://a.vn/y.gif\" srcset=\"https://a.vn/z.png 2x\">\n\n\
             ![](data:image/png;base64,AAAA)\n",
        );
        for part in [
            "src=\"blocked:https://a.vn/x.png\"",
            "alt=\"Sơ đồ\"",
            "src=\"missing:anh/b.png\"",
            "src=\"blocked:http://a.vn/y.gif\"",
            "src=\"data:image/png;base64,AAAA\"",
        ] {
            assert!(html.contains(part), "thiếu {part} trong {html}");
        }
        assert!(!html.contains("srcset"), "{html}");
        assert!(!html.contains("src=\"http"), "{html}");
    }

    #[test]
    fn txt_giu_nguyen_xuong_dong_va_khong_thanh_the_html() {
        let text = "Dòng 1\r\n\r\n  <b>thụt</b> & đầu dòng\n";
        assert_eq!(
            text_html(text),
            format!(
                "<div class=\"plain\"><p data-sourcepos=\"0-8\">Dòng 1</p><p data-sourcepos=\"8-10\"><br></p>\
                 <p data-sourcepos=\"10-{}\">  &lt;b&gt;thụt&lt;/b&gt; &amp; đầu dòng</p></div>",
                text.chars().count()
            )
        );
    }
}
