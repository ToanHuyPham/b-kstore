/** Web Worker đổi .docx, để file lớn không làm đứng giao diện. Nhận cả file, trả `{ html }` hoặc `{ error }`. */
import { wordHtml } from './wordHtml';

export type WordReply = { html: string } | { error: string };

const scope = self as unknown as { onmessage: ((e: MessageEvent<ArrayBuffer>) => void) | null; postMessage: (reply: WordReply) => void };

scope.onmessage = (e) => {
  wordHtml({ arrayBuffer: e.data }).then(
    (html) => scope.postMessage({ html }),
    (error: unknown) => scope.postMessage({ error: String(error) }),
  );
};
