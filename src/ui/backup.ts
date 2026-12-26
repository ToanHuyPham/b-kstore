import { useEffect, useRef, useState } from 'react';
import { backupRun, backupStatus, folderPick, settingsUpdate, type BackupStatus } from './commands';
import { SAME_DRIVE_TEXT } from './text';
import { onBackupDone, onJobProgress } from './windowEvents';

/**
 * Tình trạng backup của Thư viện đang mở (US-33, US-34). Backup chạy ở Rust, ở đây chỉ hiện và bấm.
 * Người dùng tự bấm thì xong gọi `say` để báo; lần tự chạy mỗi ngày thì im lặng.
 */
export function useBackup(say: (message: string) => void) {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** Vừa bấm Backup ngay, hay vừa chọn thư mục backup. */
  const asked = useRef<'run' | 'choose' | null>(null);
  const reads = useRef(0);
  const latest = useRef(say);
  latest.current = say;

  /** Chỉ giữ câu trả lời của lần hỏi cuối, vì backup có thể xong giữa hai lần hỏi. */
  async function read(): Promise<BackupStatus | null> {
    const n = ++reads.current;
    try {
      const s = await backupStatus();
      if (n === reads.current) setStatus(s);
      return s;
    } catch (e) {
      console.error('Không đọc được tình trạng backup', e);
      return null;
    }
  }

  useEffect(() => {
    void read();
    const stops = [
      onJobProgress(({ job, done, total }) => {
        if (job === 'backup') setProgress({ done, total });
      }),
      onBackupDone(async (error) => {
        const why = asked.current;
        asked.current = null;
        setProgress(null);
        const s = await read();
        if (!why) return;
        const near = why === 'choose' && s?.same_drive ? ` ${SAME_DRIVE_TEXT}` : '';
        latest.current(error ? error.message : `Đã backup xong.${near}`);
      }),
    ];
    return () => {
      reads.current++;
      stops.forEach((stop) => stop());
    };
  }, []);

  async function start(why: 'run' | 'choose') {
    asked.current = why;
    try {
      await backupRun();
    } catch (e) {
      asked.current = null;
      throw e;
    } finally {
      await read();
    }
  }

  return {
    status,
    progress,
    running: progress !== null || status?.last?.status === 'running',
    /** Backup ngay. Không bắt đầu được thì ném lỗi. */
    run: () => start('run'),
    /** Chọn thư mục backup rồi backup luôn. Thư mục không dùng được thì ném lỗi. */
    choose: async () => {
      const folder = await folderPick(status?.folder ?? null);
      if (folder === null) return;
      await settingsUpdate({ backup_folder: folder });
      await start('choose');
    },
  };
}

export type Backup = ReturnType<typeof useBackup>;
