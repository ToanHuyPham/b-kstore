import { useEffect, useRef, type ReactNode } from 'react';
import type { ApiError } from './api';
import { pictureUrl } from './bookdoc';
import { pictureAdd, pictureAddFile } from './commands';
import { Icon } from './icons';
import { onFileDrop } from './windowEvents';

type Point = { x: number; y: number };

/** Nơi nhận ảnh vừa dán. `at` là chỗ đặt giữa ảnh, theo cửa sổ. */
export type PictureTarget = { addPicture(hash: string, width: number, height: number, at: Point): void };

type Options = {
  target: { readonly current: PictureTarget | null };
  scroller: { readonly current: HTMLElement | null };
  enabled: boolean;
  /** Nhận file kéo từ File Explorer. Màn hình Viết tự nhận, vì ảnh thả vào giữa chữ thì nằm trong bài. */
  drops: boolean;
  /** Sắp dán ảnh: cất bút để còn kéo được ảnh. */
  onStart: () => void;
  onNotice: (message: string) => void;
};

/** Dán ảnh lên Tài liệu (US-54): nút Dán ảnh trong thanh bút, Ctrl + V, và kéo file ảnh vào đúng chỗ. */
export function usePictures(options: Options): {
  button: ReactNode;
  add: (items: (File | string)[], at?: Point) => Promise<void>;
  /** Nghe thêm trong Khung đọc, vì event ở đó không ra tới cửa sổ của app. */
  listen: (inner: Document) => void;
} {
  const latest = useRef(options);
  latest.current = options;
  /** Giữ lại tới khi chọn xong, không thì trình duyệt có thể dọn mất. */
  const picker = useRef<HTMLInputElement | null>(null);
  /** Chỗ con trỏ, để Ctrl + V dán vào đúng đó. */
  const pointer = useRef<Point | null>(null);
  const { enabled, drops } = options;

  async function add(items: (File | string)[], at?: Point) {
    latest.current.onStart();
    const from = at ?? middle();
    for (const [i, item] of items.entries()) {
      try {
        const hash = typeof item === 'string' ? await pictureAddFile(item) : await pictureAdd(item);
        const { width, height } = await sizeOf(pictureUrl(hash));
        latest.current.target.current?.addPicture(hash, width, height, { x: from.x + i * 24, y: from.y + i * 24 });
      } catch (e) {
        const name = typeof item === 'string' ? item.split(/[\\/]/).pop() : item.name;
        latest.current.onNotice(`Không dán được ${name}. ${(e as ApiError).message}`);
      }
    }
  }
  function pick() {
    const input = document.createElement('input');
    picker.current = input;
    input.type = 'file';
    input.accept = '.png,.jpg,.jpeg,.webp,.gif,.svg';
    input.multiple = true;
    input.onchange = () => void add([...(input.files ?? [])]);
    input.click();
  }
  function inside({ x, y }: Point): boolean {
    const r = latest.current.scroller.current?.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function middle(): Point {
    const r = latest.current.scroller.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function paste(e: ClipboardEvent) {
    if (!latest.current.enabled || busy() || (e.target as Element | null)?.closest?.('input, textarea, [contenteditable=true]')) return;
    const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    e.preventDefault();
    void add(images, pointer.current && inside(pointer.current) ? pointer.current : undefined);
  }
  const acts = useRef({ add, inside, paste });
  acts.current = { add, inside, paste };

  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => acts.current.paste(e);
    const onMove = (e: PointerEvent) => (pointer.current = { x: e.clientX, y: e.clientY });
    window.addEventListener('paste', onPaste);
    window.addEventListener('pointermove', onMove);
    const stop = drops
      ? onFileDrop((e) => {
          if (e.type === 'drop' && !busy() && acts.current.inside(e)) void acts.current.add(e.paths, { x: e.x, y: e.y });
        })
      : null;
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('pointermove', onMove);
      stop?.();
    };
  }, [enabled, drops]);

  return {
    add,
    listen: (inner) => {
      inner.addEventListener('paste', (e) => acts.current.paste(e));
      inner.addEventListener('pointermove', (e) => {
        const r = inner.defaultView?.frameElement?.getBoundingClientRect();
        if (r) pointer.current = { x: r.left + e.clientX, y: r.top + e.clientY };
      });
    },
    button: (
      <button type="button" className="ib" aria-label="Dán ảnh" title="Dán ảnh vào chỗ trống. Kéo thả file ảnh vào đúng chỗ, hay Ctrl + V, cũng được" onClick={pick}>
        <Icon name="sticker" />
      </button>
    ),
  };
}

/** Đang mở hộp thoại thì ảnh không phải cho Tài liệu ở dưới. */
const busy = () => document.querySelector('[role="dialog"]') !== null;

/** Cỡ thật của ảnh. SVG có thể không ghi cỡ. */
async function sizeOf(url: string): Promise<{ width: number; height: number }> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error('Ảnh này hỏng, không hiện được.');
  }
  return { width: image.naturalWidth || 300, height: image.naturalHeight || 200 };
}
