import { expect, test, type Page } from '@playwright/test';
import { mockAdmin } from './support/admin-mock';
import { checkAxe } from './support/axe';

// PLAN-7/TK-40: phiên bị buộc đổi mật khẩu mở /admin/* và đường quay lại sau đăng nhập (SPEC-6/R-26, R-12, ASM-21, ASM-30, ASM-31).
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const ADMIN = { address: 'admin2@example.test', displayName: 'Quản trị', role: 'admin' as const };
const ALIAS = { address: 'lan0@example.test', displayName: 'Lan', role: 'alias' as const };

// Máy chủ giả có trạng thái: phiên hiện tại (null là chưa đăng nhập), mật khẩu tạm hay đã đổi; đổi mật khẩu thì mọi phiên bị thu hồi (SPEC-1/R-10).
async function mockServer(page: Page, who: typeof ADMIN | typeof ALIAS, start: 'anonymous' | 'signed-in') {
  await mockAdmin(page);
  const server = { session: start === 'signed-in' ? who : null, mustChange: true, adminCalls: [] as string[] };
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/admin')) server.adminCalls.push(pathname);
  });
  const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill(server.session ? json(200, { ...server.session, mustChangePassword: server.mustChange, resetNotices: [] }) : json(401, { code: 'UNAUTHENTICATED' })),
  );
  await page.route('**/api/auth/login', (route) => {
    server.session = who;
    return route.fulfill(json(200, { role: who.role, displayName: who.displayName, mustChangePassword: server.mustChange, resetNotices: [] }));
  });
  await page.route('**/api/auth/password', (route) => {
    server.session = null;
    server.mustChange = false;
    return route.fulfill({ status: 204 });
  });
  return server;
}
const signIn = async (page: Page, password: string) => {
  await page.getByLabel('Địa chỉ email').fill(ADMIN.address);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
};
const changePassword = async (page: Page) => {
  await page.getByLabel('Mật khẩu hiện tại').fill('Tam#12345');
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Moi#12345');
  await page.getByLabel('Nhập lại mật khẩu mới').fill('Moi#12345');
  await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
};
// Ghi lại mọi đường điều hướng của trang để kiểm "vào /admin rồi /admin/accounts".
const trackPaths = (page: Page) => {
  const paths: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname);
  });
  return paths;
};
const urlPath = (page: Page) => new URL(page.url()).pathname;

test.describe('phiên bị buộc đổi mật khẩu mở trang quản trị', () => {
  test('SPEC-6/AC-145 admin bị buộc đổi mật khẩu mở /admin/hubs ở 1280: tới /change-password, chỉ có thanh trên logo và nút tài khoản, không khung quản trị, sidebar, bộ chuyển ứng dụng, thanh dưới, danh sách hub, lỗi 403; 0 lời gọi API quản trị', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    const server = await mockServer(page, ADMIN, 'signed-in');
    await page.goto('/admin/hubs');
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    const bar = page.locator('header.session-bar');
    await expect(page.locator('header.session-bar')).toHaveCount(1);
    await expect(bar.locator('a[data-session-part], button[data-session-part]')).toHaveCount(2);
    await expect(bar.getByRole('link', { name: 'InApps' })).toBeVisible();
    await expect(bar.locator('[data-session-part="menu"]')).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.locator('.app-shell-menu, .app-bottom-nav, .view-row')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Hub' })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(server.adminCalls).toEqual([]);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-145') });
    await checkAxe(page, 'SPEC-6-AC-145');
  });

  test('SPEC-6/AC-146 admin bị buộc đổi mật khẩu ở 375: /admin/accounts rồi /admin/audit đều tới /change-password không thanh dưới, hàng chọn view, 0 lời gọi API quản trị; đổi xong về /login có câu "Mật khẩu đã được cập nhật…"; đăng nhập lại thì /admin rồi /admin/accounts, 0 lời gọi API audit', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const server = await mockServer(page, ADMIN, 'signed-in');
    for (const path of ['/admin/accounts', '/admin/audit']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/change-password$/);
      await expect(page.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
      await expect(page.locator('.app-bottom-nav, .view-row')).toHaveCount(0);
      await expect(page.getByRole('navigation')).toHaveCount(0);
    }
    expect(server.adminCalls).toEqual([]);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-146') });
    await changePassword(page);
    await expect(page.getByText('Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới.')).toBeVisible();
    const paths = trackPaths(page);
    await signIn(page, 'Moi#12345');
    await expect(page.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
    // Điều hướng trong app (pushState/replace) không phát framenavigated cho mọi lần; đường cuối và không có lời gọi audit là bằng chứng chính.
    expect(urlPath(page)).toBe('/admin/accounts');
    expect(paths).not.toContain('/admin/audit');
    expect(server.adminCalls.filter((path) => path.startsWith('/api/admin/audit'))).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-146-relogin') });
  });

  test('SPEC-6/AC-152 alias bị buộc đổi mật khẩu mở /admin/hubs: tới /change-password trong một lần chuyển (không qua /inbox), không menu quản trị, 0 lời gọi API quản trị', async ({ page }) => {
    const server = await mockServer(page, ALIAS, 'signed-in');
    const paths = trackPaths(page);
    await page.goto('/admin/hubs');
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    expect(paths).not.toContain('/inbox');
    await expect(page.getByRole('navigation')).toHaveCount(0);
    expect(server.adminCalls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-152') });
  });

  test('SPEC-6/AC-172 (a) /admin/hubs mở khi chưa đăng nhập, đăng nhập bằng mật khẩu tạm, đổi mật khẩu, đăng nhập lại: /admin/accounts, không phải /admin/hubs; (b) /admin/audit mở sau lượt đổi thì đăng nhập xong mở /admin/audit', async ({ page }) => {
    const server = await mockServer(page, ADMIN, 'anonymous');
    await page.goto('/admin/hubs');
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, 'Tam#12345');
    await expect(page).toHaveURL(/\/change-password$/);
    await changePassword(page);
    await signIn(page, 'Moi#12345');
    await expect(page.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
    expect(urlPath(page)).toBe('/admin/accounts');
    expect(server.adminCalls.filter((path) => path.startsWith('/api/admin/hubs'))).toEqual([]);
    // (b) chưa đăng nhập, mở /admin/audit rồi đăng nhập bằng mật khẩu mới.
    server.session = null;
    await page.goto('/admin/audit');
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, 'Moi#12345');
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(page.getByRole('heading', { name: 'Nhật ký audit' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-172') });
  });
});
