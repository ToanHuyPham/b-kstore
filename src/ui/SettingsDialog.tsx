import { useState } from 'react';
import { Alert } from './Alert';
import type { ApiError } from './api';
import { FONT_SIZES, settingsUpdate, type Settings, type Theme } from './commands';
import { Dialog } from './Dialog';
import { ZOOM_STEPS } from './read/pageLayout';

const THEMES: [Theme, string][] = [
  ['light', 'Sáng'],
  ['dark', 'Tối'],
  ['system', 'Theo Windows'],
];

type Props = { settings: Settings; onChanged: (s: Settings) => void; onClose: () => void };

/** Sáng tối và cỡ chữ (US-22), cỡ hiện PDF (US-15). Chọn là đổi ngay và được nhớ. */
export function SettingsDialog({ settings, onChanged, onClose }: Props) {
  const [error, setError] = useState<ApiError | null>(null);

  async function change(changes: Partial<Settings>) {
    try {
      onChanged(await settingsUpdate(changes));
      setError(null);
    } catch (e) {
      setError(e as ApiError);
    }
  }

  return (
    <Dialog
      title="Cài đặt"
      onClose={onClose}
      noX
      footer={
        <>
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
    </Dialog>
  );
}
