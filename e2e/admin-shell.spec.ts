import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { mockAdmin } from './support/admin-mock';
import { mockApi } from './support/mock-api';

// PLAN-7/TK-11: khung quản trị 3.0.0 trong shell chung (SPEC-6/R-01, R-12, R-26). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const HINT = 'Tài khoản admin không có hộp thư, lịch hay Drive.';
const NEW_PAGES = ['/admin/upgrades', '/admin/conversions', '/admin/announcements', '/admin/reconciliation'];
const rail = (page: Page) => page.locator('.app-shell-rail');
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
// Đếm lời gọi API có tiền tố cho trước.
const countCalls = (page: Page, prefix: string) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith(prefix)) calls.push(request.url());
  });
  return calls;
};

test.describe('khung quản trị 3.0.0', () => {
  test('SPEC-6/AC-57 admin ở /admin/hubs bấm icon "Quản trị": /admin/accounts mở, "Quản trị" là mục mở, cột menu là bảy mục quản trị', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
    await rail(page).getByRole('link', { name: 'Quản trị' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(rail(page).getByRole('link', { name: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.app-shell-menu a')).toHaveText(MENU);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-57') });
    await checkAxe(page, 'SPEC-6-AC-57');
  });

  test('SPEC-6/AC-58 phiên alias ở /inbox: cột icon (1280) và ngăn kéo ☰ (375) không có "Quản trị"', async ({ page }, testInfo) => {
    await mockApi(page);
    await page.goto('/inbox');
    if (testInfo.project.name === 'w375') {
      await page.getByRole('button', { name: '☰' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    }
    await expect(rail(page).locator('.app-nav-item')).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(page.getByText('Quản trị', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-58') });
    await checkAxe(page, 'SPEC-6-AC-58');
  });

  test('SPEC-6/AC-59 phiên alias mở bốn trang quản trị mới: mỗi lần về /inbox, 0 lời gọi API quản trị, không có nút của các trang đó', async ({ page }) => {
    await mockApi(page);
    const calls = countCalls(page, '/api/admin');
    for (const path of NEW_PAGES) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/inbox$/);
      for (const name of ['Tạo admin', 'Kiểm delegation', 'Xem trước', 'Gửi', 'Chạy đối soát']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-59') });
    await checkAxe(page, 'SPEC-6-AC-59');
  });

  test('SPEC-6/AC-114 chưa đăng nhập mở /admin/upgrades: trang đăng nhập, 0 lời gọi API quản trị; đăng nhập bằng admin thì /admin/upgrades mở', async ({ page }) => {
    await mockAdmin(page);
    let signedIn = false;
    await page.route('**/api/auth/session', (route) =>
      signedIn
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] }) })
        : route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"UNAUTHENTICATED"}' }),
    );
    await page.route('**/api/auth/login', (route) => {
      signedIn = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'admin', displayName: 'Quản trị', mustChangePassword: false, resetNotices: [] }) });
    });
    const calls = countCalls(page, '/api/admin');
    await page.goto('/admin/upgrades');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Địa chỉ email')).toBeVisible();
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-114') });
    await checkAxe(page, 'SPEC-6-AC-114');
    await page.getByLabel('Địa chỉ email').fill('qt@example.test');
    await page.getByLabel('Mật khẩu').fill('Mat-khau-1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/admin\/upgrades$/);
    await expect(page.getByRole('heading', { name: 'Nâng cấp alias' })).toBeVisible();
  });

  test('SPEC-6/AC-115 phiên alias mở /admin/reconciliation: về /inbox, 0 lời gọi API đối soát', async ({ page }) => {
    await mockApi(page);
    const calls = countCalls(page, '/api/admin/reconciliation');
    await page.goto('/admin/reconciliation');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(rail(page).locator('.app-nav-item')).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-115') });
    await checkAxe(page, 'SPEC-6-AC-115');
  });

  test('SPEC-6/AC-127 admin ở /admin/accounts rộng 1280: bốn icon, ba icon đầu mờ; rê chuột hiện chú thích; bấm không đổi trang; Tab tới Lịch cũng hiện chú thích', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const items = rail(page).locator('.app-nav-item');
    await expect(items).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    for (const index of [0, 1, 2]) {
      await expect(items.nth(index)).toHaveAttribute('aria-disabled', 'true');
      expect(Number(await items.nth(index).evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);
    }
    expect(Number(await items.nth(3).evaluate((element) => getComputedStyle(element).opacity))).toBe(1);
    const hint = page.getByRole('tooltip');
    await expect(hint).toBeHidden();
    await items.nth(0).hover();
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(HINT);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-127') });
    await checkAxe(page, 'SPEC-6-AC-127');
    // Mục mờ là aria-disabled nên Playwright không coi là bấm được; bấm thẳng để kiểm trang không đổi.
    await items.nth(0).click({ force: true });
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await page.mouse.move(900, 400);
    await items.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(items.nth(1)).toBeFocused();
    await expect(hint).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-127-focus') });
    await checkAxe(page, 'SPEC-6-AC-127-focus');
  });

  test('SPEC-6/AC-128 admin ở /admin/accounts rộng 375 bấm ☰: ngăn kéo có ba mục mờ, dòng chú thích dưới chúng, Quản trị và bảy mục menu; bấm Hộp thư không đổi trang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    await expect(page.locator('.app-shell-rail')).toBeHidden();
    await page.getByRole('button', { name: '☰' }).click();
    const drawer = page.getByRole('dialog');
    const items = drawer.locator('.app-nav-item');
    await expect(items).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    const note = drawer.getByText(HINT);
    await expect(note).toBeVisible();
    const [drive, noteBox, admin] = [(await items.nth(2).boundingBox())!, (await note.boundingBox())!, (await items.nth(3).boundingBox())!];
    expect(noteBox.y).toBeGreaterThanOrEqual(drive.y + drive.height - 1);
    expect(admin.y).toBeGreaterThanOrEqual(noteBox.y + noteBox.height - 1);
    await expect(drawer.locator('.app-shell-menu a')).toHaveText(MENU);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-128') });
    await checkAxe(page, 'SPEC-6-AC-128');
    // Mục mờ là aria-disabled nên Playwright không coi là bấm được; bấm thẳng để kiểm trang không đổi.
    await items.nth(0).click({ force: true });
    await expect(page).toHaveURL(/\/admin\/accounts$/);
  });
});
