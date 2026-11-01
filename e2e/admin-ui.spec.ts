import { expect, test, type Page } from '@playwright/test';
import { account, mockAdmin } from './support/admin-mock';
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

// PLAN-7/TK-02: danh sách tài khoản (SPEC-6/R-02, R-03, R-08).
const accounts = (count: number) => Array.from({ length: count }, (_, i) => account(i + 1));

test.describe('danh sách tài khoản', () => {
  test('SPEC-6/AC-04 đang tải hiện 5 dòng skeleton, rồi 3 tài khoản', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { accounts: async () => (await gate, { items: accounts(3), total: 3 }) });
    await page.goto('/admin/accounts');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-04') });
    release();
    await expect(page.getByText('nguoi1@example.test')).toBeVisible();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-04-loaded') });
  });

  test('SPEC-6/AC-05 0 tài khoản: câu giải thích, không có bảng và không có nút trong vùng danh sách', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [], total: 0 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Không có tài khoản nào.')).toBeVisible();
    await expect(page.locator('table')).toHaveCount(0);
    await expect(page.locator('.accounts-list button')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-05') });
  });

  test('SPEC-6/AC-06 lỗi lần tải đầu: banner có Thử lại; AC-07 bấm Thử lại thì skeleton rồi 3 tài khoản', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { accounts: async () => (++calls === 1 ? 500 : (await gate, { items: accounts(3), total: 3 })) });
    await page.goto('/admin/accounts');
    const banner = page.getByRole('alert');
    await expect(banner).toContainText('Không tải được danh sách tài khoản. Hãy thử lại.');
    await expect(page.locator('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-06') });
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-07-loading') });
    release();
    await expect(page.getByText('nguoi3@example.test')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-07') });
  });

  test('SPEC-6/AC-08 ở 1280: bảng sáu cột; huy hiệu Đang bật #2563eb, Đang chờ dọn #dc2626, Đã tắt #475569', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('thead th')).toHaveText(['Địa chỉ', 'Tên hiển thị', 'Hub', 'Vai trò', 'Trạng thái', 'Thao tác']);
    const colors = await page.locator('.account-state').evaluateAll((badges) => badges.map((badge) => [badge.textContent, getComputedStyle(badge).color]));
    expect(colors).toEqual([
      ['Đang bật', 'rgb(37, 99, 235)'],
      ['Đang chờ dọn', 'rgb(220, 38, 38)'],
      ['Đã tắt', 'rgb(71, 85, 105)'],
    ]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-08') });
  });

  test('SPEC-6/AC-09 ở 375: mỗi tài khoản là một thẻ, địa chỉ 80 ký tự không làm trang cuộn ngang, ba nút trong khung nhìn', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const longAddress = `${'d'.repeat(66)}@example.test`;
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: longAddress }), account(2)], total: 2 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByText(longAddress)).toBeVisible();
    expect(await page.locator('tbody tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('block');
    await noHorizontalScroll(page);
    const viewport = page.viewportSize()!;
    for (const name of ['Chi tiết', 'Tắt login', 'Xóa']) {
      const box = (await page.locator('tbody tr').first().getByRole('button', { name }).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-09') });
  });

  test('SPEC-6/AC-10 51 tài khoản: trang 1 có 50 dòng và Trang trước khóa; Trang sau ra 1 dòng và Trang sau khóa; AC-11 đúng 50 thì cả hai khóa', async ({ page }) => {
    await mockAdmin(page, {
      accounts: (url) => (url.searchParams.get('page') === '2' ? { items: [account(51)], total: 51 } : { items: accounts(50), total: 51 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Trang 1 (51 tài khoản)')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(50);
    await expect(page.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Trang sau' })).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-10') });
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect(page.getByText('Trang 2 (51 tài khoản)')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Trang sau' })).toBeDisabled();

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockAdmin(page, { accounts: () => ({ items: accounts(50), total: 50 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Trang 1 (50 tài khoản)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
  });

  test('SPEC-6/AC-17 tắt login trả LAST_ADMIN: banner lỗi gần bảng, trạng thái không đổi', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { role: 'admin' })], total: 1 }) });
    await page.route('**/api/admin/accounts/*/disable', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'LAST_ADMIN' }) }));
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Tắt login' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Không thực hiện được: đây là admin đang bật cuối cùng.');
    expect(await alert.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(220, 38, 38)');
    await expect(page.locator('.account-state')).toHaveText('Đang bật');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-17') });
  });

  test('SPEC-6/AC-24 lọc từ trạng thái rỗng: hiện 5 dòng skeleton rồi kết quả mới', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, {
      accounts: async (url) => (url.searchParams.get('filter') === 'lan' ? (await gate, { items: [account(1)], total: 1 }) : { items: [], total: 0 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Không có tài khoản nào.')).toBeVisible();
    await page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị').fill('lan');
    await page.getByRole('button', { name: 'Lọc' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-24') });
    release();
    await expect(page.getByText('nguoi1@example.test')).toBeVisible();
  });
});
