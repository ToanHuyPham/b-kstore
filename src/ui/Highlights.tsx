import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { placeOf } from './Bookmarks';
import { bookHighlights, type DocumentHighlights, type Highlight, type HighlightColor } from './commands';
import { Icon } from './icons';
import type { Area } from './read/passages';

export const COLOR_LABEL: Record<HighlightColor, string> = { yellow: 'Vàng', green: 'Xanh lá', blue: 'Xanh dương', pink: 'Hồng' };
const COLORS = Object.keys(COLOR_LABEL) as HighlightColor[];

type ColorProps = { value: HighlightColor | null; onPick: (c: HighlightColor) => void };

function Colors({ value, onPick }: ColorProps) {
  return (
    <span className="hl-colors" role="group" aria-label="Màu tô">
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          className={`hl-dot ${c}`}
          aria-label={`Tô ${COLOR_LABEL[c].toLowerCase()}`}
          title={COLOR_LABEL[c]}
          aria-pressed={value === c}
          onClick={() => onPick(c)}
        />
      ))}
    </span>
  );
}

type PopupProps = {
  /** Đoạn chữ mà hộp này nói tới. */
  area: Area;
  /** Đoạn tô đang chọn. `null` là chữ vừa bôi đen, chưa tô. */
  highlight: Highlight | null;
  /** Mở ra để gõ ghi chú luôn. */
  noting: boolean;
  onColor: (c: HighlightColor) => void;
  /** Bấm Ghi chú khi chưa tô: tô rồi mở ô ghi chú. */
  onNoting: () => void;
  onNote: (id: number, note: string) => void;
  onDelete: (id: number) => void;
  onClose: () => void;
};

/** Hộp nhỏ cạnh chữ vừa bôi đen hay Đoạn tô vừa bấm (US-48): chọn màu, ghi chú, bỏ tô. */
export function HighlightPopup({ area, highlight, noting, onColor, onNoting, onNote, onDelete, onClose }: PopupProps) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!;
    const fit = (x: number, max: number) => Math.max(8, Math.min(x, max - 8));
    const above = area.top - h - 8;
    const below = area.bottom + 8;
    setAt({
      left: fit((area.left + area.right - w) / 2, window.innerWidth - w),
      top: fit(above >= 60 ? above : below, window.innerHeight - h),
    });
  }, [area, highlight === null]);
  // Bấm ra ngoài thì đóng. Bấm trong Khung đọc thì cửa sổ này không biết, `onTouched` lo phần đó.
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && latest.current();
    window.addEventListener('pointerdown', down);
    return () => window.removeEventListener('pointerdown', down);
  }, []);
  return (
    <div
      ref={box}
      className="hl-popup"
      role="group"
      aria-label={highlight ? 'Đoạn tô' : 'Tô chữ vừa chọn'}
      style={at}
      // Bấm vào hộp thì chữ vẫn được bôi đen.
      onMouseDown={(e) => (e.target as Element).closest('textarea') === null && e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="hl-row">
        <Colors value={highlight?.color ?? null} onPick={onColor} />
        {highlight ? (
          <button type="button" className="ib" aria-label="Bỏ tô" title="Bỏ tô" onClick={() => onDelete(highlight.id)}>
            <Icon name="trash" />
          </button>
        ) : (
          <button type="button" className="hl-say" onClick={onNoting}>
            <Icon name="pen" />
            Ghi chú
          </button>
        )}
      </div>
      {highlight && <NoteArea key={highlight.id} highlight={highlight} focus={noting} onNote={onNote} />}
    </div>
  );
}

