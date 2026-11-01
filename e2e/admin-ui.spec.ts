import { expect, test, type Page } from '@playwright/test';
import { mockAdmin } from './support/admin-mock';
import { mockApi } from './support/mock-api';

// PLAN-7: giao diện quản trị theo hai bề rộng (SPEC-6). Ảnh chụp đặt tên theo AC và bề rộng cho ui-review.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

// PLAN-7/TK-01: khung quản trị và điều hướng (SPEC-6/R-01).
test.describe('khung quản trị', () => {
  test('SPEC-6/AC-01 ở 1280: trang chủ admin có thanh phiên, tiêu đề "Quản trị" và hai thẻ lớn', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin');
    await expect(page.locator('header.session-bar')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quản trị' })).toBeVisible();
    const cards = page.locator('a.admin-card');
    await expect(cards).toHaveText(['Tài khoản', 'Nhật ký audit']);
    const [first, second] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
    expect(first.height).toBeGreaterThanOrEqual(60);
    expect(second.x).toBeGreaterThan(first.x + first.width - 1);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-01') });
  });

  test('SPEC-6/AC-02 ở 375: hai thẻ xếp dọc, mỗi thẻ rộng bằng vùng nội dung, trang không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin');
    const cards = page.locator('a.admin-card');
    await expect(cards).toHaveCount(2);
    const [first, second] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
    expect(second.y).toBeGreaterThan(first.y + first.height - 1);
    expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
    expect(first.width).toBeGreaterThanOrEqual(375 - 2 * 16 - 1);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-02') });
  });

  test('SPEC-6/AC-03 ở /admin/accounts điều hướng quản trị có "Tài khoản" đang là trang hiện tại', async ({ page }) => {
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const nav = page.getByRole('navigation', { name: 'Quản trị' });
    await expect(nav.getByRole('link')).toHaveText(['Tài khoản', 'Nhật ký audit']);
    await expect(nav.getByRole('link', { name: 'Tài khoản' })).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-03') });
  });

  test('SPEC-6/AC-23 phiên alias mở /admin bị từ chối: chuyển về /inbox, không có điều hướng quản trị', async ({ page }) => {
    await mockApi(page);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.locator('a.admin-card')).toHaveCount(0);
    await expect(page.locator('nav.admin-nav')).toHaveCount(0);
  });
});
