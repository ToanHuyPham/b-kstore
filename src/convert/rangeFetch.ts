/**
 * Đọc từng đoạn File gốc qua protocol `bookdoc://` bằng header Range.
 * Rust trả mỗi lần tối đa 8 MiB, nên một đoạn lớn hơn được đọc thành nhiều lần rồi ghép lại.
 */

/** Đoạn byte `[begin, end)` của file, cùng độ dài cả file. */
export type Slice = { bytes: Uint8Array; total: number };

/** Đọc đoạn `[begin, end)`. `end` vượt cuối file thì đọc tới cuối file. */
export async function fetchRange(url: string, begin: number, end: number): Promise<Slice> {
  const parts: Uint8Array[] = [];
  let pos = begin;
  let total = Infinity;
  while (pos < Math.min(end, total)) {
    const res = await fetch(url, { headers: { Range: `bytes=${pos}-${end - 1}` }, cache: 'no-store' });
    if (res.status !== 206) throw await failure(res);
    const range = parseContentRange(res.headers.get('Content-Range'));
    if (!range || range.start !== pos) throw new Error(`Content-Range không khớp đoạn xin từ byte ${pos}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== range.end - range.start + 1) throw new Error('Nội dung trả về không khớp Content-Range');
    parts.push(bytes);
    pos = range.end + 1;
    total = range.total;
  }
  return { bytes: join(parts), total };
}

function parseContentRange(value: string | null): { start: number; end: number; total: number } | null {
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(value ?? '');
  return m ? { start: Number(m[1]), end: Number(m[2]), total: Number(m[3]) } : null;
}

/** Lỗi `{code, message, details}` mà Rust gửi kèm, hoặc lỗi chung nếu không đọc được. */
async function failure(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as { code?: string; message?: string };
    if (body.message) return new Error(`${body.code}: ${body.message}`);
  } catch {
    // Không phải JSON: dùng mã HTTP.
  }
  return new Error(`Đọc file lỗi, HTTP ${res.status}`);
}

function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
