import { useState } from 'react';
import { Icon, type IconName } from './icons';
import { isReplace, summary, type DupChoice, type ImportState, type RowState } from './importer';

type Props = {
  state: ImportState;
  onStop: () => void;
  onDecide: (choice: DupChoice, forAll: boolean) => void;
  onClose: () => void;
};

const ROW_ICON: Partial<Record<RowState, IconName>> = { ok: 'ok', bad: 'alert', dup: 'dup', skip: 'x' };

/**
 * Khung tiến độ Thêm file ở góc dưới bên phải: "Đang thêm 4/12", nút Dừng, từng file kèm lý do.
 * Không che màn hình, nên vẫn đọc và bấm chỗ khác được (US-09).
 */
export function ImportTray({ state, onStop, onDecide, onClose }: Props) {
  const [forAll, setForAll] = useState(false);
  const total = state.rows.length;
  const title = state.done
    ? summary(state)
    : isReplace(state)
      ? `Đang thay file của ${state.place}`
      : `Đang thêm ${Math.min(state.index + 1, total)}/${total} vào Mục ${state.place}`;
  return (
    <section className="tray" role="status" aria-label={isReplace(state) ? 'Thay file' : 'Thêm file'}>
      <header>
        <b>{title}</b>
        {state.done ? (
          <button type="button" className="ib" aria-label="Đóng" onClick={onClose}>
            <Icon name="x" />
          </button>
        ) : (
          <button type="button" onClick={onStop} disabled={state.stopping}>
            Dừng
          </button>
        )}
      </header>
      {!state.done && (
        <>
          <div className="tray-bar" aria-hidden="true">
            <i style={{ width: `${(state.index / Math.max(total, 1)) * 100}%` }} />
          </div>
          <p className="tray-sum">Vẫn đọc và bấm chỗ khác được trong lúc này.</p>
        </>
      )}
      <ul>
        {state.rows.map((r, i) => (
          <li key={i} className={r.state}>
            {r.state === 'wait' ? (
              <i className="tray-dot" aria-hidden="true" />
            ) : r.state === 'run' ? (
              <i className="tray-spin" aria-hidden="true" />
            ) : (
              <Icon name={ROW_ICON[r.state]!} />
            )}
            <span>
              <b>{r.name}</b>
              <small>{r.state === 'wait' ? 'Chờ' : r.note}</small>
              {r.state === 'dup' && (
                <span className="tray-dup">
                  <span className="tray-dup-btns">
                    {r.inTrash && (
                      <button type="button" className="primary" onClick={() => onDecide('restore', forAll)}>
                        Khôi phục
                      </button>
                    )}
                    <button type="button" className={r.inTrash ? undefined : 'primary'} onClick={() => onDecide('keep', forAll)}>
                      Vẫn thêm
                    </button>
                    <button type="button" onClick={() => onDecide('skip', forAll)}>
                      Bỏ qua
                    </button>
                  </span>
                  {r.more && (
                    <label>
                      <input type="checkbox" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />
                      Làm vậy với các file trùng còn lại
                    </label>
                  )}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
