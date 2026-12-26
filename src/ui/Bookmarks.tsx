import { useEffect, useRef, useState } from 'react';
import type { Bookmark, Position } from './commands';
import { Icon } from './icons';

/** Ví dụ "12:05", "1:02:05". */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Chỗ của Bookmark bằng chữ. Trống với loại đọc theo chữ, vì ở đó đoạn chữ nói rõ hơn. */
export function placeOf({ page_no, time_ms }: Position, unit: string): string {
  if (page_no != null) return `${unit} ${page_no}`;
  return time_ms != null ? clock(time_ms) : '';
}

type Props = {
  list: Bookmark[];
  /** "Trang", "Slide", hay "Đúng bố cục, Trang" với Word có hai chế độ xem. */
  unit: string;
  /** Bookmark đang sửa ghi chú. */
  editing: number | null;
  onEdit: (id: number | null) => void;
  onNote: (id: number, note: string) => void;
  onOpen: (b: Bookmark) => void;
  onDelete: (id: number) => void;
  /** Vừa bấm Enter hay Esc trong ô ghi chú: đưa bàn phím về đâu. Không có thì về Bookmark đó. */
  onTyped?: () => void;
};

/** Danh sách Bookmark của một Tài liệu, từ đầu tới cuối (US-21). */
export function BookmarkList({ list, unit, editing, onEdit, onNote, onOpen, onDelete, onTyped }: Props) {
  const root = useRef<HTMLUListElement>(null);
  const before = useRef(editing);
  useEffect(() => {
    const [last] = [before.current, (before.current = editing)];
    // Ô ghi chú mất đi lúc đang được gõ. Bấm chuột ra chỗ khác thì chỗ đó đã có bàn phím.
    if (last === null || editing !== null || document.activeElement !== document.body) return;
    if (onTyped) onTyped();
    else root.current?.querySelector<HTMLElement>(`[data-id="${last}"] .mark`)?.focus();
  });
  if (list.length === 0) {
    return <p className="hint">Chưa có Bookmark. Bấm Ctrl + B để đánh dấu chỗ đang xem.</p>;
  }
  return (
    <ul className="marks" ref={root}>
      {list.map((b) => {
        const place = placeOf(b.position, unit);
        const name = b.note || b.quote || place || 'Đầu Tài liệu';
        return (
          <li key={b.id} data-id={b.id}>
            {editing === b.id ? (
              <NoteBox
                note={b.note}
                hint={place || b.quote}
                onDone={(note) => {
                  onEdit(null);
                  if (note !== null && note !== b.note) onNote(b.id, note);
                }}
              />
            ) : (
              <>
                <button type="button" className="mark" onClick={() => onOpen(b)}>
                  <span>{name}</span>
                  {name !== place && place && <small>{place}</small>}
                  {b.is_lost && <small className="lost">Không còn đúng vị trí</small>}
                </button>
                <button type="button" className="ib" aria-label={`Sửa ghi chú: ${name}`} title="Sửa ghi chú" onClick={() => onEdit(b.id)}>
                  <Icon name="pen" />
                </button>
                <button type="button" className="ib" aria-label={`Xóa Bookmark: ${name}`} title="Xóa Bookmark" onClick={() => onDelete(b.id)}>
                  <Icon name="trash" />
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Ô ghi chú: Enter hay bấm ra ngoài là lưu, Esc là thôi (`null`). */
function NoteBox({ note, hint, onDone }: { note: string; hint: string; onDone: (note: string | null) => void }) {
  const [text, setText] = useState(note);
  const box = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  useEffect(() => box.current?.focus(), []);
  return (
    <label className="mark-note">
      <input
        ref={box}
        type="text"
        value={text}
        maxLength={200}
        aria-label="Ghi chú của Bookmark"
        placeholder="Ghi chú, không bắt buộc"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => finish(text)}
        onKeyDown={(e) => {
          // Gõ tiếng Việt: Enter lúc bộ gõ còn đang ghép chữ là của bộ gõ.
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') finish(text);
          if (e.key === 'Escape') {
            // Trong hộp thoại, Esc này chỉ đóng ô ghi chú.
            e.stopPropagation();
            finish(null);
          }
        }}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}
