//! Bỏ dấu, dùng chung cho chữ trong Tài liệu (`store` ghi vào chỉ mục) và từ khóa (`services` tìm).

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

/// Bỏ dấu, đổi đ thành d, đổi chữ thường: "Học Đàn" thành "hoc dan".
pub fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    fold_into(s, &mut out);
    out
}

/// Như `fold`, viết tiếp vào `out`.
pub fn fold_into(s: &str, out: &mut String) {
    if s.is_ascii() {
        out.extend(s.chars().map(|c| c.to_ascii_lowercase()));
        return;
    }
    out.extend(
        s.nfd()
            .filter(|c| !is_combining_mark(*c))
            .map(|c| if matches!(c, 'đ' | 'Đ') { 'd' } else { c })
            .flat_map(char::to_lowercase),
    );
}

/// Ký tự thuộc về một từ, cùng cách tách từ với `unicode61` của FTS5. Dấu tổ hợp đi liền chữ đứng trước nó.
pub fn is_word(c: char) -> bool {
    c.is_alphanumeric() || is_combining_mark(c)
}
