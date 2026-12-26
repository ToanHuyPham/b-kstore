//! Bộ đọc chữ trong ảnh có sẵn của Windows. Chạy trên máy, không cần mạng. Ngôn ngữ theo cài đặt của người dùng.

use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::DataWriter;

use super::com::Apartment;
use crate::platform::{Ocr, OcrError};

pub struct WindowsOcr;

impl Ocr for WindowsOcr {
    fn read(&self, width: u32, height: u32, gray: &[u8]) -> Result<String, OcrError> {
        let failed = |e: windows::core::Error| OcrError::Failed(e.to_string());
        let _apartment = Apartment::enter().map_err(failed)?;
        // Không có ngôn ngữ nào đọc được thì hàm này trả về lỗi.
        let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| OcrError::Missing)?;
        let read = || {
            let writer = DataWriter::new()?;
            writer.WriteBytes(gray)?;
            let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
                &writer.DetachBuffer()?,
                BitmapPixelFormat::Gray8,
                width as i32,
                height as i32,
            )?;
            let lines = engine.RecognizeAsync(&bitmap)?.join()?.Lines()?;
            lines.into_iter().map(|line| Ok(line.Text()?.to_string())).collect::<windows::core::Result<Vec<_>>>()
        };
        read().map(|lines| lines.join("\n")).map_err(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anh_trong_thi_khong_co_chu() {
        match WindowsOcr.read(200, 100, &[255; 200 * 100]) {
            Ok(text) => assert_eq!(text, ""),
            // Máy không cài ngôn ngữ nào đọc được, ví dụ máy chạy CI.
            Err(e) => assert!(matches!(e, OcrError::Missing), "{e}"),
        }
    }
}
