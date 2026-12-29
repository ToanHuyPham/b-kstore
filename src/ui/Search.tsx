import { useEffect, useRef, useState } from 'react';
import type { ApiError } from './api';
import { kindLabel } from './BookPage';
import { search, type BookSummary, type Found } from './commands';
import { Icon } from './icons';
import { charCount, cleanName } from './text';

const MIN_QUERY = 2;
/** Chờ ngừng gõ bấy lâu rồi mới tìm. */
const WAIT_MS = 120;
/** Chưa gõ gì thì gợi ý bấy nhiêu Sách đọc gần đây. */
const RECENT_BOOKS = 6;

type Props = {
  /** Từ khóa của lần tìm trước. */
  start: string;
  /** Mọi Sách trong Thư viện. */
  books: BookSummary[];
  onQuery: (q: string) => void;
  onOpen: (found: Found, q: string) => void;
  onClose: () => void;
};

type Shown = { q: string; results: Found[]; next: number | null };

/** Hộp Tìm trong Thư viện (US-24), mở bằng Ctrl + K. Gõ tới đâu ra kết quả tới đó. Chưa gõ gì thì có Sách đọc gần đây để nhảy sang nhanh. */
export function Search({ start, books, onQuery, onOpen, onClose }: Props) {
  const [q, setQ] = useState(start);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  const wanted = cleanName(q);
  const enough = charCount(wanted) >= MIN_QUERY;

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    if (!enough) {
      setShown(null);
      setError(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      search(wanted, null).then(
        ({ results, next_cursor }) => {
          if (!alive) return;
          setShown({ q: wanted, results, next: next_cursor });
          setActive(0);
          setError(null);
          if (list.current) list.current.scrollTop = 0;
        },
        (e: ApiError) => alive && setError(e.message),
      );
    }, WAIT_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [wanted, enough]);

  const recent = wanted === '';
  const results = recent ? recentBooks(books) : (shown?.results ?? []);

  async function more() {
    if (!shown || shown.next === null || loading.current) return;
    loading.current = true;
    try {
      const { results, next_cursor } = await search(shown.q, shown.next);
      // Đã gõ từ khác trong lúc chờ thì bỏ.
      setShown((s) => (s === shown ? { ...s, results: [...s.results, ...results], next: next_cursor } : s));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      loading.current = false;
    }
  }

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const open = (f: Found | undefined) => f && onOpen(f, recent ? '' : (shown?.q ?? ''));

  return (
    <div className="overlay find-over" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dlg find-dlg"
        role="dialog"
        aria-modal="true"
        aria-label="Tìm trong Thư viện"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = active + (e.key === 'ArrowDown' ? 1 : -1);
            if (next >= results.length - 1) void more();
            setActive(Math.max(0, Math.min(results.length - 1, next)));
          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            // Kết quả của từ khóa cũ thì chưa mở.
            if (recent || shown?.q === wanted) open(results[active]);
          }
        }}
      >
        <div className="find-box">
          <Icon name="search" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Từ khóa"
            aria-expanded={results.length > 0}
            aria-controls="find-list"
            aria-activedescendant={results.length ? `find-${active}` : undefined}
            placeholder="Tìm tên hoặc nội dung, gõ không dấu cũng được"
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
              onQuery(e.target.value);
            }}
          />
          <button type="button" className="ib" aria-label="Đóng" title="Esc" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {error && (
          <p className="find-note" role="alert">
            {error}
          </p>
        )}
        {!error && !enough && <p className="find-note">{recent && results.length ? 'Sách đọc gần đây' : 'Gõ từ 2 ký tự. Đặt trong ngoặc kép để tìm đúng cụm.'}</p>}
        {!error && enough && shown && results.length === 0 && (
          <p className="find-note" role="status">
            Không tìm thấy "{shown.q}".
          </p>
        )}
        {!error && results.length > 0 && (
          <div
            className="find-list"
            id="find-list"
            role="listbox"
            aria-label={recent ? 'Sách đọc gần đây' : 'Kết quả'}
            ref={list}
            onScroll={(e) => {
              const box = e.currentTarget;
              if (box.scrollTop + box.clientHeight > box.scrollHeight - 300) void more();
            }}
          >
            {results.map((f, i) => (
              <div
                key={`${f.type}-${f.document_id ?? f.section_id ?? f.book_id}`}
                id={`find-${i}`}
                role="option"
                aria-selected={i === active}
                className="find-row"
                // Giữ bàn phím ở ô từ khóa.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => open(f)}
              >
                <b>{f.title}</b>
                <span className="m">{f.type === 'book' ? 'Sách' : f.type === 'section' ? 'Mục' : kindLabel({ kind: f.kind, page_count: null })}</span>
                {f.place && <small>{[f.place, partOf(f)].filter(Boolean).join(' · ')}</small>}
                {f.snippet.length > 0 && (
                  <p>{f.snippet.map(([text, hit], n) => (hit ? <mark key={n}>{text}</mark> : <span key={n}>{text}</span>))}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Các Sách đọc gần đây nhất, dạng một kết quả tìm kiếm. */
function recentBooks(books: BookSummary[]): Found[] {
  return books
    .filter((b) => b.last_read_at)
    .sort((a, b) => b.last_read_at!.localeCompare(a.last_read_at!))
    .slice(0, RECENT_BOOKS)
    .map((b) => ({ type: 'book', book_id: b.id, section_id: null, document_id: null, kind: null, title: b.title, place: '', page_no: null, sheet: null, row: null, char_offset: null, snippet: [] }));
}

/** Số Trang, số slide hoặc tên sheet. */
function partOf(f: Found): string {
  if (f.page_no === null) return '';
  if (f.kind === 'sheet') return f.sheet ? `Sheet ${f.sheet}` : '';
  return `${f.kind === 'slide' ? 'Slide' : 'Trang'} ${f.page_no}`;
}
