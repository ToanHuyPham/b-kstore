//! Chuẩn hóa chữ người dùng gõ vào: tên Sách, tên Mục, Nhãn.

use std::borrow::Cow;

use encoding_rs::{Encoding, WINDOWS_1258};
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

/// Dạng NFC, bỏ khoảng trắng ở hai đầu, gộp nhiều khoảng trắng liền nhau thành một dấu cách.
/// Dùng cho tên: gõ "Học  Docker " hay dán chữ dựng sẵn dấu từ app khác đều ra cùng một tên.
pub fn clean_name(s: &str) -> String {
    s.nfc().collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Dạng NFC, bỏ khoảng trắng ở hai đầu, giữ nguyên xuống dòng bên trong. Dùng cho mô tả.
pub fn clean_text(s: &str) -> String {
    s.nfc().collect::<String>().trim().to_owned()
}

/// Tên file (chưa có đuôi) từ tên Tài liệu: bỏ ký tự Windows không cho dùng, tối đa 100 ký tự.
pub fn file_stem(title: &str) -> String {
    let kept: String = title.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let stem: String = clean_name(&kept).trim_start_matches(['.', ' ']).chars().take(100).collect();
    let stem = stem.trim_end_matches(['.', ' ']);
    if stem.is_empty() { "Bài viết".to_owned() } else { stem.to_owned() }
}

/// Chữ trong file .md, .txt (US-16). Tự nhận bảng mã: có BOM thì theo BOM (UTF-8, UTF-16), không thì UTF-8,
/// không phải UTF-8 thì Windows-1258. `None` khi nội dung không phải chữ.
/// Mọi chỗ đếm vị trí ký tự trong file đều đi qua hàm này.
pub fn decode(bytes: &[u8]) -> Option<Cow<'_, str>> {
    let text = if let Some((encoding, bom)) = Encoding::for_bom(bytes) {
        encoding.decode_without_bom_handling_and_without_replacement(&bytes[bom..])?
    } else if let Ok(s) = std::str::from_utf8(bytes) {
        Cow::Borrowed(s)
    } else {
        // Windows-1258 viết dấu thanh thành ký tự riêng đứng sau, NFC ghép lại thành một chữ.
        let s = WINDOWS_1258.decode_without_bom_handling_and_without_replacement(bytes)?;
        Cow::Owned(s.nfc().collect())
    };
    // File nhị phân đổi đuôi thành .txt thường có byte 0 và ký tự điều khiển khác.
    let is_text = |c: char| !c.is_ascii_control() || matches!(c, '\t' | '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{1b}' | '\u{7f}');
    text.chars().all(is_text).then_some(text)
}

/// Chữ trong file .html (US-17) và trong .epub. Như `decode`, nhưng file không phải UTF-8 thì theo bảng mã ghi trong
/// thẻ `<meta>` hay khai báo XML.
pub fn decode_html(bytes: &[u8]) -> Option<Cow<'_, str>> {
    if Encoding::for_bom(bytes).is_none() && std::str::from_utf8(bytes).is_err() {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
        let label = head.split_once("charset=").or_else(|| head.split_once("encoding=")).map(|(_, rest)| rest.trim_start_matches(['"', '\'', ' ']));
        let label = label.map(|l| l.split(|c: char| !c.is_ascii_alphanumeric() && !"-_:".contains(c)).next().unwrap_or(""));
        if let Some(encoding) = label.and_then(|l| Encoding::for_label(l.as_bytes()))
            && encoding != encoding_rs::UTF_8
            && encoding != WINDOWS_1258
            && !bytes.contains(&0)
        {
            return Some(encoding.decode_without_bom_handling(bytes).0);
        }
    }
    decode(bytes)
}

/// Số ký tự, đếm giống `length()` của SQLite.
pub fn char_count(s: &str) -> usize {
    s.chars().count()
}

/// Bỏ dấu, đổi đ thành d, đổi chữ thường: "Học Đàn" thành "hoc dan". Ghi vào cột `*_norm` để tìm và xếp theo tên.
pub fn fold(s: &str) -> String {
    s.nfd()
        .filter(|c| !is_combining_mark(*c))
        .map(|c| if matches!(c, 'đ' | 'Đ') { 'd' } else { c })
        .flat_map(char::to_lowercase)
        .collect()
}

/// Chữ thường, vẫn giữ dấu: "Học" và "học" là một Nhãn, "Học" và "Hoc" là hai Nhãn.
pub fn tag_key(name: &str) -> String {
    name.nfc().flat_map(char::to_lowercase).collect()
}

/// So hai tên file theo kiểu người đọc: số đọc như số ("2" trước "10"), chữ không xét dấu và hoa thường.
/// Bằng nhau thì so nguyên văn, để thứ tự luôn cố định.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let (fa, fb) = (fold(a), fold(b));
    let (mut x, mut y) = (fa.chars().peekable(), fb.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return a.cmp(b),
            (None, Some(_)) => return std::cmp::Ordering::Less,
            (Some(_), None) => return std::cmp::Ordering::Greater,
            (Some(c), Some(d)) if c.is_ascii_digit() && d.is_ascii_digit() => {
                let take = |it: &mut std::iter::Peekable<std::str::Chars<'_>>| {
                    let mut digits = String::new();
                    while let Some(ch) = it.next_if(char::is_ascii_digit) {
                        digits.push(ch);
                    }
                    digits
                };
                let (m, n) = (take(&mut x), take(&mut y));
                let (m, n) = (m.trim_start_matches('0'), n.trim_start_matches('0'));
                let ord = m.len().cmp(&n.len()).then_with(|| m.cmp(n));
                if ord.is_ne() {
                    return ord;
                }
            }
            (Some(c), Some(d)) => {
                if c != d {
                    return c.cmp(&d);
                }
                x.next();
                y.next();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ten_file_xep_so_nhu_so_va_khong_xet_dau() {
        let mut names = vec!["10 Cuối.pdf", "2 Giữa.md", "1 Đầu.txt", "bài 3.png", "Bài 20.png", "01 Đầu.txt", "an.md", "Ăn.md"];
        names.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(names, ["01 Đầu.txt", "1 Đầu.txt", "2 Giữa.md", "10 Cuối.pdf", "an.md", "Ăn.md", "bài 3.png", "Bài 20.png"]);
    }

    #[test]
    fn ten_gop_khoang_trang_va_dung_mot_dang_dau() {
        // "ọ" gõ dựng sẵn và "o" + dấu nặng tổ hợp là một chữ.
        assert_eq!(clean_name("  Ho\u{0323}c \t Docker  "), "Học Docker");
        assert_eq!(clean_name("   "), "");
        assert_eq!(clean_text("  Dòng 1\nDòng 2 \n"), "Dòng 1\nDòng 2");
    }

    #[test]
    fn bo_dau_de_tim_va_xep() {
        assert_eq!(fold("Học Đàn ĐÁ đẹp"), "hoc dan da dep");
        assert_eq!(fold("Ghi chú công việc"), "ghi chu cong viec");
    }

    #[test]
    fn khoa_nhan_khong_phan_biet_hoa_thuong_nhung_giu_dau() {
        assert_eq!(tag_key("Học"), tag_key("học"));
        assert_eq!(tag_key("HỌC"), "học");
        assert_ne!(tag_key("Học"), tag_key("Hoc"));
    }

    #[test]
    fn dem_ky_tu_khong_dem_byte() {
        assert_eq!(char_count("Học"), 3);
    }
}
