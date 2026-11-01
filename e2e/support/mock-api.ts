import type { Page, Route } from '@playwright/test';

// PLAN-6/TK-03: API giả cho e2e giao diện (không có API thật): phiên, /config.json và danh sách hội thoại. Màn hình cần thêm thì thêm route ở chỗ gọi.
export interface MockThread {
  threadId: string;
  internalDate: string;
  subject: string;
  snippet: string;
  senders: { name: string; isSelf: boolean }[];
  moreSenders: number;
  messageCount: number;
  unread: boolean;
  recipients?: string[];
  moreRecipients?: number;
}

type ThreadsAnswer = { threads: MockThread[]; nextCursor: string | null } | number | 'pending';

export interface MockOptions {
  role?: 'alias' | 'admin';
  // Trả về (hoặc hứa sẽ trả về) phần thân JSON của /api/mail/threads, hoặc số trạng thái lỗi, hoặc 'pending' để không bao giờ trả lời.
  threads?: (url: URL) => ThreadsAnswer | Promise<ThreadsAnswer>;
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export const thread = (index: number, overrides: Partial<MockThread> = {}): MockThread => ({
  threadId: `t${index}`,
  internalDate: new Date(Date.now() - index * 60_000).toISOString(),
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
    json(route, 200, { address: 'an@example.test', displayName: 'Nguyen An', role, mustChangePassword: false, resetNotices: [] }),
  );
  await page.route('**/api/mail/threads?**', async (route) => {
    const answer = (await options.threads?.(new URL(route.request().url()))) ?? { threads: [], nextCursor: null };
    if (answer === 'pending') return new Promise<void>(() => undefined);
    if (typeof answer === 'number') return json(route, answer, { code: 'MOCK_ERROR' });
    return json(route, 200, answer);
  });
}
