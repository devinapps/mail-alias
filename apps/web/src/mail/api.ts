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

const threadPath = (threadId: string) => `/api/mail/threads/${encodeURIComponent(threadId)}`;

// DSN-1/API-65: xóa hội thoại ở view hiện tại; 200 trả undoToken (hạn 10 giây tính ở server, SPEC-3/R-17).
export async function trashThread(threadId: string, view: MailView): Promise<string> {
  const response = await mailFetch(`${threadPath(threadId)}/trash`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ view }),
  });
  const body: unknown = await response.json();
  const token = typeof body === 'object' && body !== null ? (body as { undoToken?: unknown }).undoToken : undefined;
  if (typeof token !== 'string' || token === '') throw new Error('Phản hồi xóa thiếu undoToken');
  return token;
}

// DSN-1/API-66, API-68, API-69: 204 không thân.
export async function postThreadAction(threadId: string, action: 'restore' | 'not-spam'): Promise<void> {
  await mailFetch(`${threadPath(threadId)}/${action}`, { method: 'POST' });
}

export async function moveThreadToInboxRequest(threadId: string): Promise<void> {
  await mailFetch(`${threadPath(threadId)}/move-to-inbox`, { method: 'POST' });
}

// DSN-1/API-67.
export async function undoTrashRequest(undoToken: string): Promise<void> {
  await mailFetch(`/api/mail/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
}

// DSN-1/API-80: tìm thư; cursor không mang chuỗi tìm nên mỗi trang gửi lại `q`. Thân trả nguyên vẹn, SearchScreen kiểm hình dạng.
export async function searchMail(q: string, cursor?: string): Promise<unknown> {
  const query = new URLSearchParams({ q });
  if (cursor !== undefined) query.set('cursor', cursor);
  const response = await mailFetch(`/api/mail/search?${query}`);
  return response.json();
}
