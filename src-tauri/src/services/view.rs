//! Bản đọc của .md và .txt (US-16, US-23): đổi chữ sang HTML, bỏ script và mọi thứ tự tải từ mạng.
//!
//! Mỗi khối mang thuộc tính `data-sourcepos="a-b"`: khối này là chữ từ ký tự `a` tới trước ký tự `b` của file.
//! Giao diện dùng nó để ghi Chỗ đang đọc theo nội dung. Cùng cách đếm với `doc_texts.char_start`.

use std::borrow::Cow;
use std::collections::HashSet;
use std::fmt::Write;

/// Ảnh không được nạp mang địa chỉ `blocked:{địa chỉ thật}`. Không có app nào nhận kiểu địa chỉ này,
/// nên lỡ giao diện không thay nó bằng khung trống thì cũng không gì được tải.
pub const BLOCKED_IMAGE: &str = "blocked:";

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

/// Đổi Markdown sang HTML đã lọc.
pub fn markdown_html(text: &str) -> String {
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
    clean(&comrak::markdown_to_html(text, &o), LineStarts::new(text))
}

/// Bỏ script, `on…=`, iframe, form, CSS và mọi địa chỉ tự tải. Chỉ thẻ trong danh sách được giữ.
fn clean(html: &str, starts: LineStarts) -> String {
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
            ("img", "src") if is_inline_image(value) => Some(value.into()),
            ("img", "src") => Some(Cow::Owned(format!("{BLOCKED_IMAGE}{value}"))),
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
            "src=\"blocked:anh/b.png\"",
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
