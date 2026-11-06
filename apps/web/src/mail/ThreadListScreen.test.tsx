import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from './company-config';
import { ThreadListScreen } from './ThreadListScreen';
import { threadListStrings, type ThreadRowData } from './thread-list-state';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// 10:00 ngày 27/10/2026 giờ công ty (UTC+7)
const NOW = new Date('2026-10-27T10:00:00+07:00');
const vn = (iso: string) => Date.parse(`${iso}+07:00`);

const row = (threadId: string, extra: Partial<ThreadRowData> = {}): ThreadRowData => ({
  threadId,
  internalDate: vn('2026-10-27T09:30:00'),
  subject: `Tiêu đề ${threadId}`,
  snippet: `Nội dung ${threadId}`,
  senders: [{ name: 'X', isSelf: false }],
  moreSenders: 0,
  messageCount: 1,
  unread: false,
  ...extra,
});

type Handler = (url: URL) => Response | Promise<Response>;

describe('ThreadListScreen', () => {
  const originalTz = process.env.TZ;
  const fetchMock = vi.fn<typeof fetch>();
  const threadCalls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test')).filter((url) => url.pathname === '/api/mail/threads');

  // /config.json đưa múi giờ công ty; mọi địa chỉ khác do test chỉ định.
  const serve = (handler: Handler) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      return handler(url);
    });
  const open = (view: Parameters<typeof ThreadListScreen>[0]['view'] = 'inbox') =>
    render(
      <MemoryRouter>
        <ThreadListScreen view={view} now={() => NOW} />
      </MemoryRouter>,
    );
  const rowOf = (subject: string) => screen.getByText(subject).closest('li') as HTMLElement;

  beforeEach(() => {
    process.env.TZ = 'UTC'; // trình duyệt đặt UTC, ngày phải theo múi giờ công ty
    fetchMock.mockReset();
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('SPEC-3/AC-36: view Spam hiện thư spam và thông báo tự xóa sau 30 ngày; Inbox không có thư đó và không có thông báo', async () => {
    serve((url) =>
      json(200, { threads: url.searchParams.get('view') === 'spam' ? [row('s1', { subject: 'Thư rác của A' })] : [row('i1', { subject: 'Thư thường' })], nextCursor: null }),
    );
    open('spam');
    await screen.findByText('Thư rác của A');
    expect(screen.getByText(threadListStrings.spamNotice)).toBeTruthy();
    expect(threadListStrings.spamNotice).toContain('30 ngày');
    expect(threadCalls().map((url) => url.searchParams.get('view'))).toEqual(['spam']);
    cleanup();

    open('inbox');
    await screen.findByText('Thư thường');
    expect(screen.queryByText('Thư rác của A')).toBeNull();
    expect(screen.queryByText(threadListStrings.spamNotice)).toBeNull();
  });

  it('SPEC-3/AC-92: hội thoại X, tôi, X, Y hiện ba tên "X", "tôi", "Y", không có "+N"', async () => {
    serve(() =>
      json(200, {
        threads: [
          row('h1', {
            subject: 'Hội thoại ba người',
            senders: [
              { name: 'X', isSelf: false },
              { name: 'tôi', isSelf: true },
              { name: 'Y', isSelf: false },
            ],
            messageCount: 4,
          }),
        ],
        nextCursor: null,
      }),
    );
    open();
    await screen.findByText('Hội thoại ba người');
    const li = rowOf('Hội thoại ba người');
    expect(within(li).getByTestId('senders').textContent).toBe('X, tôi, Y');
    expect(li.textContent).not.toMatch(/\+\d/);
    expect(within(li).getAllByText(/^X/)).toHaveLength(1); // X chỉ xuất hiện một lần
  });

  it('SPEC-3/R-07: hơn ba người gửi thì hiện "+N" sau ba tên; có số thư và dấu chưa đọc', async () => {
    serve(() =>
      json(200, {
        threads: [
          row('h1', {
            subject: 'Nhiều người',
            senders: [
              { name: 'A', isSelf: false },
              { name: 'B', isSelf: false },
              { name: 'C', isSelf: false },
            ],
            moreSenders: 2,
            messageCount: 7,
            unread: true,
            snippet: 'Đoạn trích dài',
          }),
          row('h2', { subject: 'Đã đọc' }),
        ],
        nextCursor: null,
      }),
    );
    open();
    await screen.findByText('Nhiều người');
    const li = rowOf('Nhiều người');
    expect(within(li).getByTestId('senders').textContent).toBe('A, B, C +2');
    expect(within(li).getByText('Đoạn trích dài')).toBeTruthy();
    expect(within(li).getByTestId('message-count').textContent).toBe('7');
    expect(within(li).getByRole('img', { name: threadListStrings.unread })).toBeTruthy();
    expect(within(rowOf('Đã đọc')).queryByRole('img', { name: threadListStrings.unread })).toBeNull();
  });

  it('SPEC-3/AC-64: trình duyệt UTC, thư 10:01 ngày 26/10 hiện "23 giờ trước", thư 06:00 ngày 26/10 giờ Việt Nam hiện "26/10"', async () => {
    serve(() =>
      json(200, {
        threads: [
          row('t1', { subject: 'Thư thứ nhất', internalDate: vn('2026-10-26T10:01:00') }),
          row('t2', { subject: 'Thư thứ hai', internalDate: Date.parse('2026-10-25T23:00:00Z') }),
        ],
        nextCursor: null,
      }),
    );
    open();
    await screen.findByText('Thư thứ nhất');
    expect(within(rowOf('Thư thứ nhất')).getByTestId('time').textContent).toBe('23 giờ trước');
    expect(within(rowOf('Thư thứ hai')).getByTestId('time').textContent).toBe('26/10');
  });

  it('SPEC-3/AC-93: sáu thư lần lượt hiện "vừa xong", "1 phút trước", "59 phút trước", "1 giờ trước", "26/10", "15/12/2025"', async () => {
    const times = ['2026-10-27T09:59:01', '2026-10-27T09:59:00', '2026-10-27T09:00:01', '2026-10-27T09:00:00', '2026-10-26T05:00:00', '2025-12-15T09:00:00'];
    serve(() => json(200, { threads: times.map((t, i) => row(`t${i}`, { subject: `Thư ${i}`, internalDate: vn(t) })), nextCursor: null }));
    open();
    await screen.findByText('Thư 0');
    const shown = screen.getAllByTestId('time').map((el) => el.textContent);
    expect(shown).toEqual(['vừa xong', '1 phút trước', '59 phút trước', '1 giờ trước', '26/10', '15/12/2025']);
  });

  it('SPEC-3/AC-93: múi giờ công ty lấy từ /config.json, không cố định Việt Nam', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'America/New_York' });
      return json(200, { threads: [row('t1', { subject: 'Thư New York', internalDate: Date.parse('2026-10-25T23:00:00Z') })], nextCursor: null });
    });
    render(
      <MemoryRouter>
        <ThreadListScreen view="inbox" now={() => new Date('2026-10-27T15:00:00Z')} />
      </MemoryRouter>,
    );
    await screen.findByText('Thư New York');
    expect(within(rowOf('Thư New York')).getByTestId('time').textContent).toBe('25/10'); // 19:00 ngày 25/10 ở New York
  });

  it('SPEC-3/R-08: view Sent hiện "To:" rồi ba người nhận rồi "+N", không có dấu chưa đọc', async () => {
    serve(() =>
      json(200, {
        threads: [row('s1', { subject: 'Thư đã gửi', senders: [{ name: 'tôi', isSelf: true }], recipients: ['p@example.test', 'q@example.test', 'r@example.test'], moreRecipients: 2 })],
        nextCursor: null,
      }),
    );
    open('sent');
    await screen.findByText('Thư đã gửi');
    const li = rowOf('Thư đã gửi');
    expect(within(li).getByTestId('senders').textContent).toBe('To: p@example.test, q@example.test, r@example.test +2');
    expect(within(li).queryByRole('img', { name: threadListStrings.unread })).toBeNull();
    expect(screen.queryByText(threadListStrings.spamNotice)).toBeNull();
  });

  it('SPEC-3/AC-91: Load more gửi cursor, nối ngay sau hội thoại cuối và ẩn khi hết trang', async () => {
    serve((url) =>
      url.searchParams.get('cursor') === null
        ? json(200, { threads: [row('a', { subject: 'Thư a' }), row('b', { subject: 'Thư b' })], nextCursor: 'cursor-1' })
        : json(200, { threads: [row('c', { subject: 'Thư c' })], nextCursor: null, newSince: [] }),
    );
    open();
    await screen.findByText('Thư a');
    fireEvent.click(screen.getByRole('button', { name: threadListStrings.loadMore }));
    await screen.findByText('Thư c');
    expect(threadCalls().map((url) => url.searchParams.get('cursor'))).toEqual([null, 'cursor-1']);
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('[data-testid="subject"]')?.textContent)).toEqual(['Thư a', 'Thư b', 'Thư c']);
    expect(screen.queryByRole('button', { name: threadListStrings.loadMore })).toBeNull();
  });

  it('SPEC-3/AC-15: alias có đúng 20 hội thoại thì không có nút Load more', async () => {
    serve(() => json(200, { threads: Array.from({ length: 20 }, (_, i) => row(`t${i}`, { subject: `Thư ${i}` })), nextCursor: null }));
    open();
    await screen.findByText('Thư 0');
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    expect(screen.queryByRole('button', { name: threadListStrings.loadMore })).toBeNull();
  });

  it('SPEC-3/R-07: Load more đưa newSince lên đầu và bỏ bản trùng theo threadId', async () => {
    serve((url) =>
      url.searchParams.get('cursor') === null
        ? json(200, { threads: [row('a', { subject: 'Thư a' }), row('b', { subject: 'Thư b cũ' })], nextCursor: 'cursor-1' })
        : json(200, { threads: [row('c', { subject: 'Thư c' })], nextCursor: null, newSince: [row('n', { subject: 'Thư mới n' }), row('b', { subject: 'Thư b mới' })] }),
    );
    open();
    await screen.findByText('Thư a');
    fireEvent.click(screen.getByRole('button', { name: threadListStrings.loadMore }));
    await screen.findByText('Thư c');
    const subjects = screen.getAllByRole('listitem').map((li) => li.querySelector('[data-testid="subject"]')?.textContent);
    expect(subjects).toEqual(['Thư mới n', 'Thư b mới', 'Thư a', 'Thư c']);
    expect(screen.queryByText('Thư b cũ')).toBeNull();
  });

  it('SPEC-3/R-09: lỗi 503 hiện thông báo lỗi kèm "Try again", không hiện danh sách rỗng; bấm lại thì tải được', async () => {
    let calls = 0;
    serve(() => (++calls === 1 ? json(503) : json(200, { threads: [row('a', { subject: 'Thư a' })], nextCursor: null })));
    open();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(threadListStrings.loadError);
    expect(screen.queryByText(threadListStrings.emptyByView.inbox)).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await screen.findByText('Thư a');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-3/R-09: lỗi khi Load more giữ các dòng đã hiện, hiện "Try again" và thử lại được', async () => {
    let more = 0;
    serve((url) =>
      url.searchParams.get('cursor') === null
        ? json(200, { threads: [row('a', { subject: 'Thư a' })], nextCursor: 'cursor-1' })
        : ++more === 1
          ? json(503)
          : json(200, { threads: [row('b', { subject: 'Thư b' })], nextCursor: null, newSince: [] }),
    );
    open();
    await screen.findByText('Thư a');
    fireEvent.click(screen.getByRole('button', { name: threadListStrings.loadMore }));
    const alert = await screen.findByRole('alert');
    expect(screen.getByText('Thư a')).toBeTruthy();
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await screen.findByText('Thư b');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(threadCalls().map((url) => url.searchParams.get('cursor'))).toEqual([null, 'cursor-1', 'cursor-1']);
  });

  it('SPEC-3/R-07: danh sách không có hội thoại hiện thông báo trống bằng tiếng Việt, không phải lỗi', async () => {
    serve(() => json(200, { threads: [], nextCursor: null }));
    open('trash');
    await screen.findByText(threadListStrings.emptyByView.trash);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-3/R-03: đổi view tải lại đúng view mới và bỏ kết quả của view cũ đến muộn', async () => {
    let releaseInbox: (response: Response) => void = () => {};
    serve((url) =>
      url.searchParams.get('view') === 'inbox'
        ? new Promise<Response>((resolve) => (releaseInbox = resolve))
        : json(200, { threads: [row('s', { subject: 'Thư Sent' })], nextCursor: null }),
    );
    const { rerender } = render(
      <MemoryRouter>
        <ThreadListScreen view="inbox" now={() => NOW} />
      </MemoryRouter>,
    );
    await vi.waitFor(() => expect(threadCalls()).toHaveLength(1));
    rerender(
      <MemoryRouter>
        <ThreadListScreen view="sent" now={() => NOW} />
      </MemoryRouter>,
    );
    await screen.findByText('Thư Sent');
    releaseInbox(json(200, { threads: [row('i', { subject: 'Thư Inbox muộn' })], nextCursor: null }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('Thư Inbox muộn')).toBeNull();
    expect(screen.getByText('Thư Sent')).toBeTruthy();
  });

  it('SPEC-3/AC-69: bấm mỗi dòng mở hội thoại của chính hội thoại đó, id được mã hóa, view của danh sách nằm trong URL (SPEC-5/R-11: cả dòng thay cho link tiêu đề)', async () => {
    serve(() => json(200, { threads: [row('t1', { subject: 'Thư thứ nhất' }), row('@@', { subject: 'Thư id lạ' })], nextCursor: null }));
    for (const [subject, path] of [['Thư thứ nhất', '/mail/thread/t1?view=sent'], ['Thư id lạ', '/mail/thread/%40%40?view=sent']] as const) {
      const router = createMemoryRouter(
        [
          { path: '/', element: <ThreadListScreen view="sent" now={() => NOW} /> },
          { path: '/mail/thread/:id', element: <p>hội thoại</p> },
        ],
        { initialEntries: ['/'] },
      );
      render(<RouterProvider router={router} />);
      await screen.findByText(subject);
      fireEvent.click(rowOf(subject));
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(path);
      cleanup();
    }
  });
  // PLAN-6/TK-04, SPEC-5/R-02, R-08: bốn trạng thái của danh sách và Load more.
  const skeletonRows = (container: HTMLElement) => container.querySelectorAll('[data-skeleton-row]').length;
  const page20 = Array.from({ length: 20 }, (_, i) => row(`t${i}`, { subject: `Thư ${i}` }));

  it('SPEC-5/AC-04 đang tải hiện đúng 5 dòng skeleton, khi API trả lời skeleton biến mất và hiện 3 dòng thư', async () => {
    let release: (response: Response) => void = () => {};
    serve(() => new Promise<Response>((resolve) => (release = resolve)));
    const { container } = open();
    await vi.waitFor(() => expect(skeletonRows(container)).toBe(5));
    release(json(200, { threads: [row('a'), row('b'), row('c')], nextCursor: null }));
    await screen.findByText('Tiêu đề a');
    expect(skeletonRows(container)).toBe(0);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('SPEC-5/AC-05 Inbox có 0 hội thoại: hiện câu giải thích riêng của Inbox, không có dòng thư và không có nút nào', async () => {
    serve(() => json(200, { threads: [], nextCursor: null }));
    const { container } = open('inbox');
    await screen.findByText('Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây.');
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('SPEC-5/AC-05 mỗi view có câu giải thích riêng khi rỗng', async () => {
    const texts = Object.values(threadListStrings.emptyByView);
    expect(new Set(texts).size).toBe(5);
    expect(threadListStrings.emptyByView.trash).toBe('Thùng rác trống. Thư đã xóa được giữ 30 ngày.');
  });

  it('SPEC-5/AC-06 lần tải đầu lỗi: banner lỗi có nút Thử lại và 0 dòng thư', async () => {
    serve(() => json(503));
    const { container } = open();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('button', { name: threadListStrings.tryAgain })).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(skeletonRows(container)).toBe(0);
  });

  it('SPEC-5/AC-07 bấm Thử lại sau lỗi đầu: hiện 5 dòng skeleton rồi 3 dòng thư, banner biến mất', async () => {
    let calls = 0;
    let release: (response: Response) => void = () => {};
    serve(() => (++calls === 1 ? json(503) : new Promise<Response>((resolve) => (release = resolve))));
    const { container } = open();
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: threadListStrings.tryAgain }));
    await vi.waitFor(() => expect(skeletonRows(container)).toBe(5));
    release(json(200, { threads: [row('a'), row('b'), row('c')], nextCursor: null }));
    await screen.findByText('Tiêu đề a');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-5/AC-08 Load more lỗi: 20 dòng đã tải vẫn hiện, banner có Thử lại thay chỗ nút Load more', async () => {
    serve((url) => (url.searchParams.get('cursor') === null ? json(200, { threads: page20, nextCursor: 'c1' }) : json(503)));
    open();
    await screen.findByText('Thư 0');
    fireEvent.click(screen.getByRole('button', { name: threadListStrings.loadMore }));
    const alert = await screen.findByRole('alert');
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    expect(within(alert).getByRole('button', { name: threadListStrings.tryAgain })).toBeTruthy();
    expect(screen.queryByRole('button', { name: threadListStrings.loadMore })).toBeNull();
  });

  it('SPEC-5/AC-09 sau lỗi Load more, bấm Thử lại khi API hồi phục: 21 dòng, banner biến mất, không còn nút Load more', async () => {
    let more = 0;
    serve((url) =>
      url.searchParams.get('cursor') === null
        ? json(200, { threads: page20, nextCursor: 'c1' })
        : ++more === 1
          ? json(503)
          : json(200, { threads: [row('t20', { subject: 'Thư 20' })], nextCursor: null, newSince: [] }),
    );
    open();
    await screen.findByText('Thư 0');
    fireEvent.click(screen.getByRole('button', { name: threadListStrings.loadMore }));
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: threadListStrings.tryAgain }));
    await screen.findByText('Thư 20');
    expect(screen.getAllByRole('listitem')).toHaveLength(21);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: threadListStrings.loadMore })).toBeNull();
  });

  it('SPEC-5/AC-12 21 hội thoại: 20 dòng và nút Load more ở cuối danh sách; bấm thì có 21 dòng và nút biến mất', async () => {
    serve((url) =>
      url.searchParams.get('cursor') === null
        ? json(200, { threads: page20, nextCursor: 'c1' })
        : json(200, { threads: [row('t20', { subject: 'Thư 20' })], nextCursor: null, newSince: [] }),
    );
    const { container } = open();
    await screen.findByText('Thư 0');
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    const loadMore = screen.getByRole('button', { name: threadListStrings.loadMore });
    expect(container.querySelector('ul')!.compareDocumentPosition(loadMore) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(loadMore);
    await screen.findByText('Thư 20');
    expect(screen.getAllByRole('listitem')).toHaveLength(21);
    expect(screen.queryByRole('button', { name: threadListStrings.loadMore })).toBeNull();
  });
});
