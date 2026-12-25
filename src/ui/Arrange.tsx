import { useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import {
  sectionCreate,
  sectionDelete,
  sectionRename,
  sectionsReorder,
  type BookDetail,
  type Section,
} from './commands';
import { ConfirmDialog } from './Dialog';
import { Icon } from './icons';
import { charCount, cleanName, MAX_TITLE } from './text';

type Props = { book: BookDetail; onChanged: (book: BookDetail) => void; onDone: () => void };

/**
 * Sắp xếp Mục lục (US-08): đổi tên Mục tại chỗ, kéo thả hoặc bấm Lên, Xuống để đổi thứ tự,
 * thêm Mục vào cuối, xóa Mục. Sách luôn còn ít nhất một Mục.
 */
export function Arrange({ book, onChanged, onDone }: Props) {
  const [error, setError] = useState<ApiError | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Section | null>(null);
  const [busy, setBusy] = useState(false);
  // Vẽ lại các ô tên sau mỗi lần ghi: đổi tên không được thì ô hiện lại tên đang lưu.
  const [generation, setGeneration] = useState(0);
  const sections = book.sections;
  const only = sections.length === 1;

  async function apply(action: () => Promise<BookDetail>) {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
      return true;
    } catch (e) {
      setError(e as ApiError);
      return false;
    } finally {
      setGeneration((g) => g + 1);
      setBusy(false);
    }
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= sections.length) return;
    const ids = sections.map((s) => s.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    void apply(() => sectionsReorder(book.id, ids));
  }

  function rename(section: Section, title: string) {
    if (cleanName(title) === section.title) return;
    void apply(() => sectionRename(section.id, title));
  }

  async function add() {
    if (await apply(() => sectionCreate(book.id, newTitle))) setNewTitle('');
  }

  const newCount = charCount(cleanName(newTitle));

  return (
    <>
      <div className="arr-head">
        <div>
          <h1 className="page-title">Sắp xếp Mục lục</h1>
          <p className="lead">Kéo chấm bên trái để đổi thứ tự, hoặc bấm Lên, Xuống. Sửa tên Mục ngay tại chỗ.</p>
        </div>
        <button type="button" className="primary" onClick={onDone}>
          Xong
        </button>
      </div>
      {error && <Alert message={error.message} />}
      <ol className="arr-list" aria-label="Các Mục">
        {sections.map((s, i) => (
          <li
            key={`${s.id}:${generation}`}
            className={`arr-sec${dragging === i ? ' lift' : ''}${over === i && dragging !== i ? ' over' : ''}`}
            draggable
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer?.setData('text/plain', String(s.id));
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging !== null) move(dragging, i);
              setDragging(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
          >
            <span className="grip" title="Kéo để đổi thứ tự" aria-hidden="true">
              <Icon name="grip" />
            </span>
            <input
              className="inline h"
              defaultValue={s.title}
              aria-label={`Tên Mục ${i + 1}`}
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              onBlur={(e) => rename(s, e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <small>{s.documents.length ? `${s.documents.length} Tài liệu` : 'Chưa có Tài liệu'}</small>
            <button
              type="button"
              className="ib"
              aria-label={`Đưa Mục ${s.title} lên`}
              title="Lên"
              disabled={busy || i === 0}
              onClick={() => move(i, i - 1)}
            >
              <Icon name="up" />
            </button>
            <button
              type="button"
              className="ib"
              aria-label={`Đưa Mục ${s.title} xuống`}
              title="Xuống"
              disabled={busy || i === sections.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <Icon name="down" />
            </button>
            <button
              type="button"
              className="ib"
              aria-label={`Xóa Mục ${s.title}`}
              title={only ? 'Sách phải còn ít nhất một Mục' : 'Xóa Mục'}
              disabled={busy || only}
              onClick={() => setDeleting(s)}
            >
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ol>
      <form
        className="arr-add"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          value={newTitle}
          placeholder="Tên Mục mới"
          aria-label="Tên Mục mới"
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <button type="submit" disabled={busy || newCount < 1 || newCount > MAX_TITLE}>
          <Icon name="plus" />
          Thêm Mục
        </button>
      </form>
      {deleting && (
        <ConfirmDialog
          title={`Xóa Mục ${deleting.title}?`}
          message={
            deleting.documents.length
              ? `Mục và ${deleting.documents.length} Tài liệu vào Thùng rác, khôi phục được trong 30 ngày.`
              : 'Mục vào Thùng rác, khôi phục được trong 30 ngày.'
          }
          action="Xóa"
          busy={busy}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await apply(() => sectionDelete(deleting.id));
            setDeleting(null);
          }}
        />
      )}
    </>
  );
}
