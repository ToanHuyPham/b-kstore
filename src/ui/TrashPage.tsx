import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { trashList, trashPurge, trashPurgePreview, trashRestore, type Purged, type Restored, type TrashLine } from './commands';
import { ConfirmDialog } from './Dialog';
import { Glide } from './Glide';
import { Icon } from './icons';
import { dateTime, daysLeft } from './OldVersions';
import { fileSize } from './text';

type Props = {
  /** Đổi thì đọc lại danh sách. */
  version: number;
  onRestored: (r: Restored) => void;
  /** Vừa xóa hẳn. Câu báo ghi dung lượng lấy lại được. */
  onPurged: (message: string) => void;
};

/** Tên của một dòng, ví dụ "Sách Học Docker, 12 Tài liệu", "Bản cũ của Cài đặt, 3 bản". */
export function lineName(l: TrashLine): string {
  if (l.kind === 'revision') return `Bản cũ của ${l.label}, ${l.versions.length} bản`;
  if (l.kind === 'document') return l.document_count > 1 ? `${l.label} và ${l.document_count - 1} Tài liệu khác` : l.label;
  const what = `${l.partial ? 'Phần còn lại của ' : ''}${l.kind === 'book' ? 'Sách' : 'Mục'} ${l.label}`;
  return `${what}, ${l.document_count} Tài liệu`;
}

/** Ví dụ "Xóa hẳn 12 Tài liệu và 3 Bản cũ, 340 MB?". Không có Tài liệu hay Bản cũ nào thì hỏi bằng tên `what`. */
export function purgeQuestion(p: Purged, what: string): string {
  const parts = [p.document_count && `${p.document_count} Tài liệu`, p.old_version_count && `${p.old_version_count} Bản cũ`].filter(Boolean);
  return parts.length ? `Xóa hẳn ${parts.join(' và ')}, ${fileSize(p.size_bytes)}?` : `Xóa hẳn ${what}?`;
}

/** Thùng rác (US-28, US-29, US-30): mỗi lượt xóa một dòng, Khôi phục, Xóa hẳn, Dọn sạch. */
export function TrashPage({ version, onRestored, onPurged }: Props) {
  const [lines, setLines] = useState<TrashLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ ids: number[]; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Tài liệu đang mở danh sách các Bản cũ, nhận ra bằng dòng đầu của nó. */
  const [opened, setOpened] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    trashList().then(
      (l) => alive && setLines(l),
      (e: ApiError) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [version, reload]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as ApiError).message);
      setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  const restore = (trashId: number) => run(async () => onRestored(await trashRestore(trashId)));
  const ask = (ids: number[], what: string) =>
    run(async () => setAsking({ ids, title: purgeQuestion(await trashPurgePreview(ids), what) }));

  if (!lines) return error && <Alert message={error} />;
  return (
    <>
      <div className="arr-head">
        <div>
          <h1 className="page-title">Thùng rác</h1>
          <p className="lead">
            {lines.length
              ? 'Mỗi lượt xóa là một dòng, giữ 30 ngày. Quá hạn thì app xóa hẳn ở lần mở kế tiếp.'
              : 'Thùng rác đang trống. Thứ bạn xóa nằm ở đây 30 ngày.'}
          </p>
        </div>
        {lines.length > 0 && (
          <button type="button" disabled={busy} onClick={() => void ask(lines.flatMap((l) => l.trash_ids), 'mọi thứ trong Thùng rác')}>
            Dọn sạch Thùng rác
          </button>
        )}
      </div>
      {error && <Alert message={error} />}
      <Glide order={lines.map((l) => l.trash_ids[0]).join()} rows=".trash > li">
        <ul className="trash" aria-label="Thứ đã xóa">
          {lines.map((l) => {
            const name = lineName(l);
            const many = l.versions.length > 1;
            const open = opened === l.trash_ids[0];
            return (
              <li key={l.trash_ids[0]}>
                <div className="trash-line">
                  <div>
                    <b>{name}</b>
                    <small>
                      {l.place && `${l.place}. `}
                      {l.kind === 'revision' ? 'Bị thay' : 'Xóa'} lúc {dateTime(l.deleted_at)}. {daysLeft(l.expires_at)}.
                    </small>
                  </div>
                  {many ? (
                    <button type="button" aria-expanded={open} aria-label={`Xem các bản: ${name}`} onClick={() => setOpened(open ? null : l.trash_ids[0])}>
                      Xem các bản
                    </button>
                  ) : (
                    <button type="button" disabled={busy} aria-label={`Khôi phục ${name}`} onClick={() => void restore(l.trash_ids[0])}>
                      <Icon name="undo" />
                      Khôi phục
                    </button>
                  )}
                  <button type="button" disabled={busy} aria-label={`Xóa hẳn ${name}`} onClick={() => void ask(l.trash_ids, name)}>
                    Xóa hẳn
                  </button>
                </div>
                {many && open && (
                  <ul aria-label={name}>
                    {l.versions.map((v) => (
                      <li key={v.trash_id} className="trash-line">
                        <div>
                          {dateTime(v.replaced_at)}
                          <small>
                            {v.file_name}, {fileSize(v.size_bytes)}. {daysLeft(v.expires_at)}.
                          </small>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Khôi phục bản bị thay lúc ${dateTime(v.replaced_at)}`}
                          onClick={() => void restore(v.trash_id)}
                        >
                          <Icon name="undo" />
                          Khôi phục
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </Glide>
      {asking && (
        <ConfirmDialog
          title={asking.title}
          message="Không lấy lại được trong app."
          action="Xóa hẳn"
          busy={busy}
          onClose={() => setAsking(null)}
          onConfirm={() =>
            void run(async () => {
              const { ids } = asking;
              setAsking(null);
              const { size_bytes } = await trashPurge(ids);
              onPurged(`Đã xóa hẳn. Lấy lại được ${fileSize(size_bytes)}.`);
            })
          }
        />
      )}
    </>
  );
}
