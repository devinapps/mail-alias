import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
import { resetCompanyTimezone } from './company-config';
import { mailRoutes } from './mail-routes';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const t = strings.mailSearch;

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const hit = (n: number) => ({
  id: `m${n}`,
  threadId: `T${n}`,
  internalDate: Date.parse('2026-10-27T09:30:00+07:00'),
  subject: `Hợp đồng số ${n}`,
  snippet: `Đoạn trích ${n}`,
  from: `Khách ${n}`,
});

describe('màn hình tìm thư', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let searchStatus = 200;
  let searchCalls: URL[] = [];

  const fakeApi = (input: Parameters<typeof fetch>[0]): Response => {
    const url = new URL(String(input), 'http://web.test');
    if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
    if (url.pathname === '/api/mail/search') {
      searchCalls.push(url);
      if (searchStatus !== 200) return json(searchStatus, { error: 'x' });
      const q = url.searchParams.get('q');
      if (q === '') return json(200, { results: [], nextCursor: null });
      if (q === 'none') return json(200, { results: [], nextCursor: null });
      if (url.searchParams.get('cursor') === 'c2') return json(200, { results: [hit(21)], nextCursor: null });
      if (q === 'many') return json(200, { results: Array.from({ length: 20 }, (_, i) => hit(i + 1)), nextCursor: 'c2' });
      return json(200, { results: [hit(1), hit(2)], nextCursor: null });
    }
    if (url.pathname === '/api/mail/threads/T1') {
      return json(200, {
        threadId: 'T1',
        messages: [
          {
            id: 'm1', sent: false, internalDate: Date.now(), sender: { name: 'Khách 1', address: 'k1@example.test' }, snippet: 'Đoạn trích 1',
            expanded: true, to: ['an@example.test'], cc: [], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Hợp đồng số 1', content: 'Nội dung hopdong', attachments: [],
          },
        ],
      });
    }
    return json(404);
  };

  const open = (path: string) => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const search = (text: string) => {
    fireEvent.change(screen.getByLabelText(t.label), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: t.submit }));
  };

  beforeEach(() => {
    searchStatus = 200;
    searchCalls = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => fakeApi(input));
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-3/AC-53: tìm "hopdong" thấy kết quả từng thư; mở một kết quả vào màn hình hội thoại', async () => {
    const router = open('/inbox');
    fireEvent.click(await screen.findByRole('link', { name: t.link }));
    await screen.findByRole('heading', { level: 2, name: t.title });
    expect(router.state.location.pathname).toBe('/mail/search');
    search('hopdong');
    const link = await screen.findByRole('link', { name: 'Hợp đồng số 1' });
    expect(screen.getByText('Hợp đồng số 2')).toBeTruthy();
    expect(screen.getByText('Khách 1')).toBeTruthy();
    expect(screen.getByText('Đoạn trích 1')).toBeTruthy();
    expect(searchCalls.at(-1)?.searchParams.get('q')).toBe('hopdong');
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/thread/T1'));
    expect(router.state.location.search).toContain('focus=m1');
    await screen.findByText('Nội dung hopdong');
  });

  it('SPEC-3/AC-53: địa chỉ /mail/search?q=... tự tìm, không bị coi là tên view', async () => {
    const router = open('/mail/search?q=x%20OR%20to%3Ab%40x');
    await screen.findByRole('heading', { level: 2, name: t.title });
    await screen.findByRole('link', { name: 'Hợp đồng số 1' });
    expect(router.state.location.pathname).toBe('/mail/search');
    expect(searchCalls[0]?.searchParams.get('q')).toBe('x OR to:b@x');
    expect((screen.getByLabelText(t.label) as HTMLInputElement).value).toBe('x OR to:b@x');
  });

  it('SPEC-3/AC-53: trang đầy 20 kết quả có Load more, trang sau gửi lại q cùng cursor', async () => {
    open('/mail/search?q=many');
    await screen.findByRole('link', { name: 'Hợp đồng số 20' });
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: t.loadMore }));
    await screen.findByRole('link', { name: 'Hợp đồng số 21' });
    expect(screen.getAllByRole('listitem')).toHaveLength(21);
    const last = searchCalls.at(-1);
    expect(last?.searchParams.get('q')).toBe('many');
    expect(last?.searchParams.get('cursor')).toBe('c2');
    expect(screen.queryByRole('button', { name: t.loadMore })).toBeNull();
  });

  it('SPEC-3/AC-53: không có kết quả thì báo trạng thái rỗng', async () => {
    open('/mail/search?q=none');
    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('SPEC-3/AC-53: ô tìm trống không gọi API', async () => {
    open('/mail/search');
    await screen.findByRole('heading', { level: 2, name: t.title });
    search('   ');
    expect(searchCalls).toHaveLength(0);
    expect(screen.queryByText(t.empty)).toBeNull();
  });

  it('SPEC-3/AC-53: quá 200 ký tự thì báo và không gọi API', async () => {
    open('/mail/search');
    await screen.findByRole('heading', { level: 2, name: t.title });
    search('a'.repeat(201));
    await screen.findByText(t.tooLong);
    expect(searchCalls).toHaveLength(0);
  });

  it.each([
    [400, t.errors.badRequest],
    [503, t.errors.unavailable],
    [500, t.errors.unexpected],
  ])('SPEC-3/AC-53: API trả %i thì hiện câu lỗi, không hiện kết quả rỗng', async (status, message) => {
    searchStatus = status;
    open('/mail/search?q=hopdong');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(message);
    expect(screen.queryByText(t.empty)).toBeNull();
    searchStatus = 200;
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t.tryAgain }));
    });
    await screen.findByRole('link', { name: 'Hợp đồng số 1' });
  });
});
