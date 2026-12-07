import { expect, test, type Page } from '@playwright/test';
import { mockAdmin } from './support/admin-mock';
import { mockAuth } from './support/auth-mock';
import { checkAxe } from './support/axe';

// PLAN-7/TK-40: Đổi mật khẩu và Lịch sử bảo mật của admin không bị buộc đổi mật khẩu nằm dưới khung quản trị (SPEC-6/R-01, R-06, ASM-37).
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const noCurrentItem = async (page: Page) => {
  const menu = page.getByRole('navigation', { name: 'Quản trị' });
  await expect(menu.getByRole('link')).toHaveText(MENU);
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(0);
};
const adminApp = (page: Page) => page.locator(page.viewportSize()!.width >= 768 ? '.app-shell-switcher' : '.app-bottom-nav').getByRole('link', { name: 'Quản trị' });

test.describe('trang tài khoản của admin trong khung quản trị', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page, { session: 'admin' });
    await mockAdmin(page);
    await page.route('**/api/me/security-history?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  });

  test('SPEC-6/AC-173 ở 1280 mở /admin/hubs, bấm ☰ ẩn sidebar, rồi /change-password và /security-history: "Quản trị" là mục mở, sidebar vẫn ẩn; bấm ☰ thì sidebar bảy mục không mục nào là trang hiện tại; không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub' })).toBeVisible();
    await page.getByRole('button', { name: '☰' }).click();
    await expect(page.locator('.app-shell-menu')).toHaveCount(0);
    // Chuyển trang trong app (không tải lại) để ☰ giữ trạng thái: qua menu tài khoản.
    for (const [item, heading] of [['Đổi mật khẩu', 'Đổi mật khẩu'], ['Lịch sử bảo mật', 'Lịch sử bảo mật']] as const) {
      await page.locator('header.session-bar [data-session-part="menu"]').click();
      await page.getByRole('menuitem', { name: item }).click();
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await expect(adminApp(page)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.app-shell-menu')).toHaveCount(0);
      await noHorizontalScroll(page);
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-173-hidden') });
    await page.getByRole('button', { name: '☰' }).click();
    await noCurrentItem(page);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-173') });
    await checkAxe(page, 'SPEC-6-AC-173');
  });

  test('SPEC-6/AC-173 ở 375 mở /change-password: hàng chọn view bảy mục không mục nào là trang hiện tại, thanh dưới bốn mục với "Quản trị" đang mở; không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await page.goto('/change-password');
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    await noCurrentItem(page);
    await expect(page.locator('.app-bottom-nav .app-nav-item')).toHaveCount(4);
    await expect(adminApp(page)).toHaveAttribute('aria-current', 'page');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-173') });
  });
});
