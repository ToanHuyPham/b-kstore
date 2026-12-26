//! Bản đọc của .epub (US-44): ghép mọi chương thành một bài cuộn dọc, theo cỡ chữ và màu của app.
//!
//! EPUB là một gói zip. `META-INF/container.xml` chỉ tới file OPF; OPF liệt kê các file và thứ tự chương (spine);
//! mục lục nằm ở file nav (EPUB 3) hoặc toc.ncx (EPUB 2). Các file này là XML, ở đây đọc bằng bộ tách thẻ của HTML
//! vì nó không dừng lại khi file viết sai chuẩn, chuyện hay gặp ở ebook tự làm.
//!
//! Chương thứ n nằm trong `<section id="c{n}">`; mọi `id` bên trong thêm `c{n}-` ở trước, để hai chương dùng chung
//! tên `id` không lẫn nhau, và link giữa các chương thành link nhảy trong bài.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt::Write;
use std::path::Path;
use std::sync::Arc;

use html5ever::tendril::StrTendril;
use html5ever::tokenizer::{BufferQueue, TagKind, Token, TokenSink, TokenSinkResult, Tokenizer};
use serde::Serialize;

use super::archive::{Archive, Limits, key};
use super::html::{self, Chapter};
use super::view::{Attached, View};
use super::{Error, text};

/// Một dòng trong danh sách chương, giao diện đọc từ `data-toc` của `<body>`.
#[derive(Debug, PartialEq, Serialize)]
struct TocItem {
    text: String,
    level: usize,
    /// `#c3` hay `#c3-phan-hai`.
    href: String,
}

/// Mã hóa font cho khỏi bị chép ra ngoài, không phải khóa bản quyền: chữ vẫn đọc được.
const FONT_OBFUSCATION: &[&str] = &["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#rc"];

/// Đổi file .epub sang Bản đọc. Có `limits` thì kiểm giới hạn trước, dùng lúc thêm file.
pub fn epub_view(path: &Path, limits: Option<Limits>) -> Result<View, Error> {
    let mut book = Archive::open(path, limits)?;
    let Some(container) = xml(&mut book, "META-INF/container.xml")? else {
        return Err(Error::FileTypeMismatch { expected: "EPUB" });
    };
    if has_drm(&mut book)? {
        return Err(Error::FileDrm);
    }
    let opf_path = container.iter().find_map(|t| t.open("rootfile")?.get("full-path").cloned()).ok_or(Error::FileCorrupt)?;
    let opf = xml(&mut book, &opf_path)?.ok_or(Error::FileCorrupt)?;
    let package = Package::read(&opf);

    let names = Arc::new(book.names());
    let of_opf = Attached::new(folder(&opf_path), Arc::clone(&names));
    // Chương có trong spine mà thiếu file thì bỏ qua, phần còn lại vẫn đọc được.
    let chapters: Vec<String> = package.spine.iter().filter_map(|href| of_opf.file(of_opf.dir(), href)).collect();
    let numbers = chapters.iter().enumerate().rev().map(|(i, path)| (key(path), i + 1)).collect();
    let numbers: Arc<HashMap<String, usize>> = Arc::new(numbers);

    let mut out = String::new();
    let mut view = View { html: String::new(), missing: Vec::new(), had_script: false, texts: Vec::new() };
    let mut at = 0;
    for (i, chapter) in chapters.iter().enumerate() {
        let source = book.read(chapter)?.ok_or(Error::FileCorrupt)?;
        let attached = Arc::new(Attached::new(folder(chapter), Arc::clone(&names)));
        let place = Chapter { number: i + 1, numbers: Arc::clone(&numbers) };
        let part = html::plain(&close_tags(&decode(&source)), &attached, Some(place), at);
        let _ = write!(out, "<section id=\"c{}\">{}</section>", i + 1, part.html);
        at = part.end;
        view.texts.extend(part.texts);
        view.had_script |= part.had_script;
        for name in attached.take_missing() {
            if !view.missing.contains(&name) {
                view.missing.push(name);
            }
        }
    }
    if chapters.is_empty() {
        return Err(Error::FileCorrupt);
    }

    let mut toc = Vec::new();
    for href in package.toc {
        let Some(path) = of_opf.file(of_opf.dir(), &href) else { continue };
        let Some(items) = xml(&mut book, &path)? else { continue };
        let attached = Attached::new(folder(&path), Arc::clone(&names));
        toc = read_toc(&items)
            .into_iter()
            .filter_map(|(level, text, href)| {
                Some(TocItem { text, level, href: html::chapter_link(&attached, &numbers, &href)? })
            })
            .collect();
        if !toc.is_empty() {
            break;
        }
    }
    let toc = html::escape(&serde_json::to_string(&toc).expect("mục lục luôn đổi được ra JSON"));
    view.html = format!("<html><head></head><body data-toc=\"{toc}\">{out}</body></html>");
    Ok(view)
}

