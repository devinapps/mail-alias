import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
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
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/F-06: từ Inbox bấm "Lịch" mở màn hình lịch tuần hiện tại', async () => {
    const router = createMemoryRouter([...mailRoutes, ...calendarRoutes, ...routes], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    const nav = screen.getByRole('navigation', { name: mailStrings.navLabel });
    const calendarLink = within(nav).getByRole('link', { name: 'Lịch' });
    expect(calendarLink.getAttribute('href')).toBe('/calendar');
    // "Lịch" ngang cấp "Hộp thư"; năm view là mục con của nhóm "Hộp thư".
    const mailboxGroup = within(nav).getByRole('group', { name: 'Hộp thư' });
    expect(within(mailboxGroup).getAllByRole('link')).toHaveLength(5);
    expect(mailboxGroup.contains(calendarLink)).toBe(false);
    fireEvent.click(calendarLink);
    await screen.findByRole('button', { name: calendarStrings.today });
    expect(router.state.location.pathname).toBe('/calendar');
  });

  it('SPEC-9/F-01: từ Inbox bấm "Drive" mở My Drive', async () => {
    const router = createMemoryRouter([...mailRoutes, ...driveRoutes, ...routes], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { level: 2, name: mailStrings.viewLabels.inbox });
    const nav = screen.getByRole('navigation', { name: mailStrings.navLabel });
    const driveLink = within(nav).getByRole('link', { name: 'Drive' });
    expect(driveLink.getAttribute('href')).toBe('/drive');
    // "Drive" ngang cấp "Hộp thư" và "Lịch"; nhóm "Hộp thư" vẫn đúng năm view.
    const mailboxGroup = within(nav).getByRole('group', { name: 'Hộp thư' });
    expect(within(mailboxGroup).getAllByRole('link')).toHaveLength(5);
    expect(mailboxGroup.contains(driveLink)).toBe(false);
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
    await screen.findByRole('heading', { name: strings.admin.title });
    expect(router.state.location.pathname).toBe('/admin');
    await act(async () => {
      await router.navigate('/mail/spam');
    });
    await screen.findByRole('heading', { name: strings.admin.title });
    expect(router.state.location.pathname).toBe('/admin');
    expect(screen.queryByRole('navigation', { name: mailStrings.navLabel })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: mailStrings.viewLabels.spam })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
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

  it('SPEC-5/AC-01 khung có năm view đúng thứ tự Inbox, Sent, Spam, Trash, Imported, ô tìm kiếm trên cùng và nút Soạn thư', async () => {
    open('/inbox');
    const nav = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    const group = within(nav).getByRole('group', { name: 'Hộp thư' });
    const views = within(group).getAllByRole('link');
    expect(views.map((link) => link.textContent)).toEqual(['Inbox', 'Sent', 'Spam', 'Trash', 'Imported']);
    // SRC-39 nav w1280: mỗi view có icon.
    for (const link of views) expect(link.querySelector('svg')).not.toBeNull();
    expect(group.querySelector('a[aria-current="page"]')?.textContent).toBe('Inbox');
    // SRC-60#L22: AppNav trong thanh bên có ba mục, Hộp thư đang mở.
    const apps = within(nav)
      .getAllByRole('link')
      .filter((link) => !group.contains(link) && link.textContent !== strings.compose.link);
    expect(apps.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', '/inbox', 'page'],
      ['Lịch', '/calendar', null],
      ['Drive', '/drive', null],
    ]);
    const search = screen.getByTestId('mail-search');
    expect(search.querySelector('input[type="search"]')?.getAttribute('placeholder')).toBe(strings.mailSearch.link);
    expect(screen.getByRole('link', { name: strings.compose.link }).getAttribute('href')).toBe('/mail/compose');
    // Ô tìm kiếm đứng trước thanh điều hướng trong DOM để ở trên cùng khi bố cục một cột (375).
    expect(search.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('SPEC-5/AC-01 nút Soạn thư nằm trong nav ứng dụng ngay sau mục Hộp thư, trước năm view (SRC-61#L24)', async () => {
    open('/inbox');
    const nav = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    const inbox = within(nav).getByRole('link', { name: 'Hộp thư' });
    const compose = within(nav).getByRole('link', { name: strings.compose.link });
    const group = within(nav).getByRole('group', { name: 'Hộp thư' });
    expect(inbox.compareDocumentPosition(compose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(compose.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('SPEC-5/AC-03 phiên admin nhận 403: khung chỉ hiện thông báo admin không có hộp thư, không có sidebar, thanh dưới hay nút Soạn thư', async () => {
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
    expect(screen.queryByTestId('mail-search')).toBeNull();
  });
});
