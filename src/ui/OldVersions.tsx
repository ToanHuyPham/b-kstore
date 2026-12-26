import { useEffect, useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { revisionsList, type OldVersion } from './commands';
import { Dialog } from './Dialog';
import { fileSize } from './text';

const REASON: Record<OldVersion['reason'], string> = {
  edited: 'Bị thay khi sửa trong app',
  office: 'Bị thay khi sửa bằng Office',
  replaced: 'Bị thay khi Thay file',
  restored: 'Bị thay khi dùng lại bản khác',
};

/** Ví dụ "14:03, 25/12/2026". */
export const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}, ${d.toLocaleDateString('vi-VN')}`;
};

/** Còn mấy ngày thì bị xóa hẳn, làm tròn lên. */
export function daysLeft(expiresAt: string, now = Date.now()): string {
  const days = Math.ceil((Date.parse(expiresAt) - now) / 86_400_000);
  return days > 0 ? `Còn ${days} ngày thì xóa hẳn` : 'Sắp bị xóa hẳn';
}

type Props = {
  documentId: number;
  /** Vì sao chưa Thay file được, ví dụ đang thêm file khác. */
  blocked: string | null;
  /** Đọc thử một Bản cũ. */
  onOpen: (revisionId: number) => void;
  onReplace: () => void;
  onClose: () => void;
};

/** Danh sách Bản cũ của một Tài liệu (US-41). Bấm vào một bản thì đọc thử bản đó. */
export function OldVersions({ documentId, blocked, onOpen, onReplace, onClose }: Props) {
  const [list, setList] = useState<OldVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    revisionsList(documentId).then(
      (l) => alive && setList(l),
      (e: ApiError) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, [documentId]);

  // Chờ có danh sách mới hiện, để dòng đầu được chọn sẵn cho bàn phím.
  if (!list && !error) return null;
  return (
    <Dialog
      title="Bản cũ"
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={blocked !== null} title={blocked ?? undefined} onClick={onReplace}>
            Thay file…
          </button>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Đóng
          </button>
        </>
      }
    >
      {error && <Alert message={error} />}
      {list?.length === 0 && (
        <p className="lead">Chưa có Bản cũ. Khi bạn sửa hoặc Thay file, bản trước nằm ở đây 30 ngày.</p>
      )}
      {list && list.length > 0 && (
        <>
          <p className="lead">Bấm vào một bản để đọc thử. Đọc thử không đổi gì.</p>
          <ul className="olds">
            {list.map((v) => (
              <li key={v.revision_id}>
                <button type="button" onClick={() => onOpen(v.revision_id)}>
                  <b>{dateTime(v.replaced_at)}</b>
                  <span>{REASON[v.reason]}</span>
                  <small>
                    {v.file_name}, {fileSize(v.size_bytes)}
                  </small>
                  <small>{daysLeft(v.expires_at)}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
