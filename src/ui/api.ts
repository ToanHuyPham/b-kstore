import { invoke, type InvokeArgs } from '@tauri-apps/api/core';

/** Dạng lỗi chung của spec: {code, message, details}. */
export type ErrorShape = { code: string; message: string; details: Record<string, unknown> | null };

/** Lỗi trả về từ Rust, dạng {code, message, details} của spec. `message` hiện thẳng cho người dùng. */
export class ApiError extends Error implements ErrorShape {
  readonly code: string;
  readonly details: Record<string, unknown> | null;

  constructor(code: string, message: string, details: Record<string, unknown> | null = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}

/** Gọi một command. Lỗi nào cũng được đưa về ApiError. */
export async function call<T>(command: string, args?: InvokeArgs): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (raw) {
    throw toApiError(raw);
  }
}

function toApiError(raw: unknown): ApiError {
  if (isErrorShape(raw)) {
    return new ApiError(raw.code, raw.message, raw.details ?? null);
  }
  return new ApiError('INTERNAL_ERROR', 'App gặp lỗi chưa lường trước. Hãy thử lại.', { raw: String(raw) });
}

function isErrorShape(raw: unknown): raw is Omit<ErrorShape, 'details'> & Partial<Pick<ErrorShape, 'details'>> {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return typeof r.code === 'string' && typeof r.message === 'string';
}
