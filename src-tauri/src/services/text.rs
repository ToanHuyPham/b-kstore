//! Chuẩn hóa chữ người dùng gõ vào: tên Sách, tên Mục, Nhãn.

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

#[cfg(test)]
mod tests {
    use super::*;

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
