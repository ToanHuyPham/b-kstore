//! Đọc chữ trong ảnh bằng Tesseract cài trên máy. Chạy trên máy, không cần mạng.

use std::io::Write;
use std::process::Stdio;

use super::{command, output_of};
use crate::platform::{Ocr, OcrError};

pub struct Tesseract;

/// Ngôn ngữ muốn dùng, theo thứ tự ưu tiên. Có gói nào dùng gói đó.
const LANGUAGES: [&str; 2] = ["vie", "eng"];

impl Ocr for Tesseract {
    fn read(&self, width: u32, height: u32, gray: &[u8]) -> Result<String, OcrError> {
        let installed = output_of(command("tesseract").arg("--list-langs")).ok_or(OcrError::Missing)?;
        let languages = languages(&installed).ok_or(OcrError::Missing)?;
        let failed = |e: std::io::Error| OcrError::Failed(e.to_string());
        let mut child = command("tesseract")
            .args(["stdin", "stdout", "-l", &languages])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(failed)?;
        // Ảnh PGM: phần đầu bằng chữ rồi tới từng điểm xám. Tesseract đọc hết ảnh rồi mới in chữ ra.
        let mut stdin = child.stdin.take().expect("đã xin stdin");
        let sent = write!(stdin, "P5\n{width} {height}\n255\n").and_then(|()| stdin.write_all(gray));
        drop(stdin);
        let out = child.wait_with_output().map_err(failed)?;
        if !out.status.success() {
            return Err(OcrError::Failed(format!("tesseract thoát với {}", out.status)));
        }
        sent.map_err(failed)?;
        let text = String::from_utf8_lossy(&out.stdout);
        Ok(text.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n"))
    }
}

/// Giá trị cho `-l`, ví dụ `vie+eng`. `None` khi máy không có gói nào trong `LANGUAGES`.
fn languages(installed: &str) -> Option<String> {
    let have: Vec<&str> = LANGUAGES.into_iter().filter(|l| installed.lines().any(|i| i.trim() == *l)).collect();
    (!have.is_empty()).then(|| have.join("+"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chon_ngon_ngu_trong_nhung_goi_da_cai() {
        assert_eq!(languages("List of available languages (3):\neng\nosd\nvie\n").as_deref(), Some("vie+eng"));
        assert_eq!(languages("List of available languages in \"/x/\" (2):\neng\nosd\n").as_deref(), Some("eng"));
        assert_eq!(languages("osd\n"), None);
    }

    #[test]
    fn anh_trong_thi_khong_co_chu() {
        match Tesseract.read(200, 100, &[255; 200 * 100]) {
            Ok(text) => assert_eq!(text, ""),
            Err(e) => assert!(matches!(e, OcrError::Missing), "{e}"),
        }
    }

    /// Vẽ chữ bằng ImageMagick rồi đọc lại bằng Tesseract thật, có gói tiếng Việt.
    #[test]
    #[ignore = "cần tesseract-ocr-vie, imagemagick và fonts-dejavu-core"]
    fn tesseract_doc_dung_tieng_viet() {
        let (width, height) = (1600u32, 200u32);
        let drawn = command("convert")
            .args(["-size", &format!("{width}x{height}"), "xc:white", "-font", "DejaVu-Sans", "-pointsize", "44"])
            .args(["-annotate", "+30+110", "Quyển sách tiếng Việt có đủ dấu, đọc trên Linux", "-colorspace", "Gray"])
            .args(["-depth", "8", "gray:-"])
            .output()
            .unwrap();
        assert_eq!(drawn.stdout.len(), (width * height) as usize, "{}", String::from_utf8_lossy(&drawn.stderr));
        let started = std::time::Instant::now();
        let text = Tesseract.read(width, height, &drawn.stdout).unwrap();
        println!("{:?}: {text}", started.elapsed());
        assert_eq!(text, "Quyển sách tiếng Việt có đủ dấu, đọc trên Linux");
    }
}
