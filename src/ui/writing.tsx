import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { DraftSession, type Read } from '../edit/draft';
import type { ApiError } from './api';
import type { EditSession, Finished } from './commands';
import { ConfirmDialog } from './Dialog';

/** Phần chung của màn hình Viết và màn hình vẽ Sơ đồ. */
export type WritingProps = {
  session: EditSession;
  /** Tên Sách, để biết đang viết ở đâu. */
  crumb: ReactNode;
  /** Đã Xong. `document` là `null` khi chưa làm gì nên không có Tài liệu mới. */
  onFinished: (done: Finished) => void;
  onDiscarded: () => void;
  /**
   * Gọi trước khi rời màn hình này: coi như bấm Xong. Trả về `false` là chưa rời được, vì không ghi được.
   * `closing` là đang đóng app: chỉ cần bản nháp đã ghi là đóng được, lần mở sau viết tiếp.
   */
  leave: MutableRefObject<(closing: boolean) => Promise<boolean>>;
  children?: ReactNode;
};

type Options = {
  /** Nội dung đang có trên màn hình. */
  read: Read;
  /** Làm trước khi rời đi. Trả về `false` là chưa xong. */
  beforeLeave?: () => Promise<boolean>;
};

/** Tự lưu bản nháp, Ctrl + S, Xong (Ctrl + Enter), Bỏ thay đổi, và rời màn hình (US-39). */
export function useWriting({ session, onFinished, onDiscarded, leave }: WritingProps, options: Options) {
  const [status, setStatus] = useState(session.saved_at ? savedAt(session.saved_at) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = useRef<DraftSession | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const finish = async () => {
    setBusy(true);
    try {
      onFinished(await draft.current!.finish());
    } catch {
      setBusy(false); // DraftSession đã báo lý do.
    }
  };
  const finishNow = useRef(finish);
  finishNow.current = finish;

  useEffect(() => {
    const d = new DraftSession(session.session_id, session.draft_save_seconds, (finishing) => latest.current.read(finishing), {
      onSaving: () => setStatus('Đang lưu…'),
      onSaved: (at) => {
        setStatus(savedAt(at));
        setError(null);
      },
      onError: (reason) => {
        setStatus('');
        setError(`Chưa lưu được. ${reason}`);
      },
    });
    draft.current = d;
    leave.current = async (closing) => {
      const ready = (await latest.current.beforeLeave?.()) ?? true;
      if (!ready && !closing) return false;
      // Sắp đóng app: cất bản nháp trước, để có tắt ngang lúc đang Xong cũng không mất chữ.
      const kept = closing && (await d.save());
      try {
        await d.finish();
        return true;
      } catch {
        return kept;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.isComposing) return;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        // Không có gì mới để ghi thì vẫn phải thấy là đã lưu.
        void d.save().then((ok) => ok && setStatus((s) => s || 'Đã lưu'));
      } else if (e.key === 'Enter' && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) void finishNow.current();
      }
    };
    // Nghe trước khung soạn, vì với nó Ctrl + Enter là xuống dòng.
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      leave.current = () => Promise.resolve(true);
      d.close();
    };
    // Mỗi lần sửa dựng lại từ đầu, xem `key` ở Library.
  }, []);

  return {
    status,
    error,
    busy,
    /** Người dùng vừa đổi gì đó. */
    changed: () => draft.current?.changed(),
    finish,
    async discard() {
      setBusy(true);
      try {
        await draft.current!.discard();
        onDiscarded();
      } catch (e) {
        setBusy(false);
        setError((e as ApiError).message);
      }
    },
  };
}

const savedAt = (at: string) => `Đã lưu lúc ${new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;

type TopProps = {
  crumb: ReactNode;
  writing: ReturnType<typeof useWriting>;
  /** Đã khác lúc mở, nên bỏ thì phải hỏi lại. */
  isChanged: () => boolean;
  /** Câu trong hộp hỏi lại. */
  loss: string;
};

/** Thanh trên cùng: đang ở đâu, đã lưu lúc nào, Bỏ thay đổi, Xong. */
export function WritingTop({ crumb, writing, isChanged, loss }: TopProps) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <div className="top">
        <nav className="crumb" aria-label="Đang ở">
          {crumb}
        </nav>
        <span className="gap" />
        <span className="saved" role="status">
          {writing.status}
        </span>
        <button type="button" disabled={writing.busy} onClick={() => (isChanged() ? setAsking(true) : void writing.discard())}>
          Bỏ thay đổi
        </button>
        <button type="button" className="primary" title="Ctrl + Enter" disabled={writing.busy} onClick={() => void writing.finish()}>
          Xong
        </button>
      </div>
      {asking && (
        <ConfirmDialog
          title="Bỏ mọi thay đổi trong lần sửa này?"
          message={loss}
          action="Bỏ thay đổi"
          busy={writing.busy}
          onConfirm={() => void writing.discard().then(() => setAsking(false))}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
