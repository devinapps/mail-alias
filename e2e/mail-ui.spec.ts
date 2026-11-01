import { expect, test } from '@playwright/test';
import { mockApi, thread } from './support/mock-api';

// PLAN-6/TK-03: khung ứng dụng mail theo hai bề rộng (SPEC-5/R-01). Ảnh chụp đặt tên theo AC cho ui-review.
const shot = (name: string) => `test-results/ui/${name}.png`;
const views = ['Inbox', 'Sent', 'Spam', 'Trash', 'Imported'];

test.describe('khung ứng dụng mail', () => {
  test('SPEC-5/AC-01 ở 1280: sidebar năm view đúng thứ tự, ô tìm kiếm trên cùng, nút Soạn thư, không có thanh dưới', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const nav = page.getByRole('navigation', { name: 'Các danh sách thư' });
    await expect(nav.getByRole('link')).toHaveText(views);
    await expect(nav.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    const navBox = (await nav.boundingBox())!;
    expect(navBox.x).toBeLessThan(40);
    expect(navBox.width).toBeLessThan(300);
    expect(navBox.height).toBeGreaterThan(200);
    const search = page.getByTestId('mail-search');
    expect((await search.boundingBox())!.y).toBeLessThan(120);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('nav')!).position)).not.toBe('fixed');
    await page.screenshot({ path: shot('SPEC-5-AC-01') });
  });

  test('SPEC-5/AC-02 ở 375: thanh dưới năm view đúng thứ tự, nút Soạn thư nổi, không có sidebar', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const nav = page.getByRole('navigation', { name: 'Các danh sách thư' });
    await expect(nav.getByRole('link')).toHaveText(views);
    await expect(nav.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    const viewport = page.viewportSize()!;
    const navBox = (await nav.boundingBox())!;
    expect(navBox.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(navBox.y + navBox.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(await nav.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const compose = page.getByRole('link', { name: 'Soạn thư' });
    expect(await compose.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const composeBox = (await compose.boundingBox())!;
    expect(composeBox.y + composeBox.height).toBeLessThanOrEqual(navBox.y);
    await page.screenshot({ path: shot('SPEC-5-AC-02') });
  });

  test('SPEC-5/AC-19 phiên admin mở /mail: chuyển về /admin, không có sidebar, thanh dưới hay nút Soạn thư', async ({ page }) => {
    await mockApi(page, { role: 'admin' });
    await page.goto('/mail');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
  });
});
