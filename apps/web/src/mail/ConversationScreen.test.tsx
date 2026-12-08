import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { routes } from '../routes';
import { resetCompanyTimezone } from './company-config';
import { conversationPath, conversationStrings } from './conversation-state';
import { mailRoutes } from './mail-routes';
import { threadListStrings } from './thread-list-state';
import { mailViews } from './view-route';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const HOUR = 3_600_000;
const sender = (name: string) => ({ name, address: `${name.toLowerCase()}@example.test` });

// Hội thoại của AC-18: thư 1 nhận từ X, thư 2 alias gửi, thư 3 nhận từ X; server trả từ cũ tới mới.
const THREAD = 'T1';
const attachment = { id: '1', name: 'bao-gia.pdf', size: 2048, mimeType: 'application/pdf' };
const bodies: Record<string, { id: string; content: string; contentType?: string; attachments: unknown[] }> = {
  m1: { id: 'm1', content: 'Nội dung thư 1', attachments: [attachment] },
  m2: { id: 'm2', content: 'Nội dung thư 2', attachments: [] },
};
const stored = [
  { id: 'm1', sent: false, internalDate: Date.now() - 5 * HOUR, sender: sender('X'), snippet: 'Đoạn trích thư 1' },
  { id: 'm2', sent: true, internalDate: Date.now() - 4 * HOUR, sender: sender('Tôi'), snippet: 'Đoạn trích thư 2' },
  { id: 'm3', sent: false, internalDate: Date.now() - 2 * HOUR, sender: sender('X'), snippet: 'Đoạn trích thư 3' },
];
const expandedFields = (id: string) => ({
  to: ['an@example.test'],
  cc: ['cc@example.test'],
  date: 'Tue, 27 Oct 2026 09:30:00 +0700',
  subject: 'Báo giá tháng 10',
  content: `Nội dung thư ${id.slice(1)}`,
  attachments: id === 'm3' ? [{ id: '2', name: 'hop-dong.docx', size: 1_572_864, mimeType: 'application/msword' }] : [],
});
const detailFor = (focus: string | null) => {
  const open = focus ?? 'm3';
  return { threadId: THREAD, messages: stored.map((m) => ({ ...m, expanded: m.id === open, ...(m.id === open && expandedFields(m.id)) })) };
};

interface Server {
  linkStatus?: number;
  unread: boolean;
  readStatus: number;
  threadStatus: number;
  calls: string[];
  invitation?: unknown;
  m3Attachments?: unknown[];
}

