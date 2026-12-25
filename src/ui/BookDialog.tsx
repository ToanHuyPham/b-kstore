import { useMemo, useRef, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import {
  bookCreate,
  bookSetCover,
  bookUpdate,
  coverPick,
  type BookDetail,
  type BookSummary,
  type TagSummary,
} from './commands';
import { Cover } from './Cover';
import { Dialog } from './Dialog';
import { Icon } from './icons';
import { charCount, cleanName, fold, MAX_DESCRIPTION, MAX_TAG_NAME, MAX_TAGS_PER_BOOK, MAX_TITLE, sameName } from './text';

type Props = {
  /** Không có là Tạo Sách, có là Sửa Sách này. */
  book?: BookDetail;
  /** Mọi Sách, để báo tên trùng. */
  books: BookSummary[];
  /** Mọi Nhãn, để gợi ý. */
  tags: TagSummary[];
  onClose: () => void;
  /** Đã tạo hoặc đã lưu. */
  onSaved: (book: BookDetail) => void;
  /** Ảnh bìa đổi ngay khi chọn, không chờ bấm Lưu. */
  onCoverChanged?: (book: BookDetail) => void;
};

/** Hộp Tạo Sách (US-05) và Sửa Sách (US-06, US-07). */
export function BookDialog({ book, books, tags, onClose, onSaved, onCoverChanged }: Props) {
  const editing = book !== undefined;
  const [title, setTitle] = useState(book?.title ?? '');
  const [description, setDescription] = useState(book?.description ?? '');
  const [chosen, setChosen] = useState<string[]>(book?.tags.map((t) => t.name) ?? []);
  const [current, setCurrent] = useState(book);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  // Chặn bấm hai lần trước khi React kịp vẽ lại nút tắt. Rust cũng nhận ra nhờ requestId.
  const sending = useRef(false);
  const requestId = useRef(crypto.randomUUID());

  const titleCount = charCount(cleanName(title));
  const descriptionCount = charCount(description.trim());
  const titleOk = titleCount >= 1 && titleCount <= MAX_TITLE;
  const descriptionOk = descriptionCount <= MAX_DESCRIPTION;
  const duplicate = titleOk && books.some((b) => b.id !== book?.id && sameName(b.title, title));

  async function save() {
    if (sending.current || !titleOk || !descriptionOk) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const input = { title, description, tags: chosen };
    try {
      const saved = editing ? await bookUpdate(book.id, input) : await bookCreate(requestId.current, input);
      onSaved(saved);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function changeCover(pick: boolean) {
    if (!current) return;
    setError(null);
    try {
      const path = pick ? await coverPick() : null;
      if (pick && !path) return;
      const updated = await bookSetCover(current.id, path);
      setCurrent(updated);
      onCoverChanged?.(updated);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  const preview = { id: current?.id ?? 0, title: cleanName(title) || 'Tên Sách', cover_hash: current?.cover_hash ?? null, cover_color: current?.cover_color ?? '#1F4E79' };

  return (
    <Dialog
      title={editing ? 'Sửa Sách' : 'Tạo Sách'}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="primary" disabled={busy || !titleOk || !descriptionOk} onClick={save}>
            {editing ? 'Lưu' : 'Tạo'}
          </button>
        </>
      }
    >
      <div className="bk-form">
        <div className="bk-preview">
          {editing ? <Cover book={preview} /> : <span className="cover placeholder" aria-hidden="true" />}
          {editing && (
            <div className="bk-cover-acts">
              <button type="button" className="small" onClick={() => changeCover(true)}>
                <Icon name="img" />
                Chọn ảnh bìa
              </button>
              {current?.cover_hash && (
                <button type="button" className="small" onClick={() => changeCover(false)}>
                  Bỏ ảnh bìa
                </button>
              )}
            </div>
          )}
        </div>
        <div className="bk-fields">
          {error && <Alert message={error.message} />}
          <div className="field">
            <label htmlFor="book-title">Tên Sách</label>
            <input
              id="book-title"
              value={title}
              placeholder="Ví dụ: Học Docker"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              aria-describedby="book-title-count"
            />
            <div className="field-foot">
              {duplicate ? <span className="hint warn">Đã có Sách tên này.</span> : <span />}
              <span id="book-title-count" className={`count${titleCount > MAX_TITLE ? ' over' : ''}`}>
                {titleCount}/{MAX_TITLE}
              </span>
            </div>
          </div>
          <div className="field">
            <label htmlFor="book-description">Mô tả</label>
            <textarea
              id="book-description"
              rows={2}
              value={description}
              placeholder="Một câu cho biết Sách này gom gì"
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className="field-foot">
              <span />
              <span className={`count${descriptionOk ? '' : ' over'}`}>
                {descriptionCount}/{MAX_DESCRIPTION}
              </span>
            </div>
          </div>
          <TagPicker tags={tags} chosen={chosen} onChange={setChosen} />
          {!editing && <p className="hint">Sách mới có sẵn một Mục tên "Nội dung". Đổi tên hay thêm Mục trong Sắp xếp Mục lục.</p>}
        </div>
      </div>
    </Dialog>
  );
}

type PickerProps = { tags: TagSummary[]; chosen: string[]; onChange: (names: string[]) => void };

/** Ô Nhãn: gợi ý Nhãn đã có, Enter để thêm Nhãn mới, tối đa 10 Nhãn (US-07). */
function TagPicker({ tags, chosen, onChange }: PickerProps) {
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const full = chosen.length >= MAX_TAGS_PER_BOOK;

  const suggestions = useMemo(() => {
    const q = fold(cleanName(draft));
    if (!q) return [];
    return tags.filter((t) => !chosen.some((c) => sameName(c, t.name)) && fold(t.name).includes(q)).slice(0, 8);
  }, [draft, tags, chosen]);

  function add(raw: string) {
    const name = cleanName(raw);
    const n = charCount(name);
    if (n < 1 || n > MAX_TAG_NAME) {
      setProblem(`Nhãn phải có từ 1 đến ${MAX_TAG_NAME} ký tự.`);
      return;
    }
    setProblem(null);
    setDraft('');
    if (chosen.some((c) => sameName(c, name))) return;
    // Không phân biệt hoa thường: đã có "Học" thì gõ "học" dùng lại Nhãn cũ.
    const existing = tags.find((t) => sameName(t.name, name));
    onChange([...chosen, existing?.name ?? name]);
  }

  return (
    <div className="field">
      <label htmlFor="book-tag">Nhãn</label>
      <div className="tag-box">
        {chosen.map((name) => (
          <span key={name} className="tag-chip">
            {name}
            <button
              type="button"
              aria-label={`Gỡ Nhãn ${name}`}
              onClick={() => onChange(chosen.filter((c) => c !== name))}
            >
              <Icon name="x" />
            </button>
          </span>
        ))}
        <input
          id="book-tag"
          value={draft}
          disabled={full}
          placeholder={full ? `Đủ ${MAX_TAGS_PER_BOOK} Nhãn` : 'Gõ rồi Enter'}
          autoComplete="off"
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              add(draft);
            }
          }}
        />
      </div>
      {suggestions.length > 0 && (
        <div className="tag-suggest" role="group" aria-label="Nhãn đã có">
          {suggestions.map((t) => (
            <button key={t.id} type="button" onClick={() => add(t.name)}>
              {t.name}
              <small>{t.book_count} Sách</small>
            </button>
          ))}
        </div>
      )}
      {problem && (
        <span className="hint warn" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}
