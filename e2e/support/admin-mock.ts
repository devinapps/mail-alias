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
  v3?: Partial<Record<AdminV3Operation, MockHandler>>;
}

export type HubAddAnswer = { status: number; body?: unknown } | { abort: true };

// PLAN-7/TK-13: API quản trị 3.0.0 (SPEC-6). Mỗi handler nhận yêu cầu và trả trạng thái và thân JSON, hoặc `{ abort: true }` (mất kết nối).
// Bỏ trống thì trả câu trả lời thành công mặc định của DSN-1 bên dưới.
export interface MockRequest {
  url: URL;
  method: string;
  // Đoạn đường dẫn sau tiền tố của API (mã tài khoản, hub, job, đợt gửi, mục đối soát hay địa chỉ).
  id: string;
  body: Record<string, unknown>;
}
export type MockAnswer = { status: number; body?: unknown } | { abort: true };
export type MockHandler = (request: MockRequest) => MockAnswer | Promise<MockAnswer>;

export type AdminV3Operation =
  | 'createAdmin'
  | 'grantAdminRole'
  | 'revokeAdminRole'
  | 'aliasSteps'
  | 'retryAlias'
  | 'hubDisable'
  | 'hubEnable'
  | 'hubCapacity'
  | 'delegation'
  | 'job'
  | 'upgradePreview'
  | 'upgradeStart'
  | 'upgradeRollback'
  | 'conversionPreview'
  | 'conversionStart'
  | 'deleteOldAccount'
  | 'announce'
  | 'announcement'
  | 'reconciliation'
  | 'reconciliationRun'
  | 'reconciliationAcknowledge';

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

export const JOB_ID = '00000000-0000-4000-8000-0000000000a1';
export const ANNOUNCEMENT_ID = '00000000-0000-4000-8000-0000000000b1';

// Câu trả lời thành công mặc định, đúng hình dạng DSN-1/API-32..59.
const v3Defaults: Record<AdminV3Operation, (request: MockRequest) => MockAnswer> = {
  createAdmin: () => ({ status: 201, body: { account_id: 'a-new', state: 'enabled', hub: null } }),
  grantAdminRole: () => ({ status: 200, body: { changed: true } }),
  revokeAdminRole: () => ({ status: 200, body: { changed: true } }),
  aliasSteps: () => ({ status: 200, body: { steps: [] } }),
  retryAlias: ({ id }) => ({ status: 202, body: { account_id: id, state: 'enabled', steps: [] } }),
  hubDisable: () => ({ status: 200, body: { state: 'disabled' } }),
  hubEnable: () => ({ status: 200, body: { state: 'enabled' } }),
  hubCapacity: ({ body }) => ({ status: 200, body: { capacity: body.capacity, accepting_new: true } }),
  delegation: () => ({ status: 200, body: { results: [] } }),
  job: () => ({ status: 200, body: { kind: 'upgrade', status: 'done', items: [] } }),
  upgradePreview: ({ body }) => ({ status: 200, body: { items: ((body.addresses as string[] | undefined) ?? []).map((address) => ({ address, action: 'upgrade' })) } }),
  upgradeStart: () => ({ status: 202, body: { job_id: JOB_ID } }),
  upgradeRollback: ({ id }) => ({ status: 200, body: { address: id } }),
  conversionPreview: () => ({ status: 200, body: { steps: [], ok: true } }),
  conversionStart: () => ({ status: 202, body: { job_id: JOB_ID } }),
  deleteOldAccount: () => ({ status: 200, body: {} }),
  announce: ({ body }) =>
    body.confirm === true ? { status: 202, body: { announcement_id: ANNOUNCEMENT_ID } } : { status: 200, body: { n: 3, prompt: `Gửi ${String(body.subject)} tới 3 alias?` } },
  announcement: () => ({ status: 200, body: { recipient_count: 3, sent_count: 3, failures: [] } }),
  reconciliation: () => ({ status: 200, body: { run_id: null, started_at: null, trigger: null, hubs: [] } }),
  reconciliationRun: () => ({ status: 202, body: { run_id: 'r1' } }),
  reconciliationAcknowledge: () => ({ status: 200, body: { stored_load: 0 } }),
};

