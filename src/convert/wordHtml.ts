/**
 * Đổi .docx sang HTML gọn bằng mammoth.js (US-16, chế độ Dễ đọc): giữ tiêu đề, danh sách, bảng, ảnh, đậm, nghiêng.
 * Kết quả còn được Rust lọc lại trước khi lưu. Chạy trong `word.worker.ts`.
 */
import mammoth from 'mammoth';

type Input = Parameters<typeof mammoth.convertToHtml>[0];

/** Tên kiểu chữ có sẵn của Word luôn là tiếng Anh trong file, kể cả Word bản tiếng Việt. Heading 1 tới 6 mammoth đã có. */
const STYLES = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => p:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  'u => u',
];

export async function wordHtml(input: Input): Promise<string> {
  const { value } = await mammoth.convertToHtml(input, {
    styleMap: STYLES,
    // Không chép ảnh vào HTML: chỉ ghi dấu để Rust dò ra đúng ảnh nằm trong .docx.
    convertImage: mammoth.images.imgElement(async (image) => {
      try {
        const bytes = new Uint8Array(await image.readAsArrayBuffer());
        return { src: `crc:${crc32(bytes).toString(16).padStart(8, '0')}-${bytes.length}` };
      } catch {
        // Ảnh chỉ có đường link tới file khác trên máy người viết: hiện khung trống.
        return { src: '' };
      }
    }),
  });
  return value;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** CRC-32 như zip dùng. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
