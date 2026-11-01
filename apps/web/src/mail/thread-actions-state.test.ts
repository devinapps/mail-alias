import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n/vi';
import { MailApiError } from './api';
import { actionErrorMessage, actionsForView, runThreadAction, undoTrash } from './thread-actions-state';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('thread-actions-state', () => {
  const fetchMock = vi.fn<typeof fetch>();
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });
  const stub = (response: Response) => {
    fetchMock.mockResolvedValue(response);
    vi.stubGlobal('fetch', fetchMock);
  };

  it('SPEC-3/AC-103: Trash chỉ có Restore, không có Xóa (không xóa vĩnh viễn); Spam có Not spam và Xóa; Imported chỉ có Move to Inbox', () => {
    expect(actionsForView.trash).toEqual(['restore']);
    expect(actionsForView.spam).toEqual(['notSpam', 'trash']);
    expect(actionsForView.imported).toEqual(['moveToInbox']);
    expect(actionsForView.inbox).toEqual(['trash']);
    expect(actionsForView.sent).toEqual(['trash']);
  });

  it('SPEC-3/AC-103: xóa gửi view hiện tại và trả undoToken; Undo gửi token đã mã hóa', async () => {
    stub(json(200, { undoToken: 'a/b' }));
    expect(await runThreadAction('trash', 'T 1', 'sent')).toBe('a/b');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/mail/threads/T%201/trash');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ view: 'sent' });

    fetchMock.mockClear();
    stub(json(204));
    await undoTrash('a/b');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/mail/undo/a%2Fb');
  });

  it('SPEC-3/AC-103: Restore, Not spam, Move to Inbox gọi đúng route và không trả token', async () => {
    stub(json(204));
    expect(await runThreadAction('restore', 'T1', 'trash')).toBeUndefined();
    expect(await runThreadAction('notSpam', 'T1', 'spam')).toBeUndefined();
    expect(await runThreadAction('moveToInbox', 'T1', 'imported')).toBeUndefined();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/mail/threads/T1/restore',
      '/api/mail/threads/T1/not-spam',
      '/api/mail/threads/T1/move-to-inbox',
    ]);
  });

  it('SPEC-3/AC-103: phản hồi trash thiếu undoToken là lỗi chứ không là thành công không Undo', async () => {
    stub(json(200, {}));
    await expect(runThreadAction('trash', 'T1', 'inbox')).rejects.toThrow();
  });

  it('SPEC-3/AC-103: lỗi 404, 409, 503 và lỗi khác ra bốn câu riêng', () => {
    const e = strings.mailActions.errors;
    expect(actionErrorMessage(new MailApiError(404))).toBe(e.notFound);
    expect(actionErrorMessage(new MailApiError(409))).toBe(e.conflict);
    expect(actionErrorMessage(new MailApiError(503))).toBe(e.unavailable);
    expect(actionErrorMessage(new MailApiError(500))).toBe(e.unexpected);
    expect(actionErrorMessage(new TypeError('network'))).toBe(e.unexpected);
  });
});
