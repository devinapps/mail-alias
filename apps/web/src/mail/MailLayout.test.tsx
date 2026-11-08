import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { appShellStore } from '../ui/AppShell';
import { strings } from '../i18n/vi';
import { calendarRoutes } from '../calendar/calendar-routes';
import { calendarStrings } from '../calendar/CalendarScreen';
import { driveRoutes } from '../drive/drive-routes';
import { driveStrings } from '../drive/DriveScreen';
import { routes } from '../routes';
import { fetchThreads, MailApiError, searchMail } from './api';
import { MailLayout } from './MailLayout';
import { mailRoutes } from './mail-routes';
import { threadListStrings } from './thread-list-state';
import { mailStrings } from './view-route';

// Ghi lại mọi lần ThreadRow được dựng (view đang hiện, thread của dòng) để thấy cả khung hình trung gian khi đổi view; vẫn dựng ThreadRow thật.
const rowRenders = vi.hoisted(() => [] as Array<{ view: string; threadId: string }>);
vi.mock('./ThreadRow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ThreadRow')>();
  return {
    ThreadRow: (props: Parameters<typeof actual.ThreadRow>[0]) => {
      rowRenders.push({ view: props.view, threadId: props.row.threadId });
      return createElement(actual.ThreadRow, props);
    },
  };
});

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Cùng cách App.tsx ghép: route mail đứng trước route giữ chỗ của routes.tsx.
const open = (path: string) => {
  const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

// API giả: danh sách theo view của API-60 và /config.json; mọi địa chỉ khác trả 404.
const fakeApi = (input: Parameters<typeof fetch>[0]): Response => {
  const url = new URL(String(input), 'http://web.test');
  if (url.pathname === '/config.json') return respond(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
  if (url.pathname !== '/api/mail/threads') return respond(404);
  const view = url.searchParams.get('view');
  const thread = (threadId: string, subject: string) => ({
    threadId, internalDate: Date.now(), subject, snippet: 'Đoạn trích', senders: [{ name: 'X', isSelf: false }], moreSenders: 0, messageCount: 1, unread: false,
  });
  return respond(200, { threads: [thread(`${view}-1`, `Thư của ${view}`)], nextCursor: null });
};

describe('khung màn hình mail', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    rowRenders.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => fakeApi(input));
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
    appShellStore.reset();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/F-06: từ Inbox bấm "Lịch" mở màn hình lịch tuần hiện tại', async () => {
    const router = createMemoryRouter([...mailRoutes, ...calendarRoutes, ...routes], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    // SPEC-5/R-17: "Lịch" ở cột icon; năm view ở cột menu của Hộp thư.
    const calendarLink = within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getByRole('link', { name: 'Lịch' });
    expect(calendarLink.getAttribute('href')).toBe('/calendar');
    const mailboxGroup = within(screen.getByRole('navigation', { name: mailStrings.navLabel })).getByRole('group', { name: 'Hộp thư' });
    expect(within(mailboxGroup).getAllByRole('link')).toHaveLength(5);
    fireEvent.click(calendarLink);
    await screen.findByRole('button', { name: calendarStrings.today });
    expect(router.state.location.pathname).toBe('/calendar');
  });

  it('SPEC-9/F-01: từ Inbox bấm "Drive" mở My Drive', async () => {
    const router = createMemoryRouter([...mailRoutes, ...driveRoutes, ...routes], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    const driveLink = within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getByRole('link', { name: 'Drive' });
    expect(driveLink.getAttribute('href')).toBe('/drive');
    fireEvent.click(driveLink);
    const myDrive = await screen.findByRole('link', { name: driveStrings.views.folder });
    expect(myDrive.getAttribute('aria-current')).toBe('page');
    expect(router.state.location.pathname).toBe('/drive');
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
    expect(within(within(nav).getByRole('group', { name: 'Hộp thư' })).getAllByRole('link').map((a) => a.textContent)).toEqual(Object.values(mailStrings.viewLabels));
  });

  it('mỗi view trong năm view mở được bằng địa chỉ /mail/<view>', async () => {
    open('/mail/trash');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.trash });
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.trash }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.inbox }).getAttribute('aria-current')).toBeNull();
  });

  it('SPEC-3/AC-53: khung có ô tìm thư (SPEC-5/R-12) đứng ngoài điều hướng năm view; Enter mở kết quả tìm', async () => {
    const router = open('/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    const nav = screen.getByRole('navigation', { name: mailStrings.navLabel });
    const box = screen.getByRole('searchbox', { name: strings.mailSearch.link });
    expect(nav.contains(box)).toBe(false);
    fireEvent.change(box, { target: { value: 'hopdong' } });
    fireEvent.submit(box.closest('form') as HTMLFormElement);
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/search'));
  });

  it('client API tìm gọi API-80 với q và cursor, mã hóa q', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { results: [], nextCursor: null }));
    await searchMail('x OR to:b@x', 'c1');
    expect(fetchMock).toHaveBeenCalledWith('/api/mail/search?q=x+OR+to%3Ab%40x&cursor=c1', expect.objectContaining({ credentials: 'same-origin' }));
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

  it('SPEC-3/AC-07 (hành vi phụ, địa chỉ trang): /mail/inbox chuẩn hóa về /inbox và mục Inbox được đánh dấu', async () => {
    const router = open('/mail/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.getByRole('link', { name: mailStrings.viewLabels.inbox }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-3/AC-07 (hành vi phụ, SPEC-3/R-29): đường thật của phiên admin là guard chuyển về /admin, không vào khung mail và không gọi API mail', async () => {
    sessionStore.set({ ...alias, role: 'admin' });
    const router = open('/inbox');
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    await act(async () => {
      await router.navigate('/mail/spam');
    });
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(screen.queryByRole('navigation', { name: mailStrings.navLabel })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: mailStrings.viewLabels.spam })).toBeNull();
    // SPEC-6/R-12: /admin mở trang Tài khoản (gọi API quản trị); không có lời gọi API mail.
    expect(fetchMock.mock.calls.filter(([input]) => String(input).startsWith('/api/mail'))).toHaveLength(0);
  });

  it('SPEC-3/AC-07 (hành vi phụ, SPEC-3/R-29): lưới an toàn phía client khi API mail từ chối 403 dưới phiên admin thì khung hiện thông báo admin không có hộp thư', async () => {
    sessionStore.set({ ...alias, role: 'admin' });
    const router = createMemoryRouter([{ path: '/inbox', element: <MailLayout /> }], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    fetchMock.mockResolvedValueOnce(respond(403));
    await act(async () => {
      await fetchThreads('inbox').catch(() => undefined);
    });
    expect((await screen.findByRole('alert')).textContent).toBe(mailStrings.adminNoMailbox);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('SPEC-3/AC-07 (hành vi phụ): phiên alias nhận 403 không liên quan admin thì hiện lỗi chung có Thử lại, không hiện thông báo admin, và hết khi đổi route', async () => {
    open('/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    fetchMock.mockResolvedValueOnce(respond(403));
    await act(async () => {
      await fetchThreads('inbox').catch(() => undefined);
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(mailStrings.forbiddenGeneric);
    expect(screen.queryByText(mailStrings.adminNoMailbox)).toBeNull();
    expect(screen.getByRole('button', { name: mailStrings.retry })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: mailStrings.navLabel })).toBeTruthy();

    await act(async () => {
      screen.getByRole('link', { name: mailStrings.viewLabels.sent }).click();
    });
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.sent });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-3/AC-07 (hành vi phụ): Thử lại sau 403 của alias dựng lại vùng nội dung của view', async () => {
    open('/inbox');
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    fetchMock.mockResolvedValueOnce(respond(403));
    await act(async () => {
      await fetchThreads('inbox').catch(() => undefined);
    });
    await act(async () => {
      (await screen.findByRole('button', { name: mailStrings.retry })).click();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox })).toBeTruthy();
  });

  it('SPEC-3/AC-36: alias mở /inbox qua [...mailRoutes, ...routes] thấy danh sách thư lấy từ API', async () => {
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(screen.getByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox })).toBeTruthy();
    expect(screen.queryByText(threadListStrings.spamNotice)).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/mail/threads?view=inbox', expect.anything());
  });

  it('SPEC-3/AC-36: alias mở /mail/spam thấy thông báo Spam tự xóa sau 30 ngày và thư của view Spam', async () => {
    open('/mail/spam');
    await screen.findByText('Thư của spam');
    expect(screen.getByText(threadListStrings.spamNotice)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/mail/threads?view=spam', expect.anything());
  });

  it('SPEC-3/AC-36: chuyển view bằng điều hướng đổi danh sách và thông báo Spam', async () => {
    open('/mail/spam');
    await screen.findByText(threadListStrings.spamNotice);
    await act(async () => {
      screen.getByRole('link', { name: mailStrings.viewLabels.inbox }).click();
    });
    await screen.findByText('Thư của inbox');
    expect(screen.queryByText('Thư của spam')).toBeNull();
    expect(screen.queryByText(threadListStrings.spamNotice)).toBeNull();
  });

  it('SPEC-3/AC-36 (hành vi phụ, SPEC-3/R-08): đổi view không có khung hình nào hiện dòng của view cũ dưới view mới (Inbox sang Sent, Inbox sang Spam)', async () => {
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    rowRenders.length = 0;
    await act(async () => {
      await router.navigate('/mail/sent');
    });
    await screen.findByText('Thư của sent');
    expect(rowRenders.filter((r) => r.view === 'sent' && r.threadId !== 'sent-1')).toEqual([]);
    expect(screen.queryByText('Thư của inbox')).toBeNull();

    await act(async () => {
      await router.navigate('/mail/spam');
    });
    await screen.findByText('Thư của spam');
    expect(rowRenders.filter((r) => r.view === 'spam' && r.threadId !== 'spam-1')).toEqual([]);
  });

  it('SPEC-3/AC-21 (lối vào soạn thư): khung mail có nút "Soạn thư" mở màn hình soạn thư mới', async () => {
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    await act(async () => {
      screen.getByRole('link', { name: strings.compose.link }).click();
    });
    expect(router.state.location.pathname).toBe('/mail/compose');
    expect(await screen.findByLabelText(strings.compose.to)).toBeTruthy();
  });

  it('SPEC-5/AC-01 ở 1280 cột menu có nút Soạn thư rồi năm view Inbox, Sent, Spam, Trash, Imported, Inbox đang chọn; ô tìm ở thanh trên; không có thanh dưới', async () => {
    open('/inbox');
    const nav = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    const group = within(nav).getByRole('group', { name: 'Hộp thư' });
    const views = within(group).getAllByRole('link');
    expect(views.map((link) => link.textContent)).toEqual(['Inbox', 'Sent', 'Spam', 'Trash', 'Imported']);
    for (const link of views) expect(link.querySelector('svg')).not.toBeNull();
    expect(group.querySelector('a[aria-current="page"]')?.textContent).toBe('Inbox');
    const links = within(nav).getAllByRole('link');
    expect(links[0].textContent).toBe(strings.compose.link);
    expect(links[0].getAttribute('href')).toBe('/mail/compose');
    // Cột menu chỉ có menu của Hộp thư; ba ứng dụng ở cột icon.
    expect(links.map((link) => link.textContent)).toEqual([strings.compose.link, ...Object.values(mailStrings.viewLabels)]);
    const search = screen.getByTestId('mail-search');
    expect(search.querySelector('input[type="search"]')?.getAttribute('placeholder')).toBe(strings.mailSearch.link);
    expect(search.closest('header.session-bar')).not.toBeNull();
    expect(document.querySelector('.mail-nav')).toBeNull();
  });

  it('SPEC-5/AC-48 /inbox ở 1280: cột icon Hộp thư đang mở, cột menu, cột nội dung là danh sách Inbox, một thanh trên có ☰, logo, "Tìm thư", nút tài khoản', async () => {
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const rail = screen.getByRole('navigation', { name: 'Ứng dụng' });
    expect(within(rail).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', 'page'],
      ['Lịch', null],
      ['Drive', null],
    ]);
    const bars = document.querySelectorAll('header.session-bar');
    expect(bars).toHaveLength(1);
    expect(within(bars[0] as HTMLElement).getByRole('button', { name: '☰' })).toBeTruthy();
    expect(within(bars[0] as HTMLElement).getByRole('searchbox', { name: strings.mailSearch.link })).toBeTruthy();
    expect(within(bars[0] as HTMLElement).getByRole('button', { name: /Nguyen An/ })).toBeTruthy();
  });

  it('SPEC-5/AC-02 ở 375 không có thanh dưới hay nút Soạn thư nổi; bấm ☰ thì ngăn kéo có Soạn thư rồi năm view, Inbox đang chọn', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(document.querySelector('.mail-nav, .mail-compose-fab')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    const drawer = screen.getByRole('dialog');
    const menu = within(drawer).getByRole('navigation', { name: mailStrings.navLabel });
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual([strings.compose.link, ...Object.values(mailStrings.viewLabels)]);
    expect(within(menu).getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-5/AC-51 ở 375 thanh trên có ☰, logo và ô "Tìm thư"; ngăn kéo đóng nên không có cột menu mở', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    expect(within(bar).getByRole('button', { name: '☰' }).getAttribute('aria-expanded')).toBe('false');
    expect(within(bar).getByRole('img', { name: 'InApps' })).toBeTruthy();
    expect(within(bar).getByRole('searchbox', { name: strings.mailSearch.link })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('SPEC-5/AC-03 phiên admin nhận 403: khung chỉ hiện thông báo admin không có hộp thư, không có cột icon, cột menu hay nút Soạn thư', async () => {
    sessionStore.set({ ...alias, role: 'admin' });
    const router = createMemoryRouter([{ path: '/inbox', element: <MailLayout /> }], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    fetchMock.mockResolvedValueOnce(respond(403));
    await act(async () => {
      await fetchThreads('inbox').catch(() => undefined);
    });
    expect((await screen.findByRole('alert')).textContent).toBe(mailStrings.adminNoMailbox);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link', { name: strings.compose.link })).toBeNull();
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByTestId('mail-search')).toBeNull();
  });
});
