import type { Page, Route } from '@playwright/test';

// PLAN-8/TK-01: API giả cho e2e giao diện đăng nhập và tài khoản cá nhân: phiên (hoặc chưa có phiên), đăng nhập, đổi mật khẩu, lịch sử bảo mật.
export interface HistoryEntry {
  kind: string;
  actor: string;
  at: string;
  sourceIp: string;
}

type Answer<T> = T | number | Promise<T | number>;

export interface AuthMockOptions {
  // 'anonymous': GET /api/auth/session trả 401.
  session?: 'anonymous' | 'alias' | 'admin';
  displayName?: string;
  resetNotices?: { at: string; text: string }[];
  // Trả mã trạng thái lỗi, hoặc thân JSON của đăng nhập thành công.
  login?: () => Answer<{ role: 'alias' | 'admin'; displayName: string; mustChangePassword: boolean; resetNotices: [] }>;
  loginErrorCode?: string;
  password?: () => Answer<Record<string, never>>;
  passwordErrorCode?: string;
  passwordViolations?: string[];
  history?: (url: URL) => Answer<HistoryEntry[]>;
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export const historyEntry = (index: number, overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
  kind: index % 2 === 0 ? 'password_reset' : 'login',
  actor: index % 2 === 0 ? 'qt@example.test' : 'an@example.test',
  at: new Date(Date.now() - index * 3_600_000).toISOString(),
  sourceIp: `10.0.0.${(index % 200) + 1}`,
  ...overrides,
});

export async function mockAuth(page: Page, options: AuthMockOptions = {}): Promise<void> {
  const session = options.session ?? 'alias';
  await page.route('**/config.json', (route) => json(route, 200, { companyTimezone: 'Asia/Ho_Chi_Minh', supportContactEmail: 'it@example.test' }));
  await page.route('**/api/auth/session', (route) =>
    session === 'anonymous'
      ? json(route, 401, { code: 'UNAUTHENTICATED' })
      : json(route, 200, {
          address: session === 'admin' ? 'qt@example.test' : 'an@example.test',
          displayName: options.displayName ?? (session === 'admin' ? 'Quản trị' : 'Nguyen An'),
          role: session,
          mustChangePassword: false,
          resetNotices: options.resetNotices ?? [],
        }),
  );
  await page.route('**/api/auth/login', async (route) => {
    const answer = await options.login?.();
    if (answer === undefined || typeof answer === 'number') {
      return json(route, answer ?? 401, { code: options.loginErrorCode ?? 'INVALID_CREDENTIALS' });
    }
    return json(route, 200, answer);
  });
  await page.route('**/api/auth/password', async (route) => {
    const answer = await options.password?.();
    if (answer === undefined) return route.fulfill({ status: 204 });
    if (typeof answer === 'number') {
      return json(route, answer, { code: options.passwordErrorCode ?? 'PASSWORD_POLICY', details: { violations: options.passwordViolations ?? [] } });
    }
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/me/security-history?**', async (route) => {
    const answer = await (options.history?.(new URL(route.request().url())) ?? []);
    if (typeof answer === 'number') return json(route, answer, { code: 'MOCK_ERROR' });
    return json(route, 200, answer);
  });
}