// [phương thức, mẫu đường dẫn (nhóm 1 là id), thao tác]. Thứ tự quan trọng: mẫu cụ thể đứng trước.
const v3Routes: [string, RegExp, AdminV3Operation][] = [
  ['POST', /^\/api\/admin\/admins$/, 'createAdmin'],
  ['POST', /^\/api\/admin\/accounts\/([^/]+)\/admin-role$/, 'grantAdminRole'],
  ['DELETE', /^\/api\/admin\/accounts\/([^/]+)\/admin-role$/, 'revokeAdminRole'],
  ['GET', /^\/api\/admin\/aliases\/([^/]+)\/steps$/, 'aliasSteps'],
  ['POST', /^\/api\/admin\/aliases\/([^/]+)\/retry$/, 'retryAlias'],
  ['POST', /^\/api\/admin\/hubs\/([^/]+)\/disable$/, 'hubDisable'],
  ['POST', /^\/api\/admin\/hubs\/([^/]+)\/enable$/, 'hubEnable'],
  ['PATCH', /^\/api\/admin\/hubs\/([^/]+)\/capacity$/, 'hubCapacity'],
  ['POST', /^\/api\/admin\/health\/delegation$/, 'delegation'],
  ['GET', /^\/api\/admin\/jobs\/([^/]+)$/, 'job'],
  ['POST', /^\/api\/admin\/upgrades\/preview$/, 'upgradePreview'],
  ['POST', /^\/api\/admin\/upgrades\/([^/]+)\/rollback$/, 'upgradeRollback'],
  ['POST', /^\/api\/admin\/upgrades$/, 'upgradeStart'],
  ['POST', /^\/api\/admin\/conversions\/to-alias\/preview$/, 'conversionPreview'],
  ['POST', /^\/api\/admin\/conversions\/to-alias$/, 'conversionStart'],
  ['POST', /^\/api\/admin\/conversions\/([^/]+)\/delete-old-account$/, 'deleteOldAccount'],
  ['POST', /^\/api\/admin\/announcements$/, 'announce'],
  ['GET', /^\/api\/admin\/announcements\/([^/]+)$/, 'announcement'],
  ['GET', /^\/api\/admin\/reconciliation$/, 'reconciliation'],
  ['POST', /^\/api\/admin\/reconciliation\/run$/, 'reconciliationRun'],
  ['POST', /^\/api\/admin\/reconciliation\/items\/([^/]+)\/acknowledge$/, 'reconciliationAcknowledge'],
];

function matchV3(method: string, url: URL): { operation: AdminV3Operation; id: string } | undefined {
  for (const [routeMethod, pattern, operation] of v3Routes) {
    const found = method === routeMethod ? pattern.exec(url.pathname) : null;
    if (found) return { operation, id: decodeURIComponent(found[1] ?? '') };
  }
  return undefined;
}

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
  await page.route(
    (url) => matchV3('GET', url) !== undefined || matchV3('POST', url) !== undefined || matchV3('PATCH', url) !== undefined || matchV3('DELETE', url) !== undefined,
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const matched = matchV3(request.method(), url);
      if (matched === undefined) return route.fallback();
      const body = (request.postData() ? request.postDataJSON() : {}) as Record<string, unknown>;
      const mock: MockRequest = { url, method: request.method(), id: matched.id, body };
      const answer = await (options.v3?.[matched.operation] ?? v3Defaults[matched.operation])(mock);
      if ('abort' in answer) return route.abort('connectionreset');
      return json(route, answer.status, answer.body ?? {});
    },
  );
  await page.route('**/api/admin/audit?**', (route) => respond(route, options.audit?.(new URL(route.request().url())) ?? [], []));
}
