import { useRef, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import {
  bookGet,
  documentRename,
  documentsDelete,
  documentsMove,
  sectionCreate,
  sectionDelete,
  sectionRename,
  sectionsReorder,
  type BookDetail,
  type DocumentItem,
  type Section,
} from './commands';
import { ConfirmDialog } from './Dialog';
import { Glide } from './Glide';
import { Icon } from './icons';
import { MoveDialog } from './MoveDialog';
import { charCount, cleanName, MAX_TITLE } from './text';
import { useDrag } from './useDrag';

type Props = {
  book: BookDetail;
  onChanged: (book: BookDetail) => void;
  /** Vừa chuyển vào Thùng rác. `trashId` để hoàn tác ngay. */
  onTrashed: (message: string, trashId: number) => void;
  onDone: () => void;
};

type Dragged = { kind: 'section'; id: number } | { kind: 'documents'; ids: number[] };
/** Thả Mục vào chỗ của Mục `section`; thả Tài liệu vào Mục `section`, trước Tài liệu `before` hoặc ở cuối. */
type Target = { section: number; before: number | null };

const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ') || undefined;

/**
 * Sắp xếp Mục lục (US-08, US-25, US-26): đổi tên Mục và Tài liệu tại chỗ; kéo thả hoặc bấm Lên, Xuống để đổi thứ tự;
 * kéo Tài liệu sang Mục khác, hoặc chọn nhiều Tài liệu rồi Chuyển tới; thêm và xóa Mục. Sách luôn còn ít nhất một Mục.
 */
export function Arrange({ book, onChanged, onTrashed, onDone }: Props) {
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [deleting, setDeleting] = useState<Section | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  // Vẽ lại các ô tên sau mỗi lần ghi: đổi tên không được thì ô hiện lại tên đang lưu.
  const [generation, setGeneration] = useState(0);
  const sections = book.sections;
  const only = sections.length === 1;
  const documents = sections.flatMap((s) => s.documents);
  /** Theo thứ tự Mục lục, không phải thứ tự bấm chọn. */
  const chosenIds = documents.filter((d) => chosen.has(d.id)).map((d) => d.id);

  /** Ghi lần lượt: gõ tên xong bấm ngay nút khác thì cả hai việc đều được làm. */
  function apply(action: () => Promise<BookDetail>): Promise<boolean> {
    const run = async () => {
      setBusy(true);
      setError(null);
      setNotice(null);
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
    };
    const done = last.current.then(run);
    last.current = done;
    return done;
  }

  function moveSection(from: number, to: number) {
    if (from === to || to < 0 || to >= sections.length) return;
    const ids = sections.map((s) => s.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    void apply(() => sectionsReorder(book.id, ids));
  }

  const moveDocuments = (ids: number[], sectionId: number, before: number | null) =>
    apply(async () => {
      await documentsMove(ids, sectionId, before);
      return bookGet(book.id);
    });

  async function trash(message: string, remove: () => Promise<number>): Promise<boolean> {
    let trashId = 0;
    const done = await apply(async () => {
      trashId = await remove();
      return bookGet(book.id);
    });
    if (done) onTrashed(message, trashId);
    return done;
  }

  /** Xóa Tài liệu thì làm ngay, không hỏi, vì hoàn tác được. */
  async function trashDocuments(ids: number[]) {
    const message = ids.length > 1 ? `Đã chuyển ${ids.length} Tài liệu vào Thùng rác.` : 'Đã chuyển vào Thùng rác.';
    if (await trash(message, () => documentsDelete(ids))) setChosen(new Set([...chosen].filter((id) => !ids.includes(id))));
  }

  const { drag, start } = useDrag<Dragged, Target>(
    (x, y, item) => {
      const el = document.elementFromPoint(x, y);
      const section = sections.find((s) => s.id === Number(el?.closest<HTMLElement>('[data-arr-section]')?.dataset.arrSection));
      if (!section) return null;
      if (item.kind === 'section') return { section: section.id, before: null };
      const row = el!.closest<HTMLElement>('[data-arr-document]');
      // Thả lên tên Mục thì đứng đầu Mục, thả dưới dòng cuối thì đứng cuối.
      if (!row) return { section: section.id, before: el!.closest('.arr-head-row') ? (section.documents[0]?.id ?? null) : null };
      const at = section.documents.findIndex((d) => d.id === Number(row.dataset.arrDocument));
      const r = row.getBoundingClientRect();
      return { section: section.id, before: section.documents[y < r.top + r.height / 2 ? at : at + 1]?.id ?? null };
    },
    (item, to) => {
      if (item.kind === 'section') {
        const index = (id: number) => sections.findIndex((s) => s.id === id);
        return moveSection(index(item.id), index(to.section));
      }
      const list = sections.find((s) => s.id === to.section)!.documents.map((d) => d.id);
      const at = to.before === null ? list.length : list.indexOf(to.before);
      const stay = (id: number) => !item.ids.includes(id);
      const next = [...list.slice(0, at).filter(stay), ...item.ids, ...list.slice(at).filter(stay)];
      // Thả lại đúng chỗ cũ thì thôi.
      if (String(next) !== String(list)) void moveDocuments(item.ids, to.section, to.before);
    },
  );
  const dragged = drag?.item;
  const lifted = (id: number) => dragged?.kind === 'documents' && dragged.ids.includes(id);
  /** Chỗ sẽ thả Tài liệu. */
  const over = dragged?.kind === 'documents' ? drag!.target : null;
  const dragLabel = () => {
    if (!dragged) return null;
    if (dragged.kind === 'section') return sections.find((s) => s.id === dragged.id)?.title;
    return dragged.ids.length > 1 ? `${dragged.ids.length} Tài liệu` : documents.find((d) => d.id === dragged.ids[0])?.title;
  };

  const rename = (now: string, typed: string, write: () => Promise<BookDetail>) => {
    if (cleanName(typed) !== now) void apply(write);
  };

  async function add() {
    if (await apply(() => sectionCreate(book.id, newTitle))) setNewTitle('');
  }

  const toggle = (id: number) =>
    setChosen((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const newCount = charCount(cleanName(newTitle));
  const nameBox = (label: string, value: string, className: string, write: (title: string) => Promise<BookDetail>) => (
    <input
      key={generation}
      className={className}
      defaultValue={value}
      title={value}
      aria-label={label}
      onBlur={(e) => rename(value, e.target.value, () => write(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = value;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
  const upDown = (what: string, first: boolean, final: boolean, go: (by: -1 | 1) => void) => (
    <>
      <button type="button" className="ib" aria-label={`Đưa ${what} lên`} title="Lên" disabled={first} onClick={() => go(-1)}>
        <Icon name="up" />
      </button>
      <button type="button" className="ib" aria-label={`Đưa ${what} xuống`} title="Xuống" disabled={final} onClick={() => go(1)}>
        <Icon name="down" />
      </button>
    </>
  );

  const documentRow = (s: Section, d: DocumentItem, n: number) => (
    <li key={d.id} data-arr-document={d.id} className={classes(lifted(d.id) && 'lift', over?.before === d.id && 'before', chosen.has(d.id) && 'on')}>
      <span
        className="grip"
        title="Kéo để đổi thứ tự hoặc sang Mục khác"
        aria-hidden="true"
        onPointerDown={(e) => start(e, { kind: 'documents', ids: chosen.has(d.id) ? chosenIds : [d.id] })}
      >
        <Icon name="grip" />
      </span>
      <input type="checkbox" aria-label={`Chọn ${d.title}`} checked={chosen.has(d.id)} onChange={() => toggle(d.id)} />
      {nameBox(`Tên Tài liệu ${d.title}`, d.title, 'inline', (title) => documentRename(d.id, title))}
      {upDown(d.title, n === 0, n === s.documents.length - 1, (by) => {
        void moveDocuments([d.id], s.id, s.documents[by < 0 ? n - 1 : n + 2]?.id ?? null);
      })}
      <button type="button" className="ib" aria-label={`Xóa ${d.title}`} title="Xóa Tài liệu" onClick={() => void trashDocuments([d.id])}>
        <Icon name="trash" />
      </button>
    </li>
  );

  return (
    <>
      <div className="arr-head">
        <div>
          <h1 className="page-title">Sắp xếp Mục lục</h1>
          <p className="lead">
            Kéo chấm bên trái để đổi thứ tự hoặc sang Mục khác. Sửa tên ngay tại chỗ. Chọn Tài liệu để chuyển sang Sách khác.
          </p>
        </div>
        <button type="button" className="primary" onClick={onDone}>
          Xong
        </button>
      </div>
      {error && <Alert message={error.message} />}
      {notice && (
        <p className="arr-done" role="status">
          {notice}
        </p>
      )}
      <Glide order={sections.map((s) => `${s.id}:${s.documents.map((d) => d.id)}`).join()} rows=".arr-sec, .arr-docs > li" along=".arr-add">
        <ol className="arr-list" aria-label="Các Mục">
          {sections.map((s, i) => {
            const own = dragged?.kind === 'section' && dragged.id === s.id;
            const end = over?.section === s.id && over.before === null;
            return (
              <li
                key={s.id}
                data-arr-section={s.id}
                className={classes('arr-sec', own && 'lift', dragged?.kind === 'section' && !own && drag!.target?.section === s.id && 'over')}
              >
                <div className="arr-head-row">
                  <span className="grip" title="Kéo để đổi thứ tự" aria-hidden="true" onPointerDown={(e) => start(e, { kind: 'section', id: s.id })}>
                    <Icon name="grip" />
                  </span>
                  {nameBox(`Tên Mục ${i + 1}`, s.title, 'inline h', (title) => sectionRename(s.id, title))}
                  <small>{s.documents.length ? `${s.documents.length} Tài liệu` : 'Chưa có Tài liệu'}</small>
                  {upDown(`Mục ${s.title}`, i === 0, i === sections.length - 1, (by) => moveSection(i, i + by))}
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
                </div>
                {(s.documents.length > 0 || end) && (
                  <ol className={classes('arr-docs', end && 'end')} aria-label={`Tài liệu trong Mục ${s.title}`}>
                    {s.documents.map((d, n) => documentRow(s, d, n))}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
        <form
          className="arr-add"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input value={newTitle} placeholder="Tên Mục mới" aria-label="Tên Mục mới" onChange={(e) => setNewTitle(e.target.value)} />
          <button type="submit" disabled={busy || newCount < 1 || newCount > MAX_TITLE}>
            <Icon name="plus" />
            Thêm Mục
          </button>
        </form>
      </Glide>
      {chosenIds.length > 0 && (
        <div className="arr-chosen" role="group" aria-label="Tài liệu đã chọn">
          <span>Đã chọn {chosenIds.length} Tài liệu</span>
          <button type="button" onClick={() => setChosen(new Set())}>
            Bỏ chọn
          </button>
          <button type="button" disabled={busy} onClick={() => void trashDocuments(chosenIds)}>
            Xóa
          </button>
          <button type="button" onClick={() => setMoving(true)}>
            Chuyển tới…
          </button>
        </div>
      )}
      {drag && (
        <div className="drag-chip" aria-hidden="true" style={{ left: drag.x + 14, top: drag.y + 10 }}>
          {dragLabel()}
        </div>
      )}
      {moving && (
        <MoveDialog
          count={chosenIds.length}
          book={book}
          busy={busy}
          onClose={() => setMoving(false)}
          onMove={async (sectionId, place) => {
            const count = chosenIds.length;
            const done = await moveDocuments(chosenIds, sectionId, null);
            setMoving(false);
            if (!done) return;
            setChosen(new Set());
            setNotice(`Đã chuyển ${count} Tài liệu tới ${place}.`);
          }}
        />
      )}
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
            await trash(`Đã chuyển Mục ${deleting.title} vào Thùng rác.`, () => sectionDelete(deleting.id));
            setDeleting(null);
          }}
        />
      )}
    </>
  );
}