/** Ô ghi chú: rời khỏi ô hay đóng hộp là lưu. */
function NoteArea({ highlight, focus, onNote }: { highlight: Highlight; focus: boolean; onNote: (id: number, note: string) => void }) {
  const [text, setText] = useState(highlight.note);
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef({ text, saved: highlight.note, onNote });
  latest.current = { ...latest.current, text, onNote };
  const save = () => {
    const l = latest.current;
    if (l.text.trim() === l.saved.trim()) return;
    l.saved = l.text;
    l.onNote(highlight.id, l.text);
  };
  useEffect(() => {
    if (focus) box.current?.focus();
    return save;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <textarea
      ref={box}
      rows={3}
      maxLength={2000}
      aria-label="Ghi chú của Đoạn tô"
      placeholder="Ghi chú, không bắt buộc"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
    />
  );
}

type ListProps = {
  list: Highlight[];
  /** "Trang", "Slide"… như danh sách Bookmark. */
  unit: string;
  onOpen: (h: Highlight) => void;
  onDelete?: (id: number) => void;
};

/** Danh sách Đoạn tô của một Tài liệu, từ đầu tới cuối. */
export function HighlightList({ list, unit, onOpen, onDelete }: ListProps) {
  return (
    <ul className="marks hl-list">
      {list.map((h) => {
        const place = placeOf(h.position, unit);
        return (
          <li key={h.id}>
            <button type="button" className={`mark hl ${h.color}`} onClick={() => onOpen(h)}>
              <span>{h.quote}</span>
              {h.note && <em>{h.note}</em>}
              {place && <small>{place}</small>}
              {h.is_lost && <small className="lost">Không còn đúng vị trí</small>}
            </button>
            {onDelete && (
              <button type="button" className="ib" aria-label={`Bỏ tô: ${h.quote.slice(0, 60)}`} title="Bỏ tô" onClick={() => onDelete(h.id)}>
                <Icon name="trash" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const unitOf = (kind: DocumentHighlights['kind']) => (kind === 'slide' ? 'Slide' : kind === 'word' ? 'Đúng bố cục, Trang' : 'Trang');

/** Các Đoạn tô đang hiện dưới dạng Markdown, để dán vào Bài viết hay chỗ khác. */
export function asMarkdown(docs: DocumentHighlights[]): string {
  return docs
    .map((d) => [`## ${d.title}`, ...d.highlights.flatMap((h) => [`> ${h.quote}`, ...(h.note ? [h.note] : [])])].join('\n\n'))
    .join('\n\n');
}

type PageProps = { bookId: number; title: string; onOpen: (documentId: number, highlightId: number) => void };

/** Mọi Đoạn tô trong một Sách, theo thứ tự Mục lục, để ôn lại (US-48). */
export function HighlightsPage({ bookId, title, onOpen }: PageProps) {
  const [docs, setDocs] = useState<DocumentHighlights[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [color, setColor] = useState<HighlightColor | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    bookHighlights(bookId).then(
      (d) => alive && setDocs(d),
      (e: ApiError) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [bookId]);

  const used = COLORS.filter((c) => docs?.some((d) => d.highlights.some((h) => h.color === c)));
  const shown = (docs ?? [])
    .map((d) => ({ ...d, highlights: d.highlights.filter((h) => color === null || h.color === color) }))
    .filter((d) => d.highlights.length > 0);
  const count = shown.reduce((n, d) => n + d.highlights.length, 0);

  async function copy() {
    try {
      await navigator.clipboard.writeText(asMarkdown(shown));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Không chép được. Hãy thử lại.');
    }
  }

  return (
    <>
      <h1 className="page-title">Đoạn tô</h1>
      {error && <Alert message={error} />}
      {docs?.length === 0 && (
        <p className="lead">Sách {title} chưa có Đoạn tô nào. Lúc đọc, hãy bôi đen một đoạn chữ rồi chọn màu.</p>
      )}
      {count > 0 && (
        <div className="books-head hl-head">
          <h2>{count} đoạn</h2>
          <nav className="chips" aria-label="Lọc theo màu">
            <button type="button" aria-pressed={color === null} onClick={() => setColor(null)}>
              Tất cả
            </button>
            {used.map((c) => (
              <button key={c} type="button" aria-pressed={color === c} onClick={() => setColor(color === c ? null : c)}>
                <i className={`hl-dot ${c}`} aria-hidden="true" />
                {COLOR_LABEL[c]}
              </button>
            ))}
          </nav>
          <button type="button" title="Chép các đoạn đang hiện kèm ghi chú, để dán vào Bài viết" onClick={() => void copy()}>
            <Icon name="dup" />
            {copied ? 'Đã chép' : 'Chép tất cả'}
          </button>
        </div>
      )}
      {shown.map((d) => (
        <section key={d.document_id} className="part" aria-label={d.title}>
          <h2>
            {d.title}
            <small>{d.section_title}</small>
          </h2>
          <HighlightList list={d.highlights} unit={unitOf(d.kind)} onOpen={(h) => onOpen(d.document_id, h.id)} />
        </section>
      ))}
    </>
  );
}
