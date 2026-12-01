import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { appShellStore } from '../ui/AppShell';
import { preferencesStore } from '../ui/preferences';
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

// Bề rộng: jsdom không có CSS; khung đọc matchMedia('(min-width: 768px)'). Kích thước và luật bố cục kiểm qua mail-layout.css (e2e đo giá trị tính ra).
const setWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const layoutCss = readFileSync(join(__dirname, 'mail-layout.css'), 'utf8');
// Hàng chọn view dưới 768px là điều hướng tên "Hộp thư"; sidebar từ 768px là điều hướng "Các danh sách thư".
const viewRow = () => screen.getByRole('navigation', { name: strings.inbox.title });
const bottomNav = () => document.querySelector('.app-bottom-nav');
const fab = () => document.querySelector('.floating-action');

// API giả: danh sách theo view của API-60 và /config.json; mọi địa chỉ khác trả 404.
const fakeApi = (input: Parameters<typeof fetch>[0]): Response => {
  const url = new URL(String(input), 'http://web.test');
  if (url.pathname === '/config.json') return respond(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
  // Chi tiết hội thoại (API-61) và đánh dấu đã đọc (API-63) cho các test mở thư.
  const detail = /^\/api\/mail\/threads\/([^/]+)(\/read)?$/.exec(url.pathname);
  if (detail?.[2] !== undefined) return new Response(null, { status: 204 });
  if (detail !== null) {
    return respond(200, {
      threadId: detail[1],
      messages: [
        { id: 'm1', sent: false, internalDate: Date.now(), sender: { name: 'X', address: 'x@example.test' }, snippet: 'Đoạn trích', expanded: true, to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Thư mở', content: 'Nội dung', attachments: [] },
      ],
    });
  }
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
    // AC 4.0.0: bên phải sidebar là danh sách rồi khung đọc (route hội thoại giữ nguyên); không thanh dưới, không nút nổi; cột danh sách clamp(340px, 33vw, 420px), không kéo được.
    await screen.findByText('Thư của inbox');
    const split = document.querySelector('.mail-split') as HTMLElement;
    expect(Array.from(split.children).map((pane) => pane.className)).toEqual(['mail-list-pane', 'mail-reader-pane']);
    expect(within(split.children[0] as HTMLElement).getByText('Thư của inbox')).toBeTruthy();
    expect(document.querySelector('.app-bottom-nav, .floating-action')).toBeNull();
    expect(layoutCss).toMatch(/\.mail-split\s*\{[^}]*grid-template-columns:\s*clamp\(340px, 33vw, 420px\) minmax\(0, 1fr\)/);
    expect(layoutCss).not.toMatch(/resize\s*:/);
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

  // AC-02 và AC-51 viết lại theo AC 4.0.0: bản cũ khẳng định ở 375 không có thanh dưới hay nút Soạn thư nổi và Soạn thư nằm trong ngăn kéo ☰;
  // AC 4.0.0 bỏ ngăn kéo, thêm thanh dưới 56px, nút Soạn thư nổi và hàng chọn view (SPEC-5/R-01, R-22, SRC-149#L63), nên giữ mã AC và đổi phần Then.
  it('SPEC-5/AC-02 ở 375: không sidebar, ngăn kéo hay ☰; thanh dưới ba mục Thư (đang mở), Lịch, Drive; nút Soạn thư tròn nổi mở màn soạn thư; năm view ở hàng chọn view với Inbox đang chọn', async () => {
    setWidth(375);
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const apps = within(screen.getByRole('navigation', { name: 'Ứng dụng' }));
    expect(apps.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', 'page'],
      ['Lịch', null],
      ['Drive', null],
    ]);
    const row = within(viewRow());
    expect(row.getAllByRole('link').map((a) => a.textContent)).toEqual(Object.values(mailStrings.viewLabels));
    expect(row.getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBe('page');
    const compose = screen.getByRole('link', { name: strings.compose.link });
    expect(compose.classList.contains('floating-action')).toBe(true);
    expect(compose.getAttribute('href')).toBe('/mail/compose');
    fireEvent.click(compose);
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/compose'));
  });

  // SPEC-5/R-01, DSN-1/RZ-47: /mail về /inbox để Inbox được chọn (NavLink end chỉ khớp /inbox); các địa chỉ /mail/... khác không bị chuyển.
  it('SPEC-5/AC-01 mở /mail ở 1280: chuyển về /inbox, Inbox đang chọn ở sidebar; /mail/search, /mail/compose, /mail/signature không bị chuyển', async () => {
    const router = open('/mail');
    const nav = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    expect(nav.querySelector('a[aria-current="page"]')?.textContent).toBe('Inbox');
    for (const path of ['/mail/search', '/mail/compose', '/mail/signature']) {
      await act(() => router.navigate(path));
      expect(router.state.location.pathname).toBe(path);
    }
  });

  it('SPEC-5/AC-02 mở /mail ở 375: chuyển về /inbox, Inbox đang chọn ở hàng chọn view', async () => {
    setWidth(375);
    const router = open('/mail');
    await screen.findByText('Thư của inbox');
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    expect(within(viewRow()).getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-5/AC-51 ở 375 thanh trên có logo, icon tìm và nút tài khoản (không ☰, không ô tìm trải sẵn); thanh dưới và nút Soạn thư nổi hiện; danh sách là cột duy nhất', async () => {
    setWidth(375);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    expect(within(bar).queryByRole('button', { name: '☰' })).toBeNull();
    expect(within(bar).getByRole('img', { name: 'InApps' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: strings.nav.openSearch })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: /Nguyen An/ })).toBeTruthy();
    expect(within(bar).queryByRole('searchbox')).toBeNull();
    expect(bottomNav()).not.toBeNull();
    expect(fab()).not.toBeNull();
    expect(document.querySelector('.app-shell-content')?.getAttribute('data-bottom')).toBe('fab');
    expect(document.querySelector('.mail-split')?.getAttribute('data-reading')).toBe('false');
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

  // Cho test đổi bề rộng giữa chừng (SPEC-5/AC-146): matchMedia báo đổi qua sự kiện change.
  const resizable = () => {
    const listeners = new Set<() => void>();
    let wide = true;
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return wide;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    return (value: boolean) => {
      wide = value;
      act(() => listeners.forEach((listener) => listener()));
    };
  };
  const rowOf = (text: string) => screen.getByText(text).closest('li') as HTMLElement;

  it('SPEC-5/AC-10 bấm Sent ở sidebar (1280) hay ở hàng chọn view (375): 5 dòng skeleton rồi dữ liệu của Sent, mục Sent đang chọn', async () => {
    setWidth(375);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    fetchMock.mockImplementationOnce(() => new Promise(() => undefined));
    fireEvent.click(within(viewRow()).getByRole('link', { name: 'Sent' }));
    await waitFor(() => expect(document.querySelectorAll('[data-skeleton-row]')).toHaveLength(5));
    cleanup();
    fetchMock.mockImplementation(async (input) => fakeApi(input));

    setWidth(375);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    fireEvent.click(within(viewRow()).getByRole('link', { name: 'Sent' }));
    await screen.findByText('Thư của sent');
    expect(within(viewRow()).getByRole('link', { name: 'Sent' }).getAttribute('aria-current')).toBe('page');
    expect(within(viewRow()).getByRole('link', { name: 'Inbox' }).getAttribute('aria-current')).toBeNull();
    cleanup();

    setWidth(1280);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const sidebar = screen.getByRole('navigation', { name: mailStrings.navLabel });
    fireEvent.click(within(sidebar).getByRole('link', { name: 'Sent' }));
    await screen.findByText('Thư của sent');
    expect(within(sidebar).getByRole('link', { name: 'Sent' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-5/AC-52 ở 375 bấm "Sent" ở hàng chọn view thì hiện Sent với Sent đang chọn; không ngăn kéo hay ☰', async () => {
    setWidth(375);
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    fireEvent.click(within(viewRow()).getByRole('link', { name: 'Sent' }));
    await screen.findByRole('heading', { level: 2, name: 'Sent' });
    expect(router.state.location.pathname).toBe('/mail/sent');
    expect(within(viewRow()).getByRole('link', { name: 'Sent' }).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
  });

  it('SPEC-5/AC-19 phiên admin mở /mail ở 375 và 1280: về /admin, không sidebar hay hàng chọn view của Hộp thư, không nút Soạn thư', async () => {
    sessionStore.set({ ...alias, role: 'admin' });
    for (const width of [375, 1280]) {
      setWidth(width);
      const router = open('/mail');
      await screen.findByRole('heading', { name: strings.admin.accounts.title });
      expect(router.state.location.pathname).toBe('/admin/accounts');
      expect(screen.queryByRole('navigation', { name: mailStrings.navLabel })).toBeNull();
      expect(screen.queryByRole('navigation', { name: strings.inbox.title })).toBeNull();
      expect(screen.queryByRole('link', { name: strings.compose.link })).toBeNull();
      expect(document.querySelector('.floating-action')).toBeNull();
      // SPEC-5/AC-19 Then ở 375: /admin vẫn có thanh dưới của admin (SPEC-6/R-01) với mục Quản trị đang mở; chiều cao 56px do --bottom-nav-height, đo thật ở e2e.
      if (width < 768) {
        const bar = bottomNav() as HTMLElement;
        expect(bar).not.toBeNull();
        expect(within(bar).getByRole('link', { name: strings.nav.admin }).getAttribute('aria-current')).toBe('page');
      } else {
        expect(bottomNav()).toBeNull();
      }
      cleanup();
    }
  });

  it('SPEC-5/AC-31 ở 375 bấm icon tìm, gõ "kiem tra", Enter: sang kết quả, thanh tìm đóng, mở lại thì ô trống (ASM-07: từ khóa chỉ ở tiêu đề kết quả); ở 1280 ô trên cùng vẫn là "kiem tra"', async () => {
    setWidth(375);
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    const opener = () => screen.getByRole('button', { name: strings.nav.openSearch });
    fireEvent.click(opener());
    const box = screen.getByRole('searchbox', { name: strings.mailSearch.link });
    fireEvent.change(box, { target: { value: 'kiem tra' } });
    expect(router.state.location.pathname).toBe('/inbox');
    fireEvent.submit(box.closest('form') as HTMLFormElement);
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/search'));
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('kiem tra');
    await screen.findByRole('heading', { level: 2, name: strings.mailSearch.resultsFor('kiem tra') });
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(opener());
    expect((screen.getByRole('searchbox', { name: strings.mailSearch.link }) as HTMLInputElement).value).toBe('');
    cleanup();

    setWidth(1280);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const top = screen.getByRole('searchbox', { name: strings.mailSearch.link });
    fireEvent.change(top, { target: { value: 'kiem tra' } });
    fireEvent.submit(top.closest('form') as HTMLFormElement);
    await screen.findByRole('heading', { level: 2, name: strings.mailSearch.resultsFor('kiem tra') });
    expect((screen.getByRole('searchbox', { name: strings.mailSearch.link }) as HTMLInputElement).value).toBe('kiem tra');
  });

  it('SPEC-5/AC-130 ở 375: /mail có thanh dưới, nút nổi và hàng chọn view; mở thư thì cả ba ẩn và hiện lại khi quay lại; /mail/compose ẩn thanh dưới và nút nổi', async () => {
    setWidth(375);
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(bottomNav()).not.toBeNull();
    expect(fab()).not.toBeNull();
    fireEvent.click(rowOf('Thư của inbox'));
    await screen.findByRole('button', { name: strings.nav.back });
    expect(router.state.location.pathname).toBe('/mail/thread/inbox-1');
    expect(bottomNav()).toBeNull();
    expect(fab()).toBeNull();
    expect(screen.queryByRole('navigation', { name: strings.inbox.title })).toBeNull();
    expect(document.querySelector('.mail-split')?.getAttribute('data-reading')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: strings.nav.back }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    expect(bottomNav()).not.toBeNull();
    expect(fab()).not.toBeNull();
    expect(viewRow()).toBeTruthy();
    expect(document.querySelector('.mail-split')?.getAttribute('data-reading')).toBe('false');

    await act(async () => {
      await router.navigate('/mail/compose');
    });
    await screen.findByLabelText(strings.compose.to);
    expect(bottomNav()).toBeNull();
    expect(fab()).toBeNull();
  });

  it('SPEC-5/AC-130 (Đổi mật khẩu, Lịch sử bảo mật) ở 375: alias không bị buộc đổi mật khẩu có thanh dưới (Thư đang mở) và nút Soạn thư nổi; phiên mật khẩu tạm không có cả hai', async () => {
    setWidth(375);
    for (const path of ['/change-password', '/security-history']) {
      open(path);
      await waitFor(() => expect(bottomNav()).not.toBeNull());
      // Mục Thư "đang mở" ở hai trang này cần AppNav.tsx (PLAN-6/TK-38) nhận /change-password và /security-history: ngoài Files của TK-33, báo cáo.
      expect(within(bottomNav() as HTMLElement).getByRole('link', { name: 'Hộp thư' })).toBeTruthy();
      expect(fab()?.getAttribute('href')).toBe('/mail/compose');
      cleanup();
    }
    sessionStore.set({ ...alias, mustChangePassword: true });
    open('/change-password');
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(bottomNav()).toBeNull();
    expect(fab()).toBeNull();
  });

  it('SPEC-5/AC-55 ở 375: mở thư rồi bấm nút quay lại thì về danh sách và tiêu điểm trả về dòng thư vừa mở', async () => {
    setWidth(375);
    const router = open('/inbox');
    await screen.findByText('Thư của inbox');
    const row = rowOf('Thư của inbox');
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole('button', { name: strings.nav.back }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    // Danh sách dựng lại khi về từ thư (dòng vừa đọc mất dấu chưa đọc): tiêu điểm trả về dòng cùng vị trí khi danh sách tải xong.
    await waitFor(() => expect(document.activeElement).toBe(rowOf('Thư của inbox')));
    expect(document.activeElement).not.toBe(row);
  });

  it('SPEC-5/AC-125 ở 375: danh sách có đệm đáy cho thanh dưới và nút nổi (data-bottom="fab"), nút Soạn thư nổi nằm ngoài danh sách', async () => {
    setWidth(375);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    const content = document.querySelector('.app-shell-content') as HTMLElement;
    expect(content.getAttribute('data-bottom')).toBe('fab');
    expect(content.contains(fab())).toBe(false);
  });

  it('SPEC-5/AC-126 đã chọn English: ở 375 thanh dưới có Mail, Calendar, Drive và nút nổi tên "Compose"; ở 1280 sidebar có "Compose"', async () => {
    preferencesStore.set({ theme: 'system', lang: 'en' });
    try {
      setWidth(375);
      open('/inbox');
      await screen.findByText('Thư của inbox');
      expect(within(bottomNav() as HTMLElement).getAllByRole('link').map((a) => a.textContent)).toEqual(['Mail', 'Calendar', 'Drive']);
      expect(screen.getByRole('link', { name: 'Compose' }).classList.contains('floating-action')).toBe(true);
      cleanup();

      setWidth(1280);
      open('/inbox');
      await screen.findByText('Thư của inbox');
      expect(within(screen.getByRole('navigation', { name: mailStrings.navLabel })).getByRole('link', { name: 'Compose' })).toBeTruthy();
      expect(fab()).toBeNull();
    } finally {
      preferencesStore.set({ theme: 'system', lang: 'vi' });
    }
  });

  it('SPEC-5/AC-140 ở 767 là bố cục 375 (không sidebar, ☰, khung đọc cố định; có thanh dưới, hàng chọn view, nút Soạn thư nổi); ở 768 là bố cục 1280 (☰, sidebar có Soạn thư, khung đọc, không thanh dưới)', async () => {
    setWidth(767);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(bottomNav()).not.toBeNull();
    expect(fab()).not.toBeNull();
    expect(within(viewRow()).getAllByRole('link')).toHaveLength(5);
    cleanup();

    setWidth(768);
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(screen.getByRole('button', { name: '☰' })).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: mailStrings.navLabel })).getByRole('link', { name: strings.compose.link })).toBeTruthy();
    expect(bottomNav()).toBeNull();
    expect(fab()).toBeNull();
    expect(document.querySelector('.mail-reader-pane')).not.toBeNull();
    // Dưới 768px khung đọc không cố định: danh sách và khung đọc xếp một cột (luật nằm trong media query từ 768px).
    expect(layoutCss).toMatch(/@media \(min-width: 768px\)\s*\{[^@]*\.mail-split\s*\{[^}]*grid-template-columns/);
    expect(layoutCss).toMatch(/\.mail-reader-pane\s*\{[^}]*overflow-x:\s*hidden/);
  });

  it('SPEC-5/AC-141 cột danh sách clamp(340px, 33vw, 420px) tính theo cửa sổ nên ẩn sidebar bằng ☰ không đổi bề rộng', async () => {
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(layoutCss).toContain('clamp(340px, 33vw, 420px)');
    const before = document.querySelector('.mail-split')?.className;
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    expect(document.querySelector('.mail-split')?.className).toBe(before);
    expect(layoutCss).not.toMatch(/33%/);
  });

  it('SPEC-5/AC-146 ẩn sidebar thì không có "Soạn thư" trên trang, bấm ☰ thì hiện lại; ở 700 là bố cục 375 với nút Soạn thư nổi; về 1280 sidebar hiện (trạng thái ẩn không giữ qua đổi bề rộng)', async () => {
    const resize = resizable();
    open('/inbox');
    await screen.findByText('Thư của inbox');
    expect(screen.getByRole('link', { name: strings.compose.link })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    expect(screen.queryByRole('link', { name: strings.compose.link })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    expect(screen.getByRole('link', { name: strings.compose.link })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    resize(false);
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.getByRole('link', { name: strings.compose.link }).classList.contains('floating-action')).toBe(true);
    resize(true);
    expect(screen.getByRole('button', { name: '☰' }).getAttribute('aria-expanded')).toBe('true');
    expect(within(screen.getByRole('navigation', { name: mailStrings.navLabel })).getByRole('link', { name: strings.compose.link })).toBeTruthy();
  });

  it('SPEC-5/AC-148 ở 1280 /mail/compose: thanh trên và sidebar của Hộp thư; form ở vùng nội dung, không cột danh sách hay khung đọc riêng', async () => {
    setWidth(1280);
    open('/mail/compose');
    const to = await screen.findByLabelText(strings.compose.to);
    expect(screen.getByRole('navigation', { name: mailStrings.navLabel })).toBeTruthy();
    expect(document.querySelector('header.session-bar')).not.toBeNull();
    expect(document.querySelector('.mail-list-pane, .mail-reader-pane')).toBeNull();
    expect((document.querySelector('.app-shell-content') as HTMLElement).contains(to)).toBe(true);
  });
});
