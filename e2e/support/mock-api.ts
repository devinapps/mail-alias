import type { Page, Route } from '@playwright/test';

// PLAN-6/TK-03: API giả cho e2e giao diện (không có API thật): phiên, /config.json và danh sách hội thoại. Màn hình cần thêm thì thêm route ở chỗ gọi.
export interface MockThread {
  threadId: string;
  internalDate: number;
  subject: string;
  snippet: string;
  senders: { name: string; isSelf: boolean; address?: string }[];
  moreSenders: number;
  messageCount: number;
  unread: boolean;
  recipients?: string[];
  moreRecipients?: number;
}

type ThreadsAnswer = { threads: MockThread[]; nextCursor: string | null } | number | 'pending';

export interface MockOptions {
  role?: 'alias' | 'admin';
  // Tên hiển thị của phiên (mặc định "Nguyen An").
  displayName?: string;
  // Trả về (hoặc hứa sẽ trả về) phần thân JSON của /api/mail/threads, hoặc số trạng thái lỗi, hoặc 'pending' để không bao giờ trả lời.
  threads?: (url: URL) => ThreadsAnswer | Promise<ThreadsAnswer>;
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export const thread = (index: number, overrides: Partial<MockThread> = {}): MockThread => ({
  threadId: `t${index}`,
  internalDate: Date.now() - index * 60_000,
  subject: `Tiêu đề thư ${index}`,
  snippet: `Đoạn trích của thư ${index}`,
  senders: [{ name: `Người gửi ${index}`, isSelf: false }],
  moreSenders: 0,
  messageCount: 1,
  unread: false,
  ...overrides,
});

export async function mockApi(page: Page, options: MockOptions = {}): Promise<void> {
  const role = options.role ?? 'alias';
  await page.route('**/config.json', (route) => json(route, 200, { companyTimezone: 'Asia/Ho_Chi_Minh' }));
  await page.route('**/api/auth/session', (route) =>
    json(route, 200, { address: 'an@example.test', displayName: options.displayName ?? 'Nguyen An', role, mustChangePassword: false, resetNotices: [] }),
  );
  await page.route('**/api/mail/threads?**', async (route) => {
    const answer = (await options.threads?.(new URL(route.request().url()))) ?? { threads: [], nextCursor: null };
    if (answer === 'pending') return new Promise<void>(() => undefined);
    if (typeof answer === 'number') return json(route, answer, { code: 'MOCK_ERROR' });
    return json(route, 200, answer);
  });
}

// PLAN-6/TK-39: hộp thư có trạng thái cho e2e khung đọc, đúng hành vi thật của API: danh sách theo view (20 dòng mỗi trang, cursor là vị trí), API-61 dựng hội thoại
// chỉ từ thư của `view` trong query (hội thoại không có thư ở view đó thì 404), đánh dấu đọc, chưa đọc, xóa (trả undoToken) và Undo.
export interface MailboxRow {
  threadId: string;
  subject: string;
  unread: boolean;
}
export interface Mailbox {
  lists: Record<'inbox' | 'sent' | 'spam' | 'trash' | 'imported', MailboxRow[]>;
  // Nhật ký lời gọi: `METHOD /đường/dẫn?query`.
  calls: string[];
  // Trả chậm (ms) hay lỗi (mã) của API-61 theo id hội thoại.
  detailDelay: Record<string, number>;
  detailStatus: Record<string, number>;
  // Nội dung thư dài để trang cuộn được.
  longBody: boolean;
}

export const mailboxRow = (threadId: string, subject: string, unread = false): MailboxRow => ({ threadId, subject, unread });

export async function mockMailbox(page: Page, lists: Partial<Mailbox['lists']> = {}, options: MockOptions = {}): Promise<Mailbox> {
  const box: Mailbox = { lists: { inbox: [], sent: [], spam: [], trash: [], imported: [], ...lists }, calls: [], detailDelay: {}, detailStatus: {}, longBody: false };
  await mockApi(page, options);
  const PAGE = 20;
  const find = (threadId: string, view?: string) =>
    Object.entries(box.lists).flatMap(([name, rows]) => (view === undefined || view === name ? rows.map((row) => ({ name: name as keyof Mailbox['lists'], row })) : [])).find((item) => item.row.threadId === threadId);
  await page.route(/\/api\/mail\/(threads|undo)/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    box.calls.push(`${request.method()} ${url.pathname}${url.search}`);
    const rowOf = (row: MailboxRow, view: string) => ({
      threadId: row.threadId, internalDate: Date.now(), subject: row.subject, snippet: `Đoạn trích của ${row.threadId}`, senders: [{ name: `Người gửi ${row.threadId}`, isSelf: false }],
      moreSenders: 0, messageCount: 1, unread: row.unread && view !== 'sent',
    });
    if (url.pathname === '/api/mail/threads') {
      const view = (url.searchParams.get('view') ?? 'inbox') as keyof Mailbox['lists'];
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const all = box.lists[view] ?? [];
      return json(route, 200, { threads: all.slice(start, start + PAGE).map((row) => rowOf(row, view)), nextCursor: start + PAGE < all.length ? String(start + PAGE) : null });
    }
    const undo = /^\/api\/mail\/undo\/(.+)$/.exec(url.pathname);
    if (undo) {
      const [, view, threadId] = /^undo:([^:]+):(.+)$/.exec(decodeURIComponent(undo[1]!)) ?? [];
      const found = find(threadId!, 'trash');
      if (!found) return json(route, 410, {});
      box.lists.trash = box.lists.trash.filter((row) => row !== found.row);
      box.lists[view as keyof Mailbox['lists']] = [found.row, ...box.lists[view as keyof Mailbox['lists']]];
      return route.fulfill({ status: 204 });
    }
    const action = /^\/api\/mail\/threads\/([^/]+)\/(read|unread|trash)$/.exec(url.pathname);
    if (action) {
      const found = find(decodeURIComponent(action[1]!));
      if (!found) return json(route, 404, {});
      if (action[2] === 'read') found.row.unread = false;
      if (action[2] === 'unread') found.row.unread = true;
      if (action[2] === 'trash') {
        box.lists[found.name] = box.lists[found.name].filter((row) => row !== found.row);
        box.lists.trash = [found.row, ...box.lists.trash];
        return json(route, 200, { undoToken: `undo:${found.name}:${found.row.threadId}` });
      }
      return route.fulfill({ status: 204 });
    }
    const detail = /^\/api\/mail\/threads\/([^/]+)$/.exec(url.pathname);
    if (detail) {
      const id = decodeURIComponent(detail[1]!);
      await new Promise((resolve) => setTimeout(resolve, box.detailDelay[id] ?? 0));
      const status = box.detailStatus[id];
      if (status !== undefined) return json(route, status, {});
      const found = find(id, url.searchParams.get('view') ?? '');
      if (!found) return json(route, 404, {});
      const content = box.longBody ? Array.from({ length: 60 }, (_, index) => `Đoạn ${index + 1} của ${found.row.subject}`).join('\n\n') : `Nội dung ${found.row.subject}`;
      return json(route, 200, {
        threadId: id,
        messages: [
          { id: `m-${id}`, sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'Người gửi', address: 'sender@example.test' }, snippet: 'Đoạn trích', expanded: true, to: ['an@example.test'],
            date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: found.row.subject, content, attachments: [] },
        ],
      });
    }
    return json(route, 404, {});
  });
  return box;
}