describe('màn hình hội thoại', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let server: Server;

  const listRow = () => ({
    threadId: THREAD,
    internalDate: Date.now(),
    subject: 'Báo giá tháng 10',
    snippet: 'Đoạn trích thư 3',
    senders: [{ name: 'X', isSelf: false }],
    moreSenders: 0,
    messageCount: 3,
    unread: server.unread,
  });

  // API giả có trạng thái: thread/read/unread/body của API-61..64 và danh sách API-60. Id lạ trả 404 cùng một thân.
  const fakeApi = (input: Parameters<typeof fetch>[0], init?: RequestInit): Response => {
    const url = new URL(String(input), 'http://web.test');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
    server.calls.push(`${method} ${url.pathname}${url.search}`);
    if (url.pathname === '/api/mail/threads') return json(200, { threads: [listRow()], nextCursor: null });
    const thread = /^\/api\/mail\/threads\/([^/]+)(?:\/(read|unread))?$/.exec(url.pathname);
    if (thread) {
      const [, id, action] = thread;
      if (id !== THREAD) return json(404, { error: 'not found' });
      if (action === 'read') {
        if (server.readStatus !== 204) return json(server.readStatus);
        server.unread = false;
        return new Response(null, { status: 204 });
      }
      if (action === 'unread') {
        server.unread = true;
        return new Response(null, { status: 204 });
      }
      // API-61 mới: `view` bắt buộc và đúng một trong năm view, thiếu hay sai thì 400.
      if (!(mailViews as readonly (string | null)[]).includes(url.searchParams.get('view'))) return json(400, { error: 'bad view' });
      const focus = url.searchParams.get('focus');
      if (focus !== null && !stored.some((m) => m.id === focus)) return json(404, { error: 'not found' });
      if (server.threadStatus !== 200) return json(server.threadStatus);
      const detail = detailFor(focus);
      return json(200, {
        ...detail,
        ...(server.invitation === undefined ? {} : { invitation: server.invitation }),
        messages: detail.messages.map((m) => (m.id === 'm3' && server.m3Attachments !== undefined ? { ...m, attachments: server.m3Attachments } : m)),
      });
    }
    // PLAN-4/TK-43: link ký tải đính kèm.
    const link = /^\/api\/mail\/messages\/([^/]+)\/attachments\/([^/]+)\/link$/.exec(url.pathname);
    if (link && method === 'POST') return (server.linkStatus ?? 200) === 200 ? json(200, { url: `/api/files/tok-${link[1]}-${link[2]}` }) : json(server.linkStatus as number);
    const body = /^\/api\/mail\/messages\/([^/]+)\/body$/.exec(url.pathname);
    if (body) return bodies[body[1] as string] ? json(200, bodies[body[1] as string]) : json(404, { error: 'not found' });
    return json(404);
  };

  // Cùng cách App.tsx ghép: route mail đứng trước route giữ chỗ của routes.tsx.
  const open = (path: string) => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const cards = () => screen.findAllByRole('article');
  const callsOf = (prefix: string) => server.calls.filter((call) => call.startsWith(prefix));

  beforeEach(() => {
    server = { unread: true, readStatus: 204, threadStatus: 200, calls: [] };
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => fakeApi(input, init));
    vi.stubGlobal('fetch', fetchMock);
    resetCompanyTimezone();
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  // PLAN-6/TK-18, SRC-60#L23: nút quay lại danh sách của view đang xem.
  it('SPEC-5/AC-11 nút "Quay lại" trên màn đọc thư đưa về danh sách của view đang xem', async () => {
    const router = open(conversationPath(THREAD, undefined, 'spam'));
    await cards();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/spam'));
  });

  it('SPEC-3/AC-18: hội thoại 3 thư hiện 3 thẻ từ cũ tới mới, chỉ thẻ thư 3 mở rộng; bấm thư 1 hiện nội dung và đính kèm; chỉ thư 2 có "Sent"', async () => {
    open(conversationPath(THREAD));
    const [first, second, third] = await cards();
    expect(await screen.findAllByRole('article')).toHaveLength(3);
    expect(callsOf('GET /api/mail/threads/T1')[0]).toBe('GET /api/mail/threads/T1?view=inbox');

    // Thứ tự thẻ theo thư cũ tới mới.
    expect([first, second, third].map((card) => within(card as HTMLElement).getByTestId('sender').textContent)).toEqual(['X', 'Tôi', 'X']);
    // Chỉ thẻ 3 mở rộng, có From, To, Cc, ngày, nội dung và đính kèm.
    const headerOf = (card?: HTMLElement) => within(card as HTMLElement).getByTestId('toggle');
    expect([first, second, third].map((card) => headerOf(card).getAttribute('aria-expanded'))).toEqual(['false', 'false', 'true']);
    expect(within(third as HTMLElement).getByText('Nội dung thư 3')).toBeTruthy();
    expect(within(third as HTMLElement).getByTestId('from').textContent).toContain('x@example.test');
    expect(within(third as HTMLElement).getByTestId('to').textContent).toContain('an@example.test');
    expect(within(third as HTMLElement).getByTestId('cc').textContent).toContain('cc@example.test');
    expect(within(third as HTMLElement).getByTestId('date').textContent).toContain('27 Oct 2026');
    // SPEC-5/R-14 (0.6.0): tên, kích thước và kiểu đính kèm (SPEC-3/R-20) nằm trên thẻ tệp; kiểu ở title của biểu tượng.
    const file = within(third as HTMLElement).getByTestId('attachment-card');
    expect(within(file).getByText('hop-dong.docx')).toBeTruthy();
    expect(file.textContent).toContain('1,5 MB');
    expect(file.querySelector('[title="application/msword"]')).not.toBeNull();
    // Thẻ thu gọn chỉ có người gửi, thời gian và snippet; chưa có nội dung.
    expect(within(first as HTMLElement).getByText('Đoạn trích thư 1')).toBeTruthy();
    expect(within(first as HTMLElement).getByTestId('time').textContent).toBe('5 giờ trước');
    expect(screen.queryByText('Nội dung thư 1')).toBeNull();
    expect(screen.queryByText(/bao-gia\.pdf/)).toBeNull();

    // Bấm thẻ thư 1: nội dung và đính kèm của chính thư đó hiện ra; thẻ khác giữ nguyên.
    await act(async () => {
      headerOf(first).click();
    });
    await within(first as HTMLElement).findByText('Nội dung thư 1');
    const firstFile = within(first as HTMLElement).getByTestId('attachment-card');
    expect(within(firstFile).getByText('bao-gia.pdf')).toBeTruthy();
    expect(firstFile.textContent).toContain('2 KB');
    expect(firstFile.querySelector('[title="application/pdf"]')).not.toBeNull();
    expect(headerOf(first).getAttribute('aria-expanded')).toBe('true');
    expect(headerOf(second).getAttribute('aria-expanded')).toBe('false');
    expect(callsOf('GET /api/mail/messages')).toEqual(['GET /api/mail/messages/m1/body']);

    // Chỉ thư 2 (alias gửi) có nhãn "Sent".
    expect([first, second, third].map((card) => within(card as HTMLElement).queryByText(conversationStrings.sent) !== null)).toEqual([false, true, false]);
    expect(screen.getAllByRole('article').flatMap((card) => within(card).queryAllByText(conversationStrings.sent))).toHaveLength(1);
  });

  it('SPEC-3/AC-18: bấm thẻ thư thu gọn lần nữa thì thu gọn lại, không tải nội dung lần hai', async () => {
    open(conversationPath(THREAD));
    const [first] = await cards();
    const header = within(first as HTMLElement).getByTestId('toggle');
    await act(async () => header.click());
    await within(first as HTMLElement).findByText('Nội dung thư 1');
    await act(async () => header.click());
    expect(screen.queryByText('Nội dung thư 1')).toBeNull();
    await act(async () => header.click());
    await within(first as HTMLElement).findByText('Nội dung thư 1');
    expect(callsOf('GET /api/mail/messages')).toHaveLength(1);
  });

  it('SPEC-3/AC-18: lỗi tải nội dung một thư hiện "Try again" ngay trong thẻ và thử lại được', async () => {
    const original = bodies.m1;
    delete bodies.m1;
    try {
      open(conversationPath(THREAD));
      const [first] = await cards();
      await act(async () => within(first as HTMLElement).getByTestId('toggle').click());
      const retry = await within(first as HTMLElement).findByRole('button', { name: conversationStrings.tryAgain });
      expect(within(first as HTMLElement).getByText(conversationStrings.bodyError)).toBeTruthy();
      bodies.m1 = original as NonNullable<typeof original>;
      await act(async () => retry.click());
      await within(first as HTMLElement).findByText('Nội dung thư 1');
      expect(within(first as HTMLElement).queryByRole('button', { name: conversationStrings.tryAgain })).toBeNull();
    } finally {
      bodies.m1 = original as NonNullable<typeof original>;
    }
  });

  it('SPEC-3/AC-19: link tới thư của alias khác hiện "This message is not available." và không gọi đánh dấu đã đọc; hội thoại tải lỗi hiện "Try again", không hiện hội thoại rỗng', async () => {
    open(conversationPath('other-alias-thread'));
    await screen.findByText('This message is not available.');
    expect(screen.queryByRole('button', { name: conversationStrings.tryAgain })).toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
    expect(callsOf('POST')).toEqual([]);
    cleanup();

    server.threadStatus = 503;
    open(conversationPath(THREAD));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('This message is not available.')).toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
    expect(callsOf('POST')).toEqual([]);
    server.threadStatus = 200;
    await act(async () => retry.click());
    expect(await cards()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('SPEC-3/AC-19: hội thoại trả phản hồi sai hình dạng cũng hiện "Try again"', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      return url.pathname === '/api/mail/threads/T1' ? json(200, { threadId: THREAD, messages: [] }) : fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('SPEC-3/AC-69: link của thư 1 mở hội thoại với thư 1 mở rộng; "999999" và "@@" hiện đúng cùng câu "This message is not available."', async () => {
    open(conversationPath(THREAD, 'm1'));
    const [first, second, third] = await cards();
    expect(callsOf('GET /api/mail/threads/T1')).toEqual(['GET /api/mail/threads/T1?view=inbox&focus=m1']);
    const expandedOf = (card?: HTMLElement) => within(card as HTMLElement).getByTestId('toggle').getAttribute('aria-expanded');
    expect([first, second, third].map(expandedOf)).toEqual(['true', 'false', 'false']);
    expect(within(first as HTMLElement).getByText('Nội dung thư 1')).toBeTruthy();
    cleanup();

    const notAvailable: string[] = [];
    for (const path of [conversationPath('999999'), conversationPath('@@'), conversationPath(THREAD, '999999'), conversationPath(THREAD, '@@')]) {
      open(path);
      notAvailable.push((await screen.findByText(/not available/)).textContent ?? '');
      expect(screen.queryByRole('article')).toBeNull();
      cleanup();
    }
    expect(notAvailable).toEqual(Array(4).fill('This message is not available.'));
    // Id thô "@@" tới server ở dạng đã mã hóa.
    expect(callsOf('GET /api/mail/threads/%40%40')).toEqual(['GET /api/mail/threads/%40%40?view=inbox']);
  });

  it('SPEC-3/AC-30: mở hội thoại gọi đánh dấu đã đọc sau khi tải xong; danh sách mất dấu chưa đọc; Mark unread trả dấu về và còn sau khi tải lại trang', async () => {
    const router = open('/inbox');
    await screen.findByRole('img', { name: threadListStrings.unread });
    await act(async () => {
      screen.getByText('Báo giá tháng 10').click();
    });
    await cards();
    await waitFor(() => expect(server.unread).toBe(false));
    // API-61 xong rồi mới gọi API-63, đúng một lần.
    const trail = server.calls.filter((call) => call.includes('/api/mail/threads/'));
    expect(trail).toEqual(['GET /api/mail/threads/T1?view=inbox', 'POST /api/mail/threads/T1/read']);

    // Dấu chưa đọc mất ở danh sách.
    await act(async () => {
      screen.getByRole('link', { name: 'Inbox' }).click();
    });
    await screen.findByText('Báo giá tháng 10');
    expect(screen.queryByRole('img', { name: threadListStrings.unread })).toBeNull();

    // Mở lại, chọn Mark unread: gọi API-64, về danh sách đã mở hội thoại, dấu chưa đọc trở lại.
    await act(async () => {
      screen.getByText('Báo giá tháng 10').click();
    });
    await cards();
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    await screen.findByRole('img', { name: threadListStrings.unread });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(callsOf('POST /api/mail/threads/T1/unread')).toHaveLength(1);
    expect(server.unread).toBe(true);

    // Tải lại trang (router mới): trạng thái lấy từ server nên dấu vẫn còn.
    cleanup();
    open('/inbox');
    await screen.findByRole('img', { name: threadListStrings.unread });
  });

  it('SPEC-3/AC-30: đánh dấu đã đọc lỗi thì hội thoại vẫn hiện, vẫn chưa đọc, và lần mở sau đánh dấu lại', async () => {
    server.readStatus = 503;
    open('/inbox');
    await screen.findByRole('img', { name: threadListStrings.unread });
    await act(async () => {
      screen.getByText('Báo giá tháng 10').click();
    });
    expect(await cards()).toHaveLength(3);
    await waitFor(() => expect(callsOf('POST /api/mail/threads/T1/read')).toHaveLength(1));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(server.unread).toBe(true);
    await act(async () => {
      screen.getByRole('link', { name: 'Inbox' }).click();
    });
    await screen.findByRole('img', { name: threadListStrings.unread });

    server.readStatus = 204;
    await act(async () => {
      screen.getByText('Báo giá tháng 10').click();
    });
    await cards();
    await waitFor(() => expect(server.unread).toBe(false));
    expect(callsOf('POST /api/mail/threads/T1/read')).toHaveLength(2);
  });

  it('SPEC-3/AC-30: Mark unread bị lỗi thì ở lại hội thoại, báo lỗi và cho bấm lại', async () => {
    const router = open(conversationPath(THREAD));
    await cards();
    await waitFor(() => expect(callsOf('POST /api/mail/threads/T1/read')).toHaveLength(1));
    fetchMock.mockImplementationOnce(async () => json(503));
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(conversationStrings.markUnreadError);
    expect(router.state.location.pathname).toBe(conversationPath(THREAD));
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inbox'));
    expect(server.unread).toBe(true);
  });

  it('SPEC-3/AC-30: Mark unread từ hội thoại mở ở view Spam đưa về view Spam, không về Inbox', async () => {
    const router = open('/mail/spam');
    const link = await screen.findByText('Báo giá tháng 10');
    await act(async () => link.click());
    await cards();
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/mail/spam'));
    await screen.findByText(threadListStrings.spamNotice);
  });

  it('SPEC-3/R-16: Mark unread bấm khi đánh dấu đã đọc còn chưa xong thì gọi sau đánh dấu đã đọc, trạng thái cuối là chưa đọc', async () => {
    let releaseRead: () => void = () => {};
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1/read') await new Promise<void>((resolve) => (releaseRead = resolve));
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    await cards();
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    expect(callsOf('POST')).toEqual([]);
    await act(async () => releaseRead());
    await waitFor(() => expect(callsOf('POST')).toEqual(['POST /api/mail/threads/T1/read', 'POST /api/mail/threads/T1/unread']));
    expect(server.unread).toBe(true);
  });

  it('SPEC-3/AC-48: tên người gửi, địa chỉ, tiêu đề, snippet và tên tệp chứa "<script>" hiện dạng văn bản, không phần tử nào được tạo; link https trong nội dung mở tab mới an toàn', async () => {
    const evil = '<script>window.__pwn=1</script>';
    const detail = detailFor(null);
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1' && (init?.method ?? 'GET') === 'GET') {
        return json(200, {
          ...detail,
          messages: detail.messages.map((m) => ({
            ...m,
            sender: { name: evil, address: 'x<b>@example.test' },
            snippet: evil,
            ...(m.expanded && {
              subject: evil,
              content: '<p onclick="window.__pwn=1">Xem <a href="https://x.com/a">link</a> <a href="javascript:alert(1)">js</a><img src=x onerror="window.__pwn=1"></p>',
              contentType: 'html',
              attachments: [{ id: '9', name: evil, size: 10, mimeType: 'text/plain' }],
            }),
          })),
        });
      }
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    const list = await cards();
    const third = list[2] as HTMLElement;
    expect(within(third).getByTestId('sender').textContent).toBe(evil);
    expect(within(third).getByTestId('from').textContent).toContain(`${evil} (x<b>@example.test)`);
    expect(within(list[0] as HTMLElement).getByTestId('snippet').textContent).toBe(evil);
    expect(screen.getByRole('heading', { level: 2, name: evil }).textContent).toBe(evil);
    expect(within(third).getByRole('list', { name: conversationStrings.attachments }).textContent).toContain(evil);
    // Logo InApps của thanh phiên (SPEC-5/R-09) là img hợp lệ ngoài vùng hội thoại; mọi giá trị người gửi nằm trong section.conversation.
    expect(document.body.querySelector('section.conversation')!.querySelector('script, img, b')).toBeNull();
    expect(document.body.querySelector('script')).toBeNull();
    const content = within(third).getByTestId('content');
    expect(content.querySelector('[onclick], img')).toBeNull();
    const link = within(content).getByRole('link', { name: 'link' });
    expect(link.getAttribute('href')).toBe('https://x.com/a');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(within(content).queryByRole('link', { name: 'js' })).toBeNull();
    expect(content.textContent).toContain('js');
  });

  it('SPEC-3/AC-49: thư contentType html hiện thẻ đã làm sạch, thư contentType text hiện link; thiếu contentType coi là văn bản; mở thư thu gọn lấy contentType từ body', async () => {
    const detail = detailFor(null);
    bodies.m1 = { id: 'm1', content: '<div>Dòng 1</div><div><b>Dòng 2</b></div>', contentType: 'html', attachments: [] };
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1' && (init?.method ?? 'GET') === 'GET') {
        return json(200, { ...detail, messages: detail.messages.map((m) => (m.expanded ? { ...m, content: 'See https://x.com/a.', contentType: 'text' } : m)) });
      }
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    const list = await cards();
    const third = list[2] as HTMLElement;
    expect(within(third).getByRole('link', { name: 'https://x.com/a' }).getAttribute('href')).toBe('https://x.com/a');
    expect(within(third).getByTestId('content').textContent).toBe('See https://x.com/a.');
    await act(async () => {
      within(list[0] as HTMLElement).getByTestId('toggle').click();
    });
    const first = within((await cards())[0] as HTMLElement);
    await waitFor(() => expect(first.getByTestId('content').querySelectorAll('div > div')).toHaveLength(2));
    expect(first.getByTestId('content').querySelector('b')?.textContent).toBe('Dòng 2');
    bodies.m1 = { id: 'm1', content: 'Nội dung thư 1', attachments: [attachment] };
  });

  it('SPEC-3/AC-50: link docs.google.com trong thư mở trình xem Drive của app, docs.google.com.evil.test mở như link ngoài tab mới', async () => {
    const detail = detailFor(null);
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1' && (init?.method ?? 'GET') === 'GET') {
        return json(200, {
          ...detail,
          messages: detail.messages.map((m) => (m.expanded ? { ...m, content: 'https://docs.google.com/document/d/abc https://docs.google.com.evil.test/x' } : m)),
        });
      }
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    const content = within(((await cards())[2] as HTMLElement)).getByTestId('content');
    const [doc, evil] = within(content).getAllByRole('link');
    expect(doc?.getAttribute('href')).toBe(`/drive/view?url=${encodeURIComponent('https://docs.google.com/document/d/abc')}`);
    expect(doc?.getAttribute('target')).toBeNull();
    expect(evil?.getAttribute('href')).toBe('https://docs.google.com.evil.test/x');
    expect(evil?.getAttribute('target')).toBe('_blank');
  });

  it('SPEC-3/R-09: nội dung văn bản thuần (contentType text hay thiếu) hiện dạng văn bản, mã HTML trong nội dung không được dựng thành thẻ', async () => {
    const hostile = '<img src=x onerror=alert(1)><b>đậm</b>';
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1' && (init?.method ?? 'GET') === 'GET') {
        const detail = detailFor(null);
        return json(200, { ...detail, messages: detail.messages.map((m) => (m.expanded ? { ...m, content: hostile } : m)) });
      }
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    const third = (await cards())[2] as HTMLElement;
    expect(within(third).getByTestId('content').textContent).toBe(hostile);
    expect(third.querySelector('img, b')).toBeNull();
  });

  it('SPEC-3/AC-18 (hành vi phụ, API-61): request chi tiết hội thoại luôn mang view; mở từ danh sách Spam gửi view=spam, bấm dòng có view trong URL và tải lại trang giữ view', async () => {
    const router = open('/mail/spam');
    const link = await screen.findByText('Báo giá tháng 10');
    await act(async () => link.click());
    await cards();
    expect(callsOf('GET /api/mail/threads/T1')).toEqual(['GET /api/mail/threads/T1?view=spam']);
    expect(router.state.location.pathname).toBe(conversationPath(THREAD));
    expect(new URLSearchParams(router.state.location.search).get('view')).toBe('spam');

    // Tải lại trang: router mới chỉ có URL, không có state của link.
    const reloaded = router.state.location.pathname + router.state.location.search;
    cleanup();
    server.calls.length = 0;
    const second = open(reloaded);
    await cards();
    // SPEC-5/AC-157: sau khi bấm dòng URL mang ?focus=<id thư mới nhất> (m3), nên tải lại gửi cả focus.
    expect(callsOf('GET /api/mail/threads/T1')).toEqual(['GET /api/mail/threads/T1?view=spam&focus=m3']);
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    await waitFor(() => expect(second.state.location.pathname).toBe('/mail/spam'));
  });

  it('SPEC-3/AC-69 (hành vi phụ, API-61): link có view và focus gửi cả hai; view lạ hay thiếu trong URL dùng inbox', async () => {
    open(`${conversationPath(THREAD, 'm1')}&view=trash`);
    await cards();
    expect(callsOf('GET /api/mail/threads/T1')).toEqual(['GET /api/mail/threads/T1?view=trash&focus=m1']);
    cleanup();
    server.calls.length = 0;

    for (const search of ['?view=bogus', '?view=INBOX', '?view=', '']) {
      open(`/mail/thread/T1${search}`);
      await cards();
      expect(callsOf('GET /api/mail/threads/T1'), search).toEqual(['GET /api/mail/threads/T1?view=inbox']);
      cleanup();
      server.calls.length = 0;
    }
  });

  it('SPEC-3/AC-30 (hành vi phụ): người dùng rời hội thoại trước khi Mark unread xong thì không bị kéo về danh sách', async () => {
    let releaseUnread: () => void = () => {};
    let unreadRequested = false;
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1/unread') {
        unreadRequested = true;
        await new Promise<void>((resolve) => (releaseUnread = resolve));
      }
      return fakeApi(input, init);
    });
    const router = open(conversationPath(THREAD));
    await cards();
    await waitFor(() => expect(callsOf('POST /api/mail/threads/T1/read')).toHaveLength(1));
    await act(async () => {
      screen.getByRole('button', { name: conversationStrings.markUnread }).click();
    });
    await waitFor(() => expect(unreadRequested).toBe(true));
    await act(async () => {
      screen.getByRole('link', { name: 'Sent' }).click();
    });
    await screen.findByRole('heading', { level: 2, name: 'Sent' });
    await act(async () => releaseUnread());
    await waitFor(() => expect(server.unread).toBe(true));
    expect(router.state.location.pathname).toBe('/mail/sent');
  });

  it('SPEC-3/AC-19 (hành vi phụ): thư có internalDate ngoài phạm vi ngày giờ (1e20) hiện "Try again", ứng dụng không bị trắng', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/threads/T1' && (init?.method ?? 'GET') === 'GET') {
        const detail = detailFor(null);
        return json(200, { ...detail, messages: detail.messages.map((m, index) => (index === 0 ? { ...m, internalDate: 1e20 } : m)) });
      }
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    await screen.findByRole('button', { name: conversationStrings.tryAgain });
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('SPEC-3/AC-26 (lối vào trả lời): thẻ thư mở rộng có Reply, Reply all, Forward; thẻ thu gọn không có', async () => {
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    for (const name of ['Reply', 'Reply all', 'Forward']) expect(card.getByRole('button', { name })).toBeTruthy();
    expect(within((await cards())[0] as HTMLElement).queryByRole('button', { name: 'Reply' })).toBeNull();
  });

  // PLAN-6/TK-12, SPEC-5/R-13 (0.5.0): ba nút ở cuối nội dung thư, thay cho liên kết chữ.
  it('SPEC-5/AC-35 ba nút Reply, Reply all, Forward nằm sau nội dung thư, không còn liên kết chữ; Reply là nút chính', async () => {
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    const content = card.getByTestId('content');
    const reply = card.getByRole('button', { name: 'Reply' });
    for (const name of ['Reply', 'Reply all', 'Forward']) {
      expect(content.compareDocumentPosition(card.getByRole('button', { name })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(card.queryByRole('link', { name })).toBeNull();
    }
    expect(reply.getAttribute('data-variant')).toBe('primary');
    expect(card.getByRole('button', { name: 'Reply all' }).getAttribute('data-variant')).toBe('secondary');
    expect(card.getByRole('button', { name: 'Forward' }).getAttribute('data-variant')).toBe('secondary');
  });

  it('SPEC-5/AC-36 Reply, Reply all, Forward mở màn soạn thư của m3 ở đúng chế độ', async () => {
    for (const [name, mode] of [['Reply', 'reply'], ['Reply all', 'replyAll'], ['Forward', 'forward']] as const) {
      const router = open(conversationPath(THREAD));
      const [, , third] = await cards();
      fireEvent.click(within(third as HTMLElement).getByRole('button', { name }));
      await waitFor(() => expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(`/mail/compose/m3?mode=${mode}`));
      cleanup();
    }
  });
  // PLAN-6/TK-06, SPEC-5/R-07: hội thoại dùng cùng trạng thái tải và lỗi với danh sách.
  it('SPEC-5/AC-16 đang tải hiện skeleton; khi API trả lời hiện 3 thẻ thư dùng lớp thẻ của giao diện', async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === `/api/mail/threads/${THREAD}` && (init?.method ?? 'GET') === 'GET') return new Promise<Response>((resolve) => (release = resolve));
      return fakeApi(input, init);
    });
    open(conversationPath(THREAD));
    await waitFor(() => expect(document.querySelectorAll('[data-skeleton-row]')).toHaveLength(3));
    release(json(200, detailFor(null)));
    const found = await cards();
    expect(found).toHaveLength(3);
    expect(document.querySelectorAll('[data-skeleton-row]')).toHaveLength(0);
    for (const card of found) expect(card.className).toContain('message-card');
    expect(document.querySelector('section.conversation')).not.toBeNull();
  });

  it('SPEC-5/AC-16 lỗi tải hội thoại hiện banner lỗi có nút Thử lại; bấm Thử lại khi API hồi phục thì hiện 3 thẻ', async () => {
    server.threadStatus = 503;
    open(conversationPath(THREAD));
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-error-banner');
    server.threadStatus = 200;
    (within(alert).getByRole('button', { name: conversationStrings.tryAgain }) as HTMLButtonElement).click();
    expect(await cards()).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // PLAN-6/TK-13, SPEC-5/R-14 (0.6.0): thẻ tệp đính kèm có nút Tải về.
  it('SPEC-5/AC-37 thư đang mở có tiêu đề "Đính kèm (1)" và thẻ tệp có biểu tượng tài liệu, tên, "1,5 MB" và nút "Tải về", nằm sau nội dung và trước Reply', async () => {
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    const heading = card.getByText('Đính kèm (1)');
    const file = card.getByTestId('attachment-card');
    expect(file.textContent).toContain('hop-dong.docx');
    expect(file.textContent).toContain('1,5 MB');
    expect(file.querySelector('[data-kind="doc"]')).not.toBeNull();
    expect(within(file).getByRole('button', { name: 'Tải về' })).toBeTruthy();
    const content = card.getByTestId('content');
    expect(content.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(file.compareDocumentPosition(card.getByRole('button', { name: 'Reply' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('SPEC-5/AC-38 bấm "Tải về" hay bấm tên tệp thì xin link ký rồi tải tệp về', async () => {
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.getAttribute('href')}|${this.hasAttribute('download')}`);
    });
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const file = within(third as HTMLElement).getByTestId('attachment-card');
    fireEvent.click(within(file).getByRole('button', { name: 'Tải về' }));
    await waitFor(() => expect(clicked).toEqual(['/api/files/tok-m3-2|true']));
    fireEvent.click(within(file).getByText('hop-dong.docx'));
    await waitFor(() => expect(clicked).toHaveLength(2));
    expect(server.calls.filter((call) => call.startsWith('POST /api/mail/messages/m3/attachments/2/link'))).toHaveLength(2);
    spy.mockRestore();
  });

  it('SPEC-5/AC-39 API cấp link trả lỗi: thẻ hiện "Không tải được tệp. Hãy thử lại." và không tải gì', async () => {
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    server.linkStatus = 503;
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const file = within(third as HTMLElement).getByTestId('attachment-card');
    fireEvent.click(within(file).getByRole('button', { name: 'Tải về' }));
    await within(file).findByText('Không tải được tệp. Hãy thử lại.');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  // PLAN-6/TK-14, SPEC-5/R-15, R-16 (0.7.0).
  it('SPEC-5/AC-40 thanh trên hội thoại ở Inbox có hai nút icon tên "Mark unread" và "Chuyển vào Trash", không có chữ hiển thị, title là tên, icon 18px', async () => {
    open(conversationPath(THREAD));
    await cards();
    const toolbar = document.querySelector('.conversation-toolbar') as HTMLElement;
    const buttons = within(toolbar).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Mark unread', 'Chuyển vào Trash']);
    for (const button of buttons) {
      expect(button.textContent?.trim()).toBe('');
      expect(button.getAttribute('title')).toBe(button.getAttribute('aria-label'));
      const svg = button.querySelector('svg') as SVGElement;
      expect(svg.getAttribute('width')).toBe('18');
      expect(svg.getAttribute('stroke-width')).toBe('2');
    }
  });

  // PLAN-6/TK-33, SPEC-5/R-15, SRC-152#L24: thanh thao tác riêng (nút quay lại bên trái, tiêu đề cắt một dòng ở giữa, các nút icon bên phải), nằm ngoài thanh trên của shell.
  it('SPEC-5/AC-40 (375) thanh thao tác của hội thoại: nút quay lại, tiêu đề, rồi các nút icon theo view, nằm ngoài thanh trên của shell; cao 52px, tiêu đề cắt một dòng', async () => {
    open(conversationPath(THREAD));
    await cards();
    const bar = document.querySelector('.conversation-bar') as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.closest('header')).toBeNull();
    expect(bar.children).toHaveLength(3);
    expect(bar.children[0]?.getAttribute('aria-label')).toBe('Quay lại');
    expect(bar.children[1]?.tagName).toBe('H2');
    expect(bar.children[2]?.classList.contains('conversation-toolbar')).toBe(true);
    expect(within(bar.children[2] as HTMLElement).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Mark unread', 'Chuyển vào Trash']);
    const css = readFileSync(join(__dirname, 'conversation.css'), 'utf8');
    expect(css).toMatch(/\.conversation-bar\s*\{[^}]*height:\s*var\(--shell-bar-height\)/);
    expect(css).toMatch(/\.conversation-subject\s*\{[^}]*white-space:\s*nowrap/);
  });

  // PLAN-8/TK-08, SPEC-7/R-05 0.7.0 (SRC-153#L18): dưới 768px khối thông báo đặt lại mật khẩu dựng ngay dưới thanh thao tác của khung đọc, không nhân đôi; từ 768px giữ ở đầu cột nội dung.
  const widthStub = (width: number) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const withNotices = () =>
    sessionStore.set({ ...alias, resetNotices: [{ at: '2026-10-31T16:50:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 23:50 ngày 31/10/2026' }, { at: '2026-11-01T02:00:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' }] } as never);

  it('SPEC-7/AC-20 ở 375 đang đọc hội thoại: đúng một khối thông báo, ngay sau thanh thao tác và trước phần thân', async () => {
    widthStub(375);
    withNotices();
    open(conversationPath(THREAD));
    await cards();
    expect(document.querySelectorAll('.reset-notices')).toHaveLength(1);
    const bar = document.querySelector('.conversation-bar') as HTMLElement;
    const notices = document.querySelector('.reset-notices') as HTMLElement;
    expect(bar.nextElementSibling).toBe(notices);
    expect(notices.nextElementSibling?.classList.contains('conversation-body')).toBe(true);
    expect(within(notices).getAllByRole('listitem')).toHaveLength(2);
    expect(within(notices).queryAllByRole('button')).toHaveLength(0);
  });

  it('SPEC-7/AC-20 từ 768px (khung đọc cạnh danh sách): đúng một khối thông báo, nằm ngoài khung đọc ở đầu cột nội dung', async () => {
    widthStub(1280);
    withNotices();
    open(conversationPath(THREAD));
    await cards();
    expect(document.querySelectorAll('.reset-notices')).toHaveLength(1);
    const notices = document.querySelector('.reset-notices') as HTMLElement;
    expect(notices.closest('.conversation')).toBeNull();
    expect(notices.parentElement?.classList.contains('app-shell-content')).toBe(true);
  });

  it('SPEC-5/AC-40 (375, Spam) thanh thao tác có ba nút icon ở bên phải: Mark unread, Not spam, Chuyển vào Trash', async () => {
    open(conversationPath(THREAD, undefined, 'spam'));
    await cards();
    const toolbar = document.querySelector('.conversation-bar > .conversation-toolbar') as HTMLElement;
    expect(within(toolbar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Mark unread', 'Not spam', 'Chuyển vào Trash']);
  });

  it('SPEC-5/AC-42 phần cuối thư (tiêu đề đính kèm, thẻ tệp, nút Reply) nằm trong khối có đường kẻ trên, đứng sau nội dung', async () => {
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const footer = (third as HTMLElement).querySelector('.message-card-footer') as HTMLElement;
    expect(footer).not.toBeNull();
    expect(within(footer).getByText('Đính kèm (1)')).toBeTruthy();
    expect(within(footer).getByRole('button', { name: 'Reply' })).toBeTruthy();
    const content = within(third as HTMLElement).getByTestId('content');
    expect(content.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(footer.contains(content)).toBe(false);
  });

  it('SPEC-5/AC-43 thư không có đính kèm: khối phần cuối chỉ có hàng nút Reply, đứng sau nội dung', async () => {
    open(conversationPath(THREAD));
    const [, second] = await cards();
    await act(async () => within(second as HTMLElement).getByTestId('toggle').click());
    await within(second as HTMLElement).findByText('Nội dung thư 2');
    const footer = (second as HTMLElement).querySelector('.message-card-footer') as HTMLElement;
    expect(footer).not.toBeNull();
    expect(footer.querySelector('.attachments')).toBeNull();
    expect(within(footer).getByRole('button', { name: 'Reply' })).toBeTruthy();
  });

  // PLAN-6/TK-29: tệp Drive của sự kiện lời mời là chip trong thẻ lời mời (SPEC-5/R-20 2.0.0).
  const agenda = { title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' };
  const plan = { title: 'Ke hoach', mimeType: 'application/vnd.google-apps.document', url: 'https://docs.google.com/document/d/2' };
  const invite = { id: '1', name: 'invite.ics', size: 1707, mimeType: 'text/calendar' };

  it('SPEC-5/AC-100 thư lời mời có invite.ics và sự kiện có "Agenda.pdf": chip "Agenda.pdf" trong thẻ lời mời mở tab mới không referrer; khu "Đính kèm (1)" chỉ có invite.ics', async () => {
    server.m3Attachments = [invite];
    server.invitation = { title: 'Họp kế hoạch', start: '2026-11-12T10:00:00+07:00', messageId: 'm3', attachments: [agenda] };
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    const chip = within(card.getByRole('region', { name: 'Đây là lời mời họp' })).getByTestId('link-chip');
    expect([chip.getAttribute('href'), chip.getAttribute('target'), chip.getAttribute('rel')]).toEqual([agenda.url, '_blank', 'noopener noreferrer']);
    expect(chip.textContent).toContain('Agenda.pdf');
    expect(card.getByText('Đính kèm (1)')).toBeTruthy();
    expect(within(card.getByTestId('attachment-card')).getByRole('button', { name: 'Tải về' })).toBeTruthy();
    expect(card.queryByTestId('link-attachment-card')).toBeNull();
  });

  it('SPEC-5/AC-101 sự kiện chưa có trên lịch: thẻ không có chip, khu Đính kèm chỉ có invite.ics', async () => {
    server.m3Attachments = [invite];
    server.invitation = { title: 'Họp kế hoạch', start: null, messageId: 'm3', attachments: [] };
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    expect(card.getByText('Đính kèm (1)')).toBeTruthy();
    expect(card.queryByTestId('link-chip')).toBeNull();
  });

  it('SPEC-5/AC-104 không có đính kèm thật; sự kiện có "Agenda.pdf", "Ke hoach" và tên 120 ký tự: ba chip theo thứ tự, tên dài cắt, không có khu Đính kèm', async () => {
    server.m3Attachments = [];
    const long = { title: `${'x'.repeat(116)}.pdf`, mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/3' };
    server.invitation = { title: 'Họp', start: null, messageId: 'm3', attachments: [agenda, plan, long] };
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    const chips = card.getAllByTestId('link-chip');
    expect(chips.map((chip) => chip.getAttribute('href'))).toEqual([agenda.url, plan.url, long.url]);
    expect(chips[2]!.querySelector('.link-chip-name')!.className).toBe('link-chip-name');
    expect(chips[2]!.getAttribute('title')).toBe(long.title);
    expect(card.queryByText(/Đính kèm \(/)).toBeNull();
  });

  it('SPEC-5/AC-102 thư không phải lời mời, có một đính kèm: không có thẻ lời mời, "Đính kèm (1)" như R-14', async () => {
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const card = within(third as HTMLElement);
    expect(card.getByText('Đính kèm (1)')).toBeTruthy();
    expect(card.queryByRole('region', { name: 'Đây là lời mời họp' })).toBeNull();
    expect(card.queryByTestId('link-chip')).toBeNull();
  });

  it('SPEC-5/AC-109 sự kiện có "Agenda.pdf" link /d/1 hai lần và "Agenda.pdf" link /d/9: hai chip', async () => {
    server.m3Attachments = [];
    const other = { ...agenda, url: 'https://drive.google.com/file/d/9' };
    server.invitation = { title: 'Họp', start: null, messageId: 'm3', attachments: [agenda, agenda, other] };
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    expect(within(third as HTMLElement).getAllByTestId('link-chip').map((link) => link.getAttribute('href'))).toEqual([agenda.url, other.url]);
  });

  it('SPEC-5/AC-112 thẻ invite.ics đã gộp, API cấp link lỗi: thẻ hiện lỗi, không tải gì', async () => {
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    server.m3Attachments = [invite];
    server.linkStatus = 503;
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const file = within(third as HTMLElement).getByTestId('attachment-card');
    fireEvent.click(within(file).getByRole('button', { name: 'Tải về' }));
    await within(file).findByText('Không tải được tệp. Hãy thử lại.');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('SPEC-5/AC-113 thư lời mời không có đính kèm thật: không có khu Đính kèm; phần cuối chỉ có hàng nút Reply, sau nội dung', async () => {
    server.m3Attachments = [];
    server.invitation = { title: 'Họp', start: null, messageId: 'm3', attachments: [agenda] };
    open(conversationPath(THREAD));
    const [, , third] = await cards();
    const footer = (third as HTMLElement).querySelector('.message-card-footer') as HTMLElement;
    expect(footer.querySelector('.attachments')).toBeNull();
    expect(within(footer).getByRole('button', { name: 'Reply' })).toBeTruthy();
    const toggle = within(third as HTMLElement).getByRole('button', { name: 'Hiện nội dung gốc' });
    expect(toggle.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
