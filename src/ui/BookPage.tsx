import { useEffect } from 'react';
import type { BookDetail, DocumentItem } from './commands';
import { Cover } from './Cover';
import { Glide } from './Glide';
import { Icon, StatusIcon } from './icons';
import { MoreMenu } from './MoreMenu';

type Props = {
  book: BookDetail;
  /** Cuộn tới Mục này, khi mở từ kết quả tìm kiếm. */
  section?: { id: number };
  /** Mở một Tài liệu để đọc. */
  onOpen: (documentId: number) => void;
  onEdit: () => void;
  onArrange: () => void;
  /** Mở danh sách Đoạn tô của Sách. */
  onHighlights: () => void;
  /** Bấm Xuất sách. */
  onExport: () => void;
  /** Đang xuất một Sách: nút Xuất sách tắt. */
  exporting: boolean;
  /** Bấm Xóa Sách. */
  onDelete: () => void;
  /** Bấm Thêm file của một Mục. */
  onAddFiles: (sectionId: number) => void;
  /** Bấm Thêm cả thư mục. */
  onAddFolder: () => void;
  /** Viết một Bài viết mới ở cuối Mục. */
  onNote: (sectionId: number) => void;
  /** Vẽ một Sơ đồ mới ở cuối Mục. */
  onDiagram: (sectionId: number) => void;
  /** Đang có một lượt thêm file: các nút Thêm file tắt. */
  importing: boolean;
  /** Mục đang được kéo file vào, để tô đậm. */
  dropSectionId: number | null;
};

const KIND_LABEL: Record<string, string> = {
  pdf: 'PDF',
  word: 'Word',
  sheet: 'Bảng tính',
  slide: 'PowerPoint',
  md: 'Markdown',
  html: 'HTML',
  txt: 'Text',
  epub: 'EPUB',
  image: 'Ảnh',
  diagram: 'Sơ đồ',
  audio: 'Âm thanh',
  video: 'Video',
};

/** Loại file của Tài liệu, ví dụ "PDF, 24 Trang", "PowerPoint, 18 slide". */
export function kindLabel(d: Pick<DocumentItem, 'kind' | 'page_count'>): string {
  if (!d.kind) return '';
  const label = KIND_LABEL[d.kind] ?? d.kind;
  const unit = { pdf: 'Trang', sheet: 'sheet', slide: 'slide' }[d.kind as string];
  return unit && d.page_count ? `${label}, ${d.page_count} ${unit}` : label;
}

/**
 * Mở Sách: bìa, tên, mô tả, Nhãn, rồi Mục lục. Mục trống vẫn hiện, ghi "Chưa có Tài liệu" (US-08).
 * Kéo file từ File Explorer thả vào một Mục, hoặc bấm Thêm file (US-09). Mỗi Mục có nút Viết mới (US-37).
 */
