import { useState } from 'react';
import { ApiError } from './api';
import type { AppState } from './commands';

/**
 * Chạy một việc có thể đổi màn hình, ví dụ tạo hay mở Thư viện. Trong lúc chạy thì `busy`,
 * lỗi thì giữ lại ở `error` tới lần chạy sau. Việc trả về `null` là người dùng bấm Hủy.
 */
export function useStateAction(onState: (state: AppState) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function run(action: () => Promise<AppState | null>) {
    setBusy(true);
    setError(null);
    try {
      const state = await action();
      if (state) onState(state);
    } catch (e) {
      setError(e as ApiError); // mọi command đi qua `call` nên lỗi luôn là ApiError
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
