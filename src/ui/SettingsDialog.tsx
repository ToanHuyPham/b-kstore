import { useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import type { Backup } from './backup';
import { FONT_SIZES, settingsUpdate, type Settings, type Theme } from './commands';
import { Dialog } from './Dialog';
import { ZOOM_STEPS } from './read/pageLayout';
import { backupAt, backupLineText, SAME_DRIVE_TEXT } from './text';

const THEMES: [Theme, string][] = [
  ['light', 'Sáng'],
  ['dark', 'Tối'],
  ['system', 'Theo Windows'],
];

type Props = {
  settings: Settings;
  onChanged: (s: Settings) => void;
  backup: Backup;
  /** `null` là chưa khôi phục được, ví dụ đang thêm file. */
  onRestore: (() => void) | null;
  /** Mở bảng Phím tắt. */
  onShortcuts: () => void;
  onClose: () => void;
};

/** Sáng tối và cỡ chữ (US-22), cỡ hiện PDF (US-15), backup (US-33). Chọn là đổi ngay và được nhớ. */
export function SettingsDialog({ settings, onChanged, backup, onRestore, onShortcuts, onClose }: Props) {
  const [error, setError] = useState<ApiError | null>(null);

  async function change(changes: Partial<Settings>) {
    try {
      onChanged(await settingsUpdate(changes));
      setError(null);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  async function act(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e as ApiError);
    }
  }

  const { status, progress, running } = backup;
  const last = status?.last;

  return (
    <Dialog
      title="Cài đặt"
      onClose={onClose}
      noX
      footer={
        <>
          <button type="button" title="Ctrl + /" onClick={onShortcuts}>
            Phím tắt
          </button>
          <span className="gap" />
          <button type="button" onClick={onClose}>
            Đóng
          </button>
        </>
      }
    >
      {error && <Alert message={error.message} />}
      <fieldset className="choices">
        <legend>Giao diện</legend>
        {THEMES.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="theme" checked={settings.theme === value} onChange={() => change({ theme: value })} />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Cỡ chữ khi đọc</legend>
        {FONT_SIZES.map((n) => (
          <label key={n}>
            <input type="radio" name="font" checked={settings.font_size === n} onChange={() => change({ font_size: n })} />
            <span style={{ fontSize: n, fontFamily: 'var(--font-read)' }}>{n}</span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        Cỡ hiện PDF
        <select
          value={settings.pdf_zoom}
          onChange={(e) => change({ pdf_zoom: e.target.value === 'fit-page' ? 'fit-page' : Number(e.target.value) })}
        >
          <option value="fit-page">Vừa khung</option>
          {ZOOM_STEPS.map((n) => (
            <option key={n} value={n}>
              {n}%
            </option>
          ))}
        </select>
      </label>
      <p className="hint">PDF, slide, ảnh và HTML giữ màu của bản gốc.</p>
      {status && (
        <section className="backup" aria-labelledby="backup-title">
          <h3 id="backup-title">Backup</h3>
          <p>{status.folder ?? 'Bạn chưa chọn thư mục backup.'}</p>
          {status.same_drive && <p className="hint warn">{SAME_DRIVE_TEXT}</p>}
          {running ? (
            <p role="status">Đang backup{progress?.total ? `: ${progress.done}/${progress.total} file` : '…'}</p>
          ) : (
            last && <p>Lần cuối: {backupLineText(last)}</p>
          )}
          {last && last.status !== 'ok' && status.last_ok && (
            <p className="hint">Lần thành công gần nhất: {backupAt(status.last_ok)}</p>
          )}
          <p className="hint">App tự backup mỗi ngày một lần khi đang mở, giữ 7 bản gần nhất.</p>
          <div className="row">
            <button type="button" disabled={running} onClick={() => act(backup.choose)}>
              {status.folder === null ? 'Chọn thư mục backup' : 'Đổi thư mục'}
            </button>
            {status.folder !== null && (
              <button type="button" disabled={running} onClick={() => act(backup.run)}>
                Backup ngay
              </button>
            )}
            <button
              type="button"
              disabled={running || onRestore === null}
              title={onRestore === null ? 'Hãy chờ thêm file hay xuất Sách xong' : undefined}
              onClick={() => onRestore?.()}
            >
              Khôi phục từ backup…
            </button>
          </div>
        </section>
      )}
    </Dialog>
  );
}
