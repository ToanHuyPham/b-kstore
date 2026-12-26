/** Đọc .docx lúc thêm file: nạp file qua `bookdoc://`, đổi trong Web Worker rồi bỏ worker để trả lại bộ nhớ. */
import type { Converted } from '../ui/commands';
import { fetchRange } from './rangeFetch';
import type { WordReply } from './word.worker';

/** Đổi .docx ở `url`. File hỏng thì ném lỗi. */
export async function readWord(url: string): Promise<Converted> {
  const { bytes } = await fetchRange(url, 0, Number.MAX_SAFE_INTEGER);
  const worker = new Worker(new URL('./word.worker.ts', import.meta.url), { type: 'module' });
  try {
    const reply = await new Promise<WordReply>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WordReply>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage(bytes.buffer, [bytes.buffer]);
    });
    if ('error' in reply) throw new Error(reply.error);
    return { html: reply.html };
  } finally {
    worker.terminate();
  }
}
