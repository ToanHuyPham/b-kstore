// @vitest-environment node
import { describe, expect, it } from 'vitest';
import sampleUrl from '../../src-tauri/mau/mau.docx?url&inline';
import { crc32, wordHtml } from './wordHtml';

/** File do Word thật tạo, xem scripts/tao-mau-word.ps1. */
const sample = async () => new Uint8Array(await (await fetch(sampleUrl)).arrayBuffer());
/** Ngoài trình duyệt, mammoth.js nhận `buffer` thay cho `arrayBuffer`. */
const convert = (buffer: Uint8Array) => wordHtml({ buffer } as unknown as Parameters<typeof wordHtml>[0]);

describe('wordHtml', () => {
  it('giữ tiêu đề, đậm, nghiêng, danh sách, bảng, link; ảnh chỉ ghi dấu, không chép vào HTML (US-16)', async () => {
    const html = await convert(await sample());
    for (const part of ['<h1>', '<h2>', '<strong>', '<em>', '<ul>', '<ol>', '<table>', 'href="https://example.com/a"']) {
      expect(html).toContain(part);
    }
    expect(html.match(/<img[^>]*>/g)).toEqual([expect.stringMatching(/src="crc:[0-9a-f]{8}-\d+"/)]);
    expect(html).not.toContain('data:');
  });

  it('file hỏng thì ném lỗi', async () => {
    await expect(convert(new TextEncoder().encode('không phải zip'))).rejects.toThrow();
  });

  it('CRC-32 giống zip', () => {
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });
});
