import { apiFetch } from '../api/client';
import type { MailView } from './view-route';

// Client API mail (DSN-1/API-60..). Mọi lỗi HTTP thành MailApiError mang mã trạng thái để màn hình phân loại (404, 5xx...).
export class MailApiError extends Error {
  constructor(readonly status: number) {
    super(`Mail API trả ${status}`);
    this.name = 'MailApiError';
  }
}

type ForbiddenHandler = () => void;
const forbiddenHandlers = new Set<ForbiddenHandler>();

// SPEC-3/R-29: 403 của API mail là phiên admin; khung màn hình đăng ký để hiện thông báo admin không có hộp thư (cùng cách onUnauthorized của api/client).
export function onMailForbidden(handler: ForbiddenHandler): () => void {
  forbiddenHandlers.add(handler);
  return () => void forbiddenHandlers.delete(handler);
}

export async function mailFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await apiFetch(path, init);
  if (response.status === 403) for (const handler of forbiddenHandlers) handler();
  if (!response.ok) throw new MailApiError(response.status);
  return response;
}

// DSN-1/API-60. Tên trường của dòng hội thoại do màn hình danh sách (TK-18) định kiểu; khung chỉ chuyển JSON nguyên vẹn.
export async function fetchThreads(view: MailView, cursor?: string): Promise<unknown> {
  const query = new URLSearchParams({ view });
  if (cursor !== undefined) query.set('cursor', cursor);
  const response = await mailFetch(`/api/mail/threads?${query}`);
  return response.json();
}
