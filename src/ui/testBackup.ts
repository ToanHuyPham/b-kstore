import type { BackupStatus } from './commands';

/** Dùng trong test: đã chọn thư mục backup và chưa có gì phải cảnh báo. */
export const NO_WARNING: BackupStatus = { folder: 'E:\\Backup', same_drive: false, last: null, last_ok: null, warn_days: null };
