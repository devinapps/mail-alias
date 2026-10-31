import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
import { fetchThreads, MailApiError } from './api';
import { mailRoutes } from './mail-routes';
import { mailStrings } from './view-route';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Cùng cách App.tsx ghép: route mail đứng trước route giữ chỗ của routes.tsx.
const open = (path: string) => {
  const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

describe('khung màn hình mail', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-3/AC-07: alias đã đăng nhập mở view "abc" thì Inbox hiện ra', async () => {
    const router = open('/mail/abc');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.inbox }).getAttribute('aria-current')).toBe('page');
  });

  it('địa chỉ /inbox (trang chủ của alias) dùng khung mail, không phải chỗ giữ chỗ', async () => {
    open('/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    expect(screen.getByRole('heading', { level: 1, name: strings.inbox.title })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: mailStrings.navLabel });
    expect(Array.from(nav.querySelectorAll('a'), (a) => a.textContent)).toEqual(Object.values(mailStrings.viewLabels));
  });

  it('mỗi view trong năm view mở được bằng địa chỉ /mail/<view>', async () => {
    open('/mail/trash');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.trash });
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.trash }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.inbox }).getAttribute('aria-current')).toBeNull();
  });

  it('client API gọi API-60 với view và cursor, và báo lỗi theo mã trạng thái', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { nextCursor: null }));
    await fetchThreads('spam', 'c1');
    expect(fetchMock).toHaveBeenCalledWith('/api/mail/threads?view=spam&cursor=c1', expect.objectContaining({ credentials: 'same-origin' }));

    fetchMock.mockResolvedValueOnce(respond(503));
    await expect(fetchThreads('inbox')).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/mail/threads?view=inbox', expect.anything());
    expect(new MailApiError(500)).toBeInstanceOf(Error);
  });

  it('phiên admin (API trả 403): khung hiện thông báo admin không có hộp thư', async () => {
    open('/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    fetchMock.mockResolvedValueOnce(respond(403));
    await act(async () => {
      await fetchThreads('inbox').catch(() => undefined);
    });
    expect((await screen.findByRole('alert')).textContent).toBe(mailStrings.adminNoMailbox);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });
});
