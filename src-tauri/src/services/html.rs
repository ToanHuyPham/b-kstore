//! Bản đọc của .html (US-17): giữ chữ, ảnh, bảng, màu và bố cục; bỏ script, form, khung nhúng và mọi thứ tự tải.
//!
//! Ba bước: `scan` đọc các thẻ của file để biết có script không và lấy thuộc tính của `<html>`, `<body>`;
//! ammonia chỉ giữ thẻ và thuộc tính trong danh sách; `Writer` đi qua kết quả của ammonia để đếm chữ, gắn
//! `data-sourcepos` cho từng khối, và thay `<link>` bằng CSS nằm trong .zip.
//!
//! Word và EPUB đi cùng đường này qua `plain`, nhưng bỏ hết màu, font và CSS, để hiện theo cỡ chữ và màu của app.
//!
//! Vị trí ký tự của .html đếm theo chữ đọc được, không tính thẻ. Cùng cách đếm với `doc_texts.char_start`.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt::Write;
use std::sync::Arc;

use html5ever::tendril::StrTendril;
use html5ever::tokenizer::states::RawKind;
use html5ever::tokenizer::{BufferQueue, TagKind, Token, TokenSink, TokenSinkResult, Tokenizer};

use super::archive::key;
use super::view::{Attached, View};

/// Thẻ bố cục và chữ được giữ thêm, ngoài danh sách sẵn có của ammonia.
const TAGS: &[&str] = &["main", "section", "font", "tt", "big", "input", "link", "style", "address", "label", "dialog"];

/// Hình SVG nằm trong trang: sơ đồ, biểu đồ đã vẽ sẵn. Không có thẻ chuyển động.
const SVG_TAGS: &[&str] = &[
    "svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan",
    "textPath", "marker", "pattern", "mask", "clipPath", "linearGradient", "radialGradient", "stop", "image", "foreignObject",
];

const MATH_TAGS: &[&str] = &[
    "math", "semantics", "mrow", "mi", "mo", "mn", "ms", "mtext", "mspace", "msup", "msub", "msubsup", "mfrac", "msqrt", "mroot",
    "munder", "mover", "munderover", "mtable", "mtr", "mtd", "mstyle", "mpadded", "mphantom", "menclose",
];

/// Thẻ bị bỏ cả phần bên trong.
const DROPPED: &[&str] = &[
    "title", "noscript", "template", "select", "textarea", "iframe", "object", "audio", "video", "canvas", "annotation",
    "annotation-xml", "desc", "metadata",
];

const ATTRIBUTES: &[&str] = &[
    "id", "class", "style", "title", "lang", "dir", "role", "align", "valign", "width", "height", "bgcolor", "color", "face", "size",
    "border", "cellpadding", "cellspacing", "colspan", "rowspan", "nowrap", "span", "scope", "hidden", "open", "start", "reversed",
    "value", "type", "alt", "name", "checked", "datetime",
    // SVG
    "viewBox", "preserveAspectRatio", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "dx", "dy",
    "points", "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray",
    "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "opacity", "offset", "stop-color", "stop-opacity",
    "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "alignment-baseline",
    "letter-spacing", "clip-path", "clip-rule", "mask", "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight",
    "markerUnits", "refX", "refY", "orient", "gradientUnits", "gradientTransform", "patternUnits", "patternContentUnits",
    "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits", "visibility", "display", "vector-effect",
    "shape-rendering", "text-rendering", "startOffset",
    // MathML
    "mathvariant", "displaystyle", "scriptlevel", "stretchy", "fence", "separator", "lspace", "rspace", "linethickness",
    "columnalign", "rowalign", "columnspacing", "rowspacing", "notation", "accent", "accentunder",
];

