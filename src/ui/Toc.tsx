import { memo, useEffect, useRef, useState } from 'react';

export type Heading = { text: string; level: number; go: () => void };

/**
 * Phần đang đọc, -1 khi không biết. Đổi liên tục lúc cuộn nên không nằm trong state của màn hình Đọc:
 * mỗi lần đổi chỉ dựng lại mục lục, không dựng lại cả bài.
 */
export class ReadingPart {
  at = -1;
  onChange: ((at: number) => void) | null = null;

  set(at: number) {
    if (at === this.at) return;
    this.at = at;
    this.onChange?.(at);
  }
}

/** Mục lục trong bài ở cột phải. Phần đang đọc sáng lên và luôn nằm trong khung. */
export const Toc = memo(function Toc({ list, part }: { list: Heading[]; part: ReadingPart }) {
  const [here, setHere] = useState(part.at);
  useEffect(() => {
    setHere(part.at);
    part.onChange = setHere;
    return () => {
      part.onChange = null;
    };
  }, [part]);
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const [ul, li] = [box.current, box.current?.children[here] as HTMLElement | undefined];
    if (!ul || !li) return;
    // Không dùng scrollIntoView: nó kéo cả cột phải đi, trong khi người dùng có thể đang xem phần khác của cột.
    const [u, l] = [ul.getBoundingClientRect(), li.getBoundingClientRect()];
    if (l.top < u.top) ul.scrollTop += l.top - u.top;
    else if (l.bottom > u.bottom) ul.scrollTop += l.bottom - u.bottom;
  }, [here]);
  // Bài chỉ có đầu đề cấp 2 thì không thụt cả danh sách vào.
  const top = Math.min(...list.map((h) => h.level));
  return (
    <ul className="toc" ref={box}>
      {list.map((h, i) => (
        <li key={i} style={{ paddingLeft: (h.level - top) * 12 }}>
          <button type="button" aria-current={i === here ? 'location' : undefined} onClick={h.go}>
            {h.text}
          </button>
        </li>
      ))}
    </ul>
  );
});
