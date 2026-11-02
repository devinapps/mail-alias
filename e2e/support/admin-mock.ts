import type { Page, Route } from '@playwright/test';

// PLAN-7/TK-01: API giả cho e2e giao diện quản trị: phiên admin, danh sách tài khoản, hub chọn được và nhật ký audit.
export interface MockAccount {
  id: string;
  address: string;
  display_name: string;
  hub: { id: string; address: string } | null;
  role: 'alias' | 'admin';
  state: string;
}

export interface MockAuditEntry {
  actor: string;
  target: string;
  at: string;
  sourceIp: string | null;
  action: string;
  result: string;
}

// PLAN-7/TK-06: hub như `GET /api/admin/hubs` trả (DSN-1/API-38).
export interface MockHub {
  id: string;
  address: string;
  state: 'enabled' | 'disabled';
  retiring: boolean;
  capacity: number;
  load_google: number;
  stored_load: number;
  unreachable_since: string | null;
}

type Answer<T> = T | number | Promise<T | number>;

export interface AdminMockOptions {
  role?: 'alias' | 'admin';
  displayName?: string;
  accounts?: (url: URL) => Answer<{ items: MockAccount[]; total: number }>;
  audit?: (url: URL) => Answer<MockAuditEntry[]>;
  hubs?: (url: URL) => Answer<{ items: MockHub[] }>;
  // `POST /api/admin/hubs` (DSN-1/API-40): trả trạng thái và thân JSON, hoặc `{ abort: true }` để giả lập mất kết nối.
  addHub?: (address: string) => HubAddAnswer | Promise<HubAddAnswer>;
}

export type HubAddAnswer = { status: number; body?: unknown } | { abort: true };

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export const account = (index: number, overrides: Partial<MockAccount> = {}): MockAccount => ({
  id: `a${index}`,
  address: `nguoi${index}@example.test`,
  display_name: `Người dùng ${index}`,
  hub: { id: 'h1', address: 'hub1@example.test' },
  role: 'alias',
  state: 'enabled',
  ...overrides,
});

export const auditEntry = (index: number, overrides: Partial<MockAuditEntry> = {}): MockAuditEntry => ({
  actor: 'qt@example.test',
  target: `nguoi${index}@example.test`,
  at: new Date(Date.now() - index * 3_600_000).toISOString(),
  sourceIp: `10.0.0.${(index % 200) + 1}`,
  action: 'login',
  result: 'success',
  ...overrides,
});

export const hubItem = (index: number, overrides: Partial<MockHub> = {}): MockHub => ({
  id: `h${index}`,
  address: `hub-${index}@example.test`,
  state: 'enabled',
  retiring: false,
  capacity: 30,
  load_google: 0,
  stored_load: 0,
  unreachable_since: null,
  ...overrides,
});

async function respond<T>(route: Route, answer: Answer<T>, empty: T) {
  const value = await answer;
  if (typeof value === 'number') return json(route, value, { code: 'MOCK_ERROR' });
  return json(route, 200, value ?? empty);
}

export async function mockAdmin(page: Page, options: AdminMockOptions = {}): Promise<void> {
  const role = options.role ?? 'admin';
  const displayName = options.displayName ?? 'Quản trị';
  await page.route('**/config.json', (route) => json(route, 200, { companyTimezone: 'Asia/Ho_Chi_Minh' }));
  await page.route('**/api/auth/session', (route) =>
    json(route, 200, { address: 'qt@example.test', displayName, role, mustChangePassword: false, resetNotices: [] }),
  );
  await page.route('**/api/admin/accounts?**', (route) => respond(route, options.accounts?.(new URL(route.request().url())) ?? { items: [], total: 0 }, { items: [], total: 0 }));
  await page.route('**/api/admin/hubs/selectable', (route) =>
    json(route, 200, { items: [{ id: 'h1', address: 'hub1@example.test', load: 42, capacity: 100 }], default_hub_id: 'h1' }),
  );
  await page.route('**/api/admin/hubs', async (route) => {
    if (route.request().method() !== 'POST') return respond(route, options.hubs?.(new URL(route.request().url())) ?? { items: [] }, { items: [] });
    const { address } = route.request().postDataJSON() as { address: string };
    const answer = (await options.addHub?.(address)) ?? { status: 201, body: { hub: hubItem(99, { address }) } };
    if ('abort' in answer) return route.abort('connectionreset');
    return json(route, answer.status, answer.body ?? {});
  });
  await page.route('**/api/admin/audit?**', (route) => respond(route, options.audit?.(new URL(route.request().url())) ?? [], []));
}
