import { expect, test, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockAuth } from './support/auth-mock';
import { mockApi, thread } from './support/mock-api';

// PLAN-11/TK-04, SPEC-12/R-05: bậc 1 không đăng ký service worker và không tạo kho Cache Storage. Test canh giữ cho các bậc sau.
const fixtureBody = (name: string) => (JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as { body: unknown }).body;
const fulfillFixture = (name: string) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureBody(name)) });

const expectNoServiceWorker = async (page: Page, where: string) => {
  const state = await page.evaluate(async () => ({
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
    controller: navigator.serviceWorker.controller,
    caches: await caches.keys(),
  }));
  expect(state, where).toEqual({ registrations: 0, controller: null, caches: [] });
};

test('SPEC-12/AC-10 hồ sơ sạch: /login, đăng nhập rồi /inbox, /calendar, /drive đều không có service worker, controller hay Cache Storage', async ({ page }) => {
  // Mỗi test của Playwright chạy trong hồ sơ mới nên chưa có service worker hay Cache Storage nào.
  await mockAuth(page, {
    session: 'anonymous',
    login: () => ({ role: 'alias', displayName: 'Nguyen An', mustChangePassword: false, resetNotices: [] }),
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
  await expectNoServiceWorker(page, '/login');

  // Từ đây phiên là alias (route đăng ký sau thắng route trước).
  await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
  await page.route('**/api/drive/usage', fulfillFixture('drive-usage.response'));
  await page.route('**/api/drive/items?**', fulfillFixture('drive-list.response'));
  await page.route(/\/api\/calendar\//, fulfillFixture('calendar-events.response'));

  await page.getByLabel('Địa chỉ email').fill('an@example.test');
  await page.getByLabel('Mật khẩu').fill('Mat-khau-1');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/inbox/);
  await expect(page.locator('.thread-list-rows')).toBeVisible();
  await expectNoServiceWorker(page, '/inbox');

  for (const path of ['/calendar', '/drive']) {
    await page.goto(path);
    await expect(page.locator('#root')).not.toBeEmpty();
    await expectNoServiceWorker(page, path);
  }
});
