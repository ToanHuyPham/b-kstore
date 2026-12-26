use std::collections::HashMap;

use super::*;
use crate::services::archive;

/// Bản đọc của `source`, với các file `names` nằm cùng trong .zip. CSS nào cũng có nội dung `css`.
fn view_with(source: &str, dir: &str, names: &[&str], css: &str) -> View {
    let names: HashMap<_, _> = names.iter().map(|n| (archive::key(n), n.to_string())).collect();
    html_view(source, &Arc::new(Attached::new(dir, Arc::new(names))), &mut |_| Some(css.to_owned()))
}

fn view(source: &str) -> View {
    view_with(source, "", &[], "")
}

/// File lạ dùng cho mọi kiểu chạy script mà US-17 nêu, và các đường vòng hay gặp.
const HOSTILE: &str = r##"<!doctype html><html onclick="x()"><head><title>Tên trang</title>
<meta http-equiv="refresh" content="0;url=https://xau.vn"><base href="https://xau.vn/">
<script>window.top.__TAURI_INTERNALS__.invoke('book_delete')</script><script src="https://xau.vn/a.js"></script>
<link rel="stylesheet" href="https://xau.vn/a.css"><link rel="dns-prefetch" href="//xau.vn"></head>
<body onload="x()"><p onclick="x()" onmouseover=x()>Chữ</p>
<a href="javascript:x()">một</a><a href=" JaVa&#10;Script:x()">hai</a><a href="vbscript:x()">ba</a><a href="data:text/html,<script>x()</script>">bốn</a>
<iframe src="https://xau.vn"></iframe><iframe srcdoc="<script>x()</script>"></iframe><object data="a.swf">o</object><embed src="a.swf">
<form action="https://xau.vn"><input name="mk" type="password"><textarea>t</textarea><select><option>s</option></select><button formaction="javascript:x()">Gửi</button></form>
<svg onload="x()"><script>x()</script><a xlink:href="javascript:x()"><text>vẽ</text></a><use href="https://xau.vn/a.svg#b"/><animate attributeName="href" values="javascript:x()"/></svg>
<svg><style><img src=x onerror=x()></style></svg><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=x()&gt;">
<noscript><p title="</noscript><img src=x onerror=x()>"></noscript>
<img src="x.png" onerror="x()"><video src="https://xau.vn/a.mp4" autoplay></video><audio src="a.mp3"></audio><canvas>c</canvas><template><script>x()</script></template>
</body></html>"##;

#[test]
fn khong_doan_script_nao_con_lai() {
    let v = view(HOSTILE);
    let low = v.html.to_lowercase();
    // Đọc lại như trình duyệt: không thẻ nào nguy hiểm, không thuộc tính on…=, không link script.
    type Tag = (String, Vec<(String, String)>);
    struct Tags(RefCell<Vec<Tag>>);
    impl TokenSink for Tags {
        type Handle = ();
        fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
            if let Token::TagToken(t) = token {
                let attrs = t.attrs.iter().map(|a| (a.name.local.to_string(), a.value.to_string())).collect();
                self.0.borrow_mut().push((t.name.to_string(), attrs));
                if &*t.name == "style" && t.kind == TagKind::StartTag {
                    return TokenSinkResult::RawData(RawKind::Rawtext);
                }
            }
            TokenSinkResult::Continue
        }
    }
    let input = BufferQueue::default();
    input.push_back(StrTendril::from_slice(&v.html));
    let tokenizer = Tokenizer::new(Tags(RefCell::default()), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    for (tag, attrs) in tokenizer.sink.0.into_inner() {
        let bad = [
            "script", "iframe", "object", "embed", "form", "input", "textarea", "select", "button", "meta", "base", "link", "animate",
            "video", "audio", "canvas", "template", "noscript",
        ];
        assert!(!bad.contains(&tag.as_str()), "còn <{tag}> trong {}", v.html);
        for (name, value) in attrs {
            assert!(!name.starts_with("on"), "còn {name} trong {}", v.html);
            assert!(!is_script_url(&value) && !value.starts_with("vbscript:"), "còn {value} trong {}", v.html);
        }
    }
    assert!(!low.contains("invoke") && !low.contains("tên trang"), "{}", v.html);
    assert!(v.had_script);
    for kept in ["Chữ", "một", "hai", "ba", "Gửi", "vẽ"] {
        assert!(v.html.contains(kept), "mất {kept}");
    }
}

#[test]
fn chi_bao_co_script_khi_that_su_co() {
    for yes in ["<script>x()</script>", "<script type=module src=a.js></script>", "<b onclick=x()>a</b>", "<a href=' javascript:x()'>a</a>"] {
        assert!(scan(yes).had_script, "{yes}");
    }
    for no in [
        "<p>javascript: là gì</p>", "<script type=\"application/ld+json\">{}</script>", "&lt;script&gt;x()&lt;/script&gt;",
        "<style>a:after{content:'<script>'}</style>", "<title><script></title>", "<!-- <script>x()</script> -->", "<p on=1>a</p>",
    ] {
        assert!(!scan(no).had_script, "{no}");
    }
}