/// Khối mang `data-sourcepos`, để giao diện biết đang đọc tới ký tự nào. Khớp với `BLOCKS` của `textPositions.ts`.
const BLOCKS: &[&str] =
    &["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "blockquote", "tr", "ul", "ol", "table", "div", "dt", "dd"];

/// Thẻ ngắt đoạn chữ, ngoài `BLOCKS`: "một<br>hai" là hai đoạn, không phải "mộthai".
const BREAKS: &[&str] = &[
    "br", "hr", "td", "th", "section", "article", "aside", "header", "footer", "main", "nav", "figure", "figcaption", "caption",
    "details", "summary", "address", "dl", "center", "text",
];

/// Đổi một file .html sang Bản đọc. `css` đọc một file CSS trong .zip theo đường dẫn.
pub fn html_view(source: &str, attached: &Arc<Attached>, css: &mut dyn FnMut(&str) -> Option<String>) -> View {
    let scan = scan(source);
    let clean = sanitize(source, attached, Style::Own);
    let mut w = Writer::new(attached, css, 0);
    w.run(&clean);
    let (body, texts) = w.finish();
    let html = format!(
        "<html{}><head></head><body{}>{body}</body></html>",
        root_attributes(&scan.html, attached),
        root_attributes(&scan.body, attached)
    );
    View { html, missing: attached.take_missing(), had_script: scan.had_script, texts }
}

/// Chương của .epub đang đổi, để `id` và link của các chương không lẫn nhau.
pub struct Chapter {
    pub number: usize,
    /// Số thứ tự chương theo `key` của đường dẫn.
    pub numbers: Arc<HashMap<String, usize>>,
}

/// Kết quả của `plain`.
pub struct Plain {
    /// Phần bên trong `<body>`.
    pub html: String,
    pub had_script: bool,
    pub texts: Vec<(u64, String)>,
    /// Vị trí ký tự ngay sau phần này.
    pub end: u64,
}

/// Đổi HTML của Word hay một chương .epub: giữ cấu trúc, chữ và ảnh, bỏ mọi kiểu dáng. `start` là vị trí ký tự đầu.
pub fn plain(source: &str, attached: &Arc<Attached>, chapter: Option<Chapter>, start: u64) -> Plain {
    let had_script = scan(source).had_script;
    let clean = sanitize(source, attached, Style::Plain(chapter));
    let mut no_css = |_: &str| None;
    let mut w = Writer::new(attached, &mut no_css, start);
    w.run(&clean);
    let end = w.at;
    let (html, texts) = w.finish();
    Plain { html, had_script, texts, end }
}

/// Link trong .epub thành link nhảy trong bài: `chuong-2.xhtml#phan-1` thành `#c2-phan-1`.
/// `None` khi link không tới chương nào.
pub fn chapter_link(attached: &Attached, numbers: &HashMap<String, usize>, href: &str) -> Option<String> {
    let number = numbers.get(&key(&attached.file(attached.dir(), href)?))?;
    Some(match href.split_once('#') {
        Some((_, id)) if !id.is_empty() => format!("#c{number}-{id}"),
        _ => format!("#c{number}"),
    })
}

enum Style {
    /// File .html giữ màu, chữ và bố cục của nó.
    Own,
    /// Theo app.
    Plain(Option<Chapter>),
}

/// Thuộc tính tạo kiểu dáng, bị bỏ khi hiện theo app.
const LOOKS: &[&str] =
    &["style", "class", "bgcolor", "color", "face", "size", "border", "cellpadding", "cellspacing", "align", "valign", "nowrap"];

/// Với .epub: đổi `id` và link theo chương. Trả về `None` là giữ nguyên giá trị.
fn in_chapter(c: &Chapter, attached: &Attached, tag: &str, name: &str, value: &str) -> Option<String> {
    let n = c.number;
    match (tag, name) {
        (_, "id") | ("a", "name") => Some(format!("c{n}-{value}")),
        ("a", "href") => {
            let href = value.trim();
            match href.strip_prefix('#') {
                Some("") => Some(format!("#c{n}")),
                Some(id) => Some(format!("#c{n}-{id}")),
                None if url::Url::parse(href).is_ok() => None,
                None => Some(chapter_link(attached, &c.numbers, href).unwrap_or_else(|| href.to_owned())),
            }
        }
        ("use", "href") => value.strip_prefix('#').map(|id| format!("#c{n}-{id}")),
        _ => None,
    }
}

fn sanitize(source: &str, attached: &Arc<Attached>, style: Style) -> String {
    let attached = Arc::clone(attached);
    let mut b = ammonia::Builder::default();
    let own = matches!(style, Style::Own);
    if own {
        b.rm_clean_content_tags(["style"])
            .add_generic_attribute_prefixes(["data-", "aria-"])
            .add_tag_attributes("link", ["rel", "href", "media"])
            .add_tag_attributes("style", ["media"]);
    }
    b.add_clean_content_tags(DROPPED)
        .add_tags(TAGS.iter().filter(|t| own || !matches!(**t, "font" | "link" | "style")).chain(SVG_TAGS).chain(MATH_TAGS))
        .add_generic_attributes(ATTRIBUTES)
        .add_tag_attributes("use", ["href"])
        .add_tag_attributes("image", ["href"])
        .url_schemes(["http", "https", "mailto", "tel", "ftp", "file", "data", "crc"].into())
        .attribute_filter(move |tag, name, value| match (tag, name) {
            // Chỉ `Writer` được ghi vị trí.
            (_, "data-sourcepos") => None,
            (_, looks) if !own && LOOKS.contains(&looks) => None,
            // Bề rộng cố định của bảng làm hỏng bố cục một cột. Ảnh và hình SVG thì cần.
            ("table" | "tr" | "td" | "th" | "col" | "colgroup" | "div" | "p", "width" | "height") if !own => None,
            _ if let Style::Plain(Some(c)) = &style
                && let Some(value) = in_chapter(c, &attached, tag, name, value) =>
            {
                Some(value.into())
            }
            ("img", "src") => Some(attached.image(value).into()),
            ("image", "href") => Some(attached.image(value)).filter(|v| !v.starts_with("blocked:") && !v.starts_with("missing:")).map(Into::into),
            ("use", "href") => value.starts_with('#').then(|| value.into()),
            (_, "style" | "fill" | "stroke" | "mask" | "clip-path" | "marker-start" | "marker-mid" | "marker-end") => {
                let css = attached.css(attached.dir(), value);
                Some(match &style {
                    Style::Plain(Some(c)) => css.replace("url(\"#", &format!("url(\"#c{}-", c.number)).into(),
                    _ => css.into(),
                })
            }
            _ => Some(value.into()),
        });
    b.clean(source).to_string()
}

/// Thuộc tính của `<html>` hay `<body>` cần cho CSS của file.
fn root_attributes(attrs: &[(String, String)], attached: &Attached) -> String {
    let mut out = String::new();
    for (name, value) in attrs {
        let value: Cow<str> = match name.as_str() {
            "style" => attached.css(attached.dir(), value).into(),
            "class" | "id" | "lang" | "dir" | "bgcolor" | "text" => value.into(),
            n if n.starts_with("data-") && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') => value.into(),
            _ => continue,
        };
        let _ = write!(out, " {name}=\"{}\"", escape(&value));
    }
    out
}

/// Những gì cần biết về file gốc trước khi lọc.
#[derive(Debug, Default)]
pub struct Scan {
    pub had_script: bool,
    html: Vec<(String, String)>,
    body: Vec<(String, String)>,
}

/// Đọc các thẻ của `html`: có script, `on…=` hay link `javascript:` không, và thuộc tính của `<html>`, `<body>`.
pub fn scan(html: &str) -> Scan {
    struct Sink(RefCell<Scan>);
    impl TokenSink for Sink {
        type Handle = ();
        fn process_token(&self, token: Token, _line: u64) -> TokenSinkResult<()> {
            let Token::TagToken(tag) = token else { return TokenSinkResult::Continue };
            if tag.kind != TagKind::StartTag {
                return TokenSinkResult::Continue;
            }
            let mut found = self.0.borrow_mut();
            let attr = |name: &str| tag.attrs.iter().find(|a| &*a.name.local == name).map(|a| a.value.to_ascii_lowercase());
            found.had_script |= tag.attrs.iter().any(|a| {
                let name = &*a.name.local;
                (name.len() > 2 && name.starts_with("on")) || is_script_url(&a.value)
            });
            let all = || tag.attrs.iter().map(|a| (a.name.local.to_string(), a.value.to_string())).collect();
            match &*tag.name {
                "script" => {
                    // Dữ liệu JSON hay mẫu chữ trong <script> không phải là script chạy được.
                    let kind = attr("type").unwrap_or_default();
                    found.had_script |= kind.is_empty() || kind == "module" || kind.contains("javascript") || kind.contains("ecmascript");
                    TokenSinkResult::RawData(RawKind::ScriptData)
                }
                "style" | "iframe" | "noembed" | "noframes" | "xmp" => TokenSinkResult::RawData(RawKind::Rawtext),
                "title" | "textarea" => TokenSinkResult::RawData(RawKind::Rcdata),
                "html" if found.html.is_empty() => {
                    found.html = all();
                    TokenSinkResult::Continue
                }
                "body" if found.body.is_empty() => {
                    found.body = all();
                    TokenSinkResult::Continue
                }
                _ => TokenSinkResult::Continue,
            }
        }
    }
    let input = BufferQueue::default();
    input.push_back(StrTendril::from_slice(html));
    let tokenizer = Tokenizer::new(Sink(RefCell::default()), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    tokenizer.sink.0.into_inner()
}

/// `javascript:`, kể cả khi viết hoa hay chèn khoảng trắng, đúng như trình duyệt hiểu.
fn is_script_url(value: &str) -> bool {
    let mut chars = value.chars().filter(|c| !c.is_ascii_control() && *c != ' ').flat_map(char::to_lowercase);
    "javascript:".chars().all(|c| chars.next() == Some(c))
}

/// Đi qua HTML do ammonia viết ra. Đầu vào luôn đúng dạng: thẻ đóng đủ, thuộc tính nằm trong ngoặc kép,
/// chữ chỉ có bốn kiểu `&amp; &lt; &gt; &nbsp;`.
struct Writer<'a> {
    attached: &'a Attached,
    css: &'a mut dyn FnMut(&str) -> Option<String>,
    out: String,
    /// Số ký tự chữ đã đi qua.
    at: u64,
    /// Khối đang mở: tên thẻ, chỉ số trong `marks`.
    open: Vec<(&'a str, usize)>,
    /// Chỗ chèn `data-sourcepos` trong `out`, vị trí đầu và cuối của khối.
    marks: Vec<(usize, u64, u64)>,
    /// Đoạn chữ đang gom và vị trí đầu của nó.
    part: String,
    part_start: u64,
    texts: Vec<(u64, String)>,
    svg_depth: usize,
}

impl<'a> Writer<'a> {
    fn new(attached: &'a Attached, css: &'a mut dyn FnMut(&str) -> Option<String>, start: u64) -> Self {
        Writer {
            attached,
            css,
            out: String::new(),
            at: start,
            open: Vec::new(),
            marks: Vec::new(),
            part: String::new(),
            part_start: 0,
            texts: Vec::new(),
            svg_depth: 0,
        }
    }

    fn run(&mut self, html: &'a str) {
        let mut rest = html;
        while !rest.is_empty() {
            let text_end = rest.find('<').unwrap_or(rest.len());
            self.text(&rest[..text_end]);
            rest = &rest[text_end..];
            if rest.is_empty() {
                break;
            }
            let (tag, after) = rest.split_at(tag_end(rest));
            rest = after;
            let name = tag[1..].trim_start_matches('/').split([' ', '>', '/']).next().unwrap_or_default();
            if name == "style" && !tag.starts_with("</") {
                let end = rest.find("</style").unwrap_or(rest.len());
                self.style(attribute(tag, "media"), &rest[..end]);
                rest = &rest[end..];
                rest = &rest[tag_end(rest)..];
                continue;
            }
            self.tag(tag, name);
        }
        self.flush();
    }

    fn text(&mut self, escaped: &str) {
        if escaped.is_empty() {
            return;
        }
        self.out.push_str(escaped);
        let text = unescape(escaped);
        if self.part.is_empty() {
            self.part_start = self.at;
        }
        self.at += text.chars().count() as u64;
        self.part.push_str(&text);
    }

    /// Hết một đoạn chữ. Khoảng trắng hai đầu bị bỏ, vị trí tính theo ký tự đầu còn lại.
    fn flush(&mut self) {
        let part = std::mem::take(&mut self.part);
        let text = part.trim_start();
        let skipped = part[..part.len() - text.len()].chars().count() as u64;
        if !text.is_empty() {
            self.texts.push((self.part_start + skipped, text.trim_end().to_owned()));
        }
    }

    fn style(&mut self, media: Option<String>, css: &str) {
        // Trong SVG, chữ của <style> được viết như chữ thường.
        let css = if self.svg_depth > 0 { unescape(css) } else { css.into() };
        let css = self.attached.css(self.attached.dir(), &css);
        self.write_style(media, &css);
    }

    fn write_style(&mut self, media: Option<String>, css: &str) {
        let media = media.map(|m| format!(" media=\"{}\"", escape(&m))).unwrap_or_default();
        // Trong SVG trình duyệt đọc <style> như chữ thường, nên phải viết như chữ thường.
        let css = if self.svg_depth > 0 { escape(css) } else { css.replace("</", "<\\/") };
        let _ = write!(self.out, "<style{media}>{css}</style>");
    }

    fn tag(&mut self, tag: &'a str, name: &'a str) {
        let closing = tag.starts_with("</");
        match name {
            "link" => return self.link(tag),
            // Ô nhập của form bị bỏ, chỉ giữ ô đánh dấu việc cần làm, để xem.
            "input" => {
                if attribute(tag, "type").is_some_and(|t| t.eq_ignore_ascii_case("checkbox")) {
                    let checked = if attribute(tag, "checked").is_some() { " checked=\"\"" } else { "" };
                    let _ = write!(self.out, "<input type=\"checkbox\" disabled=\"\"{checked}>");
                }
                return;
            }
            "svg" if closing => self.svg_depth = self.svg_depth.saturating_sub(1),
            "svg" => self.svg_depth += 1,
            _ => {}
        }
        let block = BLOCKS.contains(&name);
        if block || BREAKS.contains(&name) {
            self.flush();
        }
        if block && closing {
            if let Some(i) = self.open.iter().rposition(|(n, _)| *n == name) {
                self.marks[self.open[i].1].2 = self.at;
                self.open.truncate(i);
            }
        } else if block {
            self.open.push((name, self.marks.len()));
            self.marks.push((self.out.len() + 1 + name.len(), self.at, self.at));
        }
        self.out.push_str(tag);
    }

    /// `<link rel="stylesheet">` thành `<style>` với CSS trong .zip. CSS trên mạng hay không có thì bỏ.
    fn link(&mut self, tag: &str) {
        let rel = attribute(tag, "rel").unwrap_or_default().to_ascii_lowercase();
        let rel: Vec<&str> = rel.split_ascii_whitespace().collect();
        if !rel.contains(&"stylesheet") || rel.contains(&"alternate") {
            return;
        }
        let Some(path) = attribute(tag, "href").and_then(|href| self.attached.file(self.attached.dir(), &href)) else { return };
        let Some(css) = (self.css)(&path) else { return };
        let dir = path.rsplit_once('/').map_or("", |(d, _)| d);
        let css = self.attached.css(dir, &css);
        self.write_style(attribute(tag, "media"), &css);
    }

    fn finish(self) -> (String, Vec<(u64, String)>) {
        let mut html = String::with_capacity(self.out.len() + self.marks.len() * 32);
        let mut from = 0;
        for (i, start, end) in self.marks {
            html.push_str(&self.out[from..i]);
            let _ = write!(html, " data-sourcepos=\"{start}-{end}\"");
            from = i;
        }
        html.push_str(&self.out[from..]);
        (html, self.texts)
    }
}

/// Độ dài của thẻ ở đầu `s`, tính cả `>`. Dấu `>` trong ngoặc kép không tính.
fn tag_end(s: &str) -> usize {
    let mut quoted = false;
    for (i, b) in s.bytes().enumerate() {
        match b {
            b'"' => quoted = !quoted,
            b'>' if !quoted => return i + 1,
            _ => {}
        }
    }
    s.len()
}

/// Giá trị thuộc tính `name` của một thẻ do ammonia viết.
fn attribute(tag: &str, name: &str) -> Option<String> {
    let mut rest = tag;
    while let Some(i) = rest.find("=\"") {
        let key = rest[..i].rsplit([' ', '"']).next().unwrap_or_default();
        let value = &rest[i + 2..];
        let end = value.find('"')?;
        if key == name {
            return Some(unescape(&value[..end]).into_owned());
        }
        rest = &value[end + 1..];
    }
    None
}

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
}

fn unescape(s: &str) -> Cow<'_, str> {
    if !s.contains('&') {
        return s.into();
    }
    let plain = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&nbsp;", "\u{a0}");
    plain.replace("&amp;", "&").into()
}

#[cfg(test)]
mod tests;