export function BookPage({ book, section, onOpen, onEdit, onArrange, onHighlights, onExport, exporting, onDelete, onAddFiles, onAddFolder, onNote, onDiagram, importing, dropSectionId }: Props) {
  const busy = importing ? 'Đang thêm file. Hãy chờ xong rồi thêm tiếp.' : undefined;
  const docs = book.sections.flatMap((s) => s.documents);
  const last = docs.find((d) => d.id === book.last_document_id);
  const start = last ?? docs[0];
  useEffect(() => {
    if (section) document.querySelector(`[data-section-id="${section.id}"]`)?.scrollIntoView?.({ block: 'start' });
  }, [section]);
  return (
    <>
      <header className="book-head">
        <Cover book={book} />
        <div>
          <h1>{book.title}</h1>
          {book.description && <p className="book-desc">{book.description}</p>}
          {book.tags.length > 0 && (
            <ul className="book-tags" aria-label="Nhãn">
              {book.tags.map((t) => (
                <li key={t.id}>{t.name}</li>
              ))}
            </ul>
          )}
          <div className="acts">
            {start && (
              <button type="button" className="primary read-on" onClick={() => onOpen(start.id)}>
                <span>
                  {last ? 'Đọc tiếp' : 'Bắt đầu đọc'}: {start.title}
                </span>
                <Icon name="next" />
              </button>
            )}
            <button
              type="button"
              disabled={importing}
              title={busy ?? `Thêm vào Mục ${book.sections[0]?.title ?? ''} (Ctrl + O)`}
              onClick={() => book.sections[0] && onAddFiles(book.sections[0].id)}
            >
              <Icon name="plus" />
              Thêm file
            </button>
            <button type="button" title="Mọi đoạn bạn đã tô trong Sách, để ôn lại" onClick={onHighlights}>
              <Icon name="marker" />
              Đoạn tô
            </button>
            <MoreMenu label="Thao tác với Sách">
              <button type="button" role="menuitem" disabled={importing} title={busy ?? 'Mỗi thư mục con thành một Mục'} onClick={onAddFolder}>
                <Icon name="folder" />
                Thêm cả thư mục…
              </button>
              <button type="button" role="menuitem" onClick={onEdit}>
                <Icon name="gear" />
                Sửa Sách
              </button>
              <button type="button" role="menuitem" onClick={onArrange}>
                <Icon name="swap" />
                Sắp xếp Mục lục
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={exporting || docs.length === 0}
                title={exporting ? 'Đang xuất một Sách. Hãy chờ xong.' : docs.length ? 'Chép mọi File gốc ra một folder' : 'Sách chưa có Tài liệu'}
                onClick={onExport}
              >
                <Icon name="save" />
                Xuất sách…
              </button>
              <button type="button" role="menuitem" onClick={onDelete}>
                <Icon name="trash" />
                Xóa Sách
              </button>
            </MoreMenu>
          </div>
        </div>
      </header>
      <Glide order={book.sections.map((s) => `${s.id}:${s.documents.map((d) => d.id)}`).join()} rows=".part, .doc-row" along=".part-adds">
        {book.sections.map((s) => {
          const done = s.documents.filter((d) => d.status === 'done').length;
          return (
            <section
              key={s.id}
              className={`part${dropSectionId === s.id ? ' drop-on' : ''}`}
              aria-label={`Mục ${s.title}`}
              data-section-id={s.id}
            >
              <h2>
                {s.title}
                <small>{s.documents.length ? `${done}/${s.documents.length} đã đọc` : 'Chưa có Tài liệu'}</small>
              </h2>
              {s.documents.map((d) => (
                <button key={d.id} type="button" className="doc-row" onClick={() => onOpen(d.id)}>
                  <StatusIcon status={d.status} />
                  <span className="t">
                    {d.title}
                    {d.kind === 'pdf' && !d.has_text && <small>Không tìm được bên trong</small>}
                  </span>
                  <span className="m">{kindLabel(d)}</span>
                </button>
              ))}
              {s.documents.length === 0 ? (
                <div className="drop" title="PDF, Word, Excel, PowerPoint, CSV, EPUB, Markdown, Text, HTML, ảnh PNG, JPG, WEBP, GIF, SVG, MP3, MP4, và .zip gồm bài kèm ảnh">
                  <p>
                    <b>Kéo file vào đây</b>
                    <small>PDF, Office, EPUB, Markdown, HTML, ảnh, âm thanh, video</small>
                  </p>
                  <button type="button" disabled={importing} title={busy} onClick={() => onAddFiles(s.id)}>
                    Chọn file…
                  </button>
                  <WriteButtons section={s} onNote={onNote} onDiagram={onDiagram} />
                </div>
              ) : (
                <div className="part-adds">
                  <button
                    type="button"
                    disabled={importing}
                    title={busy}
                    aria-label={`Thêm file vào Mục ${s.title}`}
                    onClick={() => onAddFiles(s.id)}
                  >
                    <Icon name="plus" />
                    Thêm file
                  </button>
                  <WriteButtons section={s} onNote={onNote} onDiagram={onDiagram} />
                </div>
              )}
            </section>
          );
        })}
      </Glide>
    </>
  );
}

type WriteProps = Pick<Props, 'onNote' | 'onDiagram'> & { section: { id: number; title: string } };

function WriteButtons({ section, onNote, onDiagram }: WriteProps) {
  return (
    <>
      <button type="button" aria-label={`Viết mới trong Mục ${section.title}`} onClick={() => onNote(section.id)}>
        <Icon name="pen" />
        Viết mới
      </button>
      <button type="button" aria-label={`Sơ đồ mới trong Mục ${section.title}`} onClick={() => onDiagram(section.id)}>
        <Icon name="diagram" />
        Sơ đồ mới
      </button>
    </>
  );
}