/// Thư mục chứa file `path` trong gói.
fn folder(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

/// Chữ của một file trong gói. Sai bảng mã thì chữ sai hiện thành dấu hỏi, không bỏ cả cuốn.
fn decode(bytes: &[u8]) -> String {
    text::decode_html(bytes).map_or_else(|| String::from_utf8_lossy(bytes).into_owned(), Into::into)
}

/// Khóa bản quyền: nội dung bị mã hóa, khai trong `META-INF/encryption.xml`, hoặc có file khóa của Apple.
fn has_drm(book: &mut Archive) -> Result<bool, Error> {
    if book.contains("META-INF/sinf.xml") {
        return Ok(true);
    }
    let Some(items) = xml(book, "META-INF/encryption.xml")? else { return Ok(false) };
    // Trong EncryptedKey cũng có EncryptionMethod, và chỉ có khóa khi nội dung bị khóa.
    Ok(items.iter().filter_map(|t| t.open("encryptionmethod")).any(|attrs| {
        let algorithm = attrs.get("algorithm").map(|a| a.to_ascii_lowercase()).unwrap_or_default();
        !FONT_OBFUSCATION.contains(&algorithm.as_str())
    }))
}

/// Những gì cần trong file OPF. Địa chỉ tính từ thư mục của nó.
struct Package {
    /// Các chương theo thứ tự đọc.
    spine: Vec<String>,
    /// File có mục lục, thử lần lượt.
    toc: Vec<String>,
}

impl Package {
    fn read(opf: &[Item]) -> Package {
        let mut files: HashMap<&str, (&str, &str)> = HashMap::new();
        let (mut nav, mut ncx) = (None, None);
        for attrs in opf.iter().filter_map(|t| t.open("item")) {
            let get = |name: &str| attrs.get(name).map(String::as_str).unwrap_or_default();
            let (href, kind) = (get("href"), get("media-type"));
            files.insert(get("id"), (href, kind));
            if get("properties").split_ascii_whitespace().any(|p| p == "nav") {
                nav.get_or_insert(href);
            }
            if kind == "application/x-dtbncx+xml" {
                ncx.get_or_insert(href);
            }
        }
        let spine = opf
            .iter()
            .filter_map(|t| t.open("itemref")?.get("idref"))
            .filter_map(|id| files.get(id.as_str()))
            .filter(|(_, kind)| kind.contains("html") || kind.is_empty())
            .map(|(href, _)| (*href).to_owned())
            .collect();
        Package { spine, toc: nav.into_iter().chain(ncx).map(str::to_owned).collect() }
    }
}

/// Các dòng mục lục: cấp, chữ, địa chỉ. Đọc được cả nav (`<nav><ol><li><a>`) lẫn ncx (`<navPoint>`).
fn read_toc(items: &[Item]) -> Vec<(usize, String, String)> {
    let mut out = Vec::new();
    let mut level = 0usize;
    // nav có thể có nhiều khối: mục lục, danh sách Trang, mốc. Chỉ lấy khối mục lục, là khối đầu tiên nếu không ghi rõ.
    let is_toc = |attrs: &HashMap<String, String>| attrs.get("type").is_some_and(|t| t.split_ascii_whitespace().any(|t| t == "toc"));
    let marked = items.iter().filter_map(|t| t.open("nav")).any(is_toc);
    let (mut reading, mut finished) = (false, false);
    let mut text = String::new();
    let mut link: Option<String> = None;
    for item in items {
        match item {
            Item::Open(name, attrs) => match name.as_str() {
                "nav" if !finished && (!marked || is_toc(attrs)) => (reading, level) = (true, 0),
                "navmap" => (reading, level) = (true, 0),
                "ol" if reading => level += 1,
                "navpoint" if reading => {
                    level += 1;
                    text.clear();
                }
                "a" if reading => {
                    text.clear();
                    link = attrs.get("href").cloned();
                }
                "content" if reading => {
                    if let Some(src) = attrs.get("src") {
                        out.push((level, text::clean_name(&text), src.clone()));
                    }
                }
                _ => {}
            },
            Item::Close(name) => match name.as_str() {
                "nav" | "navmap" if reading => (reading, finished) = (false, true),
                "ol" | "navpoint" => level = level.saturating_sub(1),
                "a" => {
                    if let Some(href) = link.take() {
                        out.push((level, text::clean_name(&text), href));
                    }
                }
                _ => {}
            },
            Item::Text(t) => text.push_str(t),
        }
    }
    out.retain(|(_, text, _)| !text.is_empty());
    out
}

/// Một mẩu của file XML. Tên thẻ và thuộc tính viết thường, bỏ tiền tố như `opf:`.
enum Item {
    Open(String, HashMap<String, String>),
    Close(String),
    Text(String),
}

impl Item {
    /// Thuộc tính, nếu đây là thẻ mở tên `name`.
    fn open(&self, name: &str) -> Option<&HashMap<String, String>> {
        match self {
            Item::Open(n, attrs) if n == name => Some(attrs),
            _ => None,
        }
    }
}

fn xml(book: &mut Archive, path: &str) -> Result<Option<Vec<Item>>, Error> {
    struct Sink(RefCell<Vec<Item>>);
    impl TokenSink for Sink {
        type Handle = ();
        fn process_token(&self, token: Token, _line: u64) -> TokenSinkResult<()> {
            let local = |name: &str| name.rsplit(':').next().unwrap_or_default().to_owned();
            let mut items = self.0.borrow_mut();
            match token {
                Token::CharacterTokens(t) => items.push(Item::Text(t.to_string())),
                Token::TagToken(tag) => {
                    let name = local(&tag.name);
                    if tag.kind == TagKind::EndTag {
                        items.push(Item::Close(name));
                    } else {
                        let attrs = tag.attrs.iter().map(|a| (local(&a.name.local), a.value.to_string())).collect();
                        items.push(Item::Open(name.clone(), attrs));
                        if tag.self_closing {
                            items.push(Item::Close(name));
                        }
                    }
                }
                _ => {}
            }
            TokenSinkResult::Continue
        }
    }
    let Some(bytes) = book.read(path)? else { return Ok(None) };
    let input = BufferQueue::default();
    input.push_back(StrTendril::from_slice(&decode(&bytes)));
    let tokenizer = Tokenizer::new(Sink(RefCell::default()), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    Ok(Some(tokenizer.sink.0.into_inner()))
}

/// Thẻ HTML không bao giờ có thẻ đóng.
const VOID: &[&str] =
    &["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"];

/// XHTML cho viết `<title/>`, `<a id="x"/>`; đọc như HTML thì thẻ đó còn mở và nuốt cả phần sau.
/// Đổi thành `<title></title>`.
fn close_tags(source: &str) -> String {
    let mut out = String::with_capacity(source.len() + 64);
    let mut rest = source;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        if rest.starts_with("<!--") {
            let end = rest.find("-->").map_or(rest.len(), |e| e + 3);
            out.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
        }
        let mut quote = None;
        let end = rest.bytes().position(|b| match (quote, b) {
            (Some(q), b) if q == b => {
                quote = None;
                false
            }
            (None, b'"' | b'\'') => {
                quote = Some(b);
                false
            }
            (None, b'>') => true,
            _ => false,
        });
        let Some(end) = end else { break };
        let (tag, after) = rest.split_at(end + 1);
        rest = after;
        let name = tag[1..].split(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>').next().unwrap_or_default();
        match tag.strip_suffix("/>") {
            Some(open) if !name.is_empty() && !VOID.contains(&name.to_ascii_lowercase().as_str()) => {
                let _ = write!(out, "{open}></{name}>");
            }
            _ => out.push_str(tag),
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests;