#[test]
fn chu_bang_mau_va_bo_cuc_duoc_giu() {
    let v = view(
        r##"<html class="toi" lang="vi"><body class="trang" style="background:#123" bgcolor="#eee" onload="x()">
        <style media="screen">.a > b{color:red}</style><div class="a" style="color:blue">Chữ <font color="red">đỏ</font></div>
        <table border="1"><tr><td colspan="2" bgcolor="yellow">Ô</td></tr></table>
        <svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><path d="M0 0h9" fill="url(#g)"/></svg>
        <ul><li><input type="checkbox" checked> Xong</li></ul></body></html>"##,
    );
    for part in [
        "<html class=\"toi\" lang=\"vi\">", "<body class=\"trang\" style=\"background:#123\" bgcolor=\"#eee\">",
        "<style media=\"screen\">.a > b{color:red}</style>", "style=\"color:blue\"", "<font color=\"red\">đỏ</font>", "colspan=\"2\"",
        "bgcolor=\"yellow\"", "viewBox=\"0 0 10 10\"", "<linearGradient id=\"g\">", "fill=\"url(&quot;#g&quot;)\"",
        "<input type=\"checkbox\" disabled=\"\" checked=\"\">",
    ] {
        assert!(v.html.contains(part), "thiếu {part} trong {}", v.html);
    }
    assert!(!v.html.contains("onload"));
}

#[test]
fn anh_va_css_trong_zip_duoc_noi_vao_con_lai_thi_khong() {
    let v = view_with(
        r#"<link rel="stylesheet" href="css/a.css"><link rel="stylesheet" href="khong-co.css">
        <img src="../Hình/Sơ đồ.PNG"><img src="..\h%C3%ACnh\s%C6%A1%20%C4%91%E1%BB%93.png?v=2"><img src="thieu/x%20y.png"><img src="thieu/x y.png">
        <img src="https://a.vn/b.png"><img src="//a.vn/c.png"><img src="file:///C:/a.png"><img src="data:image/png;base64,AAAA">
        <p style="background:url(../Hình/nen.gif)">a</p>"#,
        "bai",
        &["Hình/Sơ đồ.PNG", "Hình/nen.gif", "bai/css/a.css", "bai/css/b.svg"],
        "@import url(https://a.vn/x.css); a{background:url('b.svg')} b{background:URL( https://a.vn/y.png )} c{background:url(\"data:image/gif;base64,AA\")}",
    );
    let image = "src=\"view:H%C3%ACnh/S%C6%A1%20%C4%91%E1%BB%93.PNG\"";
    assert_eq!(v.html.matches(image).count(), 2, "{}", v.html);
    for part in [
        "url(\"view:bai/css/b.svg\")", "URL(\"data:,\")", "url(\"data:image/gif;base64,AA\")", "url(&quot;view:H%C3%ACnh/nen.gif&quot;)",
        "src=\"blocked:https://a.vn/b.png\"", "src=\"blocked://a.vn/c.png\"", "src=\"missing:thieu/x y.png\"", "src=\"data:image/png;base64,AAAA\"",
    ] {
        assert!(v.html.contains(part), "thiếu {part} trong {}", v.html);
    }
    assert_eq!(v.html.matches("<style>").count(), 1);
    assert!(!v.html.contains("<link"));
    assert_eq!(v.missing, ["thieu/x y.png", "file:///C:/a.png"]);
}

#[test]
fn vi_tri_ky_tu_cua_khoi_khop_voi_chu_de_tim() {
    let v = view("<div>\n  <h1>Mạng &amp; máy</h1>\n  <p>Dòng một<br>dòng <b>hai</b></p><style>p{}</style><ul><li>Ý</li></ul>cuối</div>");
    assert!(v.html.contains("<h1 data-sourcepos=\"3-13\">"), "{}", v.html);
    assert!(v.html.contains("<p data-sourcepos=\"16-32\">"), "{}", v.html);
    assert!(v.html.contains("<li data-sourcepos=\"32-33\">"), "{}", v.html);
    let expected = [(3, "Mạng & máy"), (16, "Dòng một"), (24, "dòng hai"), (32, "Ý"), (33, "cuối")];
    assert_eq!(v.texts, expected.map(|(at, s)| (at, s.to_owned())));
}

#[test]
fn vi_tri_ghi_san_trong_file_bi_bo() {
    let v = view("<p data-sourcepos=\"9-99\" data-x=\"1\">a</p>");
    assert!(v.html.contains("<p data-sourcepos=\"0-1\" data-x=\"1\">a</p>"), "{}", v.html);
}

#[test]
fn css_khong_dong_duoc_the_style() {
    let v = view_with("<link rel=stylesheet href=a.css>", "", &["a.css"], "a{}</style><img src=x onerror=x()>");
    assert!(v.html.contains("<style>a{}<\\/style>"), "{}", v.html);
}
