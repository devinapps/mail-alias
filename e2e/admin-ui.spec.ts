import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, auditEntry, hubItem, mockAdmin } from './support/admin-mock';
import { mockApi } from './support/mock-api';

// PLAN-7: giao diện quản trị theo hai bề rộng (SPEC-6). Ảnh chụp đặt tên theo AC và bề rộng cho ui-review.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const rail = (page: Page) => page.locator('.app-shell-rail');
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

// PLAN-7/TK-01: khung quản trị và điều hướng (SPEC-6/R-01).
test.describe('khung quản trị', () => {
  test('SPEC-6/AC-01 ở 1280: /admin chuyển tới /admin/accounts; thanh phiên, icon "Quản trị" đang mở, cột menu bảy mục theo thứ tự, không có ba thẻ lớn', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(page.locator('header.session-bar')).toBeVisible();
    await expect(rail(page).getByRole('link', { name: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.app-shell-menu a')).toHaveText(MENU);
    await expect(page.locator('a.admin-card')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-01') });
    await checkAxe(page, 'SPEC-6-AC-01');
  });

  test('SPEC-6/AC-02 ở 375: trước khi bấm ☰ không thấy cột icon và cột menu; ngăn kéo có "Quản trị" và bảy mục; không cuộn ngang; bấm "Hub" thì /admin/hubs mở và ngăn kéo đóng', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
    await expect(rail(page)).toBeHidden();
    await expect(page.locator('.app-shell-menu')).toBeHidden();
    await page.getByRole('button', { name: '☰' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: 'Quản trị' })).toBeVisible();
    await expect(drawer.locator('.app-shell-menu a')).toHaveText(MENU);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-02') });
    await checkAxe(page, 'SPEC-6-AC-02');
    await drawer.locator('.app-shell-menu a', { hasText: /^Hub$/ }).click();
    await expect(page).toHaveURL(/\/admin\/hubs$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-02-after') });
    await checkAxe(page, 'SPEC-6-AC-02-after');
  });

  test('SPEC-6/AC-03 ở /admin/accounts mục "Tài khoản" là trang hiện tại (nền accent-soft, chữ accent-soft-text), sáu mục còn lại không; tiêu đề "Tài khoản"', async ({ page }, testInfo) => {
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
    if (testInfo.project.name === 'w375') await page.getByRole('button', { name: '☰' }).click();
    const items = page.locator('.app-shell-menu a');
    await expect(items).toHaveText(MENU);
    await expect(items.nth(0)).toHaveAttribute('aria-current', 'page');
    await expect(items.nth(0)).toHaveCSS('background-color', 'rgb(255, 244, 237)');
    await expect(items.nth(0)).toHaveCSS('color', 'rgb(154, 52, 18)');
    for (let index = 1; index < MENU.length; index++) await expect(items.nth(index)).not.toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-03') });
    await checkAxe(page, 'SPEC-6-AC-03');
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
    await checkAxe(page, 'SPEC-6-AC-04');
    release();
    await expect(page.getByText('nguoi1@example.test')).toBeVisible();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-04-loaded') });
    await checkAxe(page, 'SPEC-6-AC-04-loaded');
  });

  test('SPEC-6/AC-05 0 tài khoản: câu giải thích, không có bảng và không có nút trong vùng danh sách', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [], total: 0 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Không có tài khoản nào.')).toBeVisible();
    await expect(page.locator('table')).toHaveCount(0);
    await expect(page.locator('.accounts-list button')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-05') });
    await checkAxe(page, 'SPEC-6-AC-05');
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
    await checkAxe(page, 'SPEC-6-AC-06');
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-07-loading') });
    await checkAxe(page, 'SPEC-6-AC-07-loading');
    release();
    await expect(page.getByText('nguoi3@example.test')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-07') });
    await checkAxe(page, 'SPEC-6-AC-07');
  });

  test('SPEC-6/AC-08 ở 1280: bảng sáu cột; huy hiệu Đang bật #b8380f, Đang chờ dọn #b91c1c, Đã tắt #5c5d5d', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('thead th')).toHaveText(['Địa chỉ', 'Tên hiển thị', 'Hub', 'Vai trò', 'Trạng thái', 'Thao tác']);
    const colors = await page.locator('.account-state').evaluateAll((badges) => badges.map((badge) => [badge.textContent, getComputedStyle(badge).color]));
    expect(colors).toEqual([
      ['Đang bật', 'rgb(184, 56, 15)'],
      ['Đang chờ dọn', 'rgb(185, 28, 28)'],
      ['Đã tắt', 'rgb(92, 93, 93)'],
    ]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-08') });
    await checkAxe(page, 'SPEC-6-AC-08');
  });

  test('SPEC-6/AC-09 ở 375: mỗi tài khoản là một thẻ, địa chỉ 80 ký tự không làm trang cuộn ngang, địa chỉ và ba nút trong khung nhìn, không có nút Chi tiết', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const longAddress = `${'d'.repeat(66)}@example.test`;
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: longAddress }), account(2)], total: 2 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByText(longAddress)).toBeVisible();
    expect(await page.locator('tbody tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('block');
    await noHorizontalScroll(page);
    const viewport = page.viewportSize()!;
    for (const name of [longAddress, 'Đặt lại mật khẩu', 'Tắt login', 'Xóa']) {
      const box = (await page.locator('tbody tr').first().getByRole('button', { name }).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    await expect(page.getByRole('button', { name: 'Chi tiết' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-09') });
    await checkAxe(page, 'SPEC-6-AC-09');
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
    // Nút khóa vẫn đọc được: chữ #5c5d5d trên nền #f0f0f0, tỷ lệ tương phản từ 4.5:1 trở lên (SPEC-6/N-02).
    const disabledColors = await page.getByRole('button', { name: 'Trang trước' }).evaluate((element) => [getComputedStyle(element).color, getComputedStyle(element).backgroundColor, getComputedStyle(element).opacity]);
    expect(disabledColors).toEqual(['rgb(92, 93, 93)', 'rgb(240, 240, 240)', '1']);
    await page.getByText('Trang 1 (51 tài khoản)').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-10') });
    await checkAxe(page, 'SPEC-6-AC-10');
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect(page.getByText('Trang 2 (51 tài khoản)')).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-10-page2') });
    await checkAxe(page, 'SPEC-6-AC-10-page2');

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
    expect(await alert.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(185, 28, 28)');
    await expect(page.locator('.account-state')).toHaveText('Đang bật');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-17') });
    await checkAxe(page, 'SPEC-6-AC-17');
  });

  test('SPEC-6/AC-24 lọc từ trạng thái rỗng rồi từ trạng thái lỗi: mỗi lần hiện 5 dòng skeleton rồi kết quả mới, banner cũ biến mất', async ({ page }) => {
    let lanCalls = 0;
    let releaseFirst: () => void = () => undefined;
    let releaseSecond: () => void = () => undefined;
    const first = new Promise<void>((resolve) => (releaseFirst = resolve));
    const second = new Promise<void>((resolve) => (releaseSecond = resolve));
    await mockAdmin(page, {
      accounts: async (url) => {
        if (url.searchParams.get('filter') !== 'lan') return { items: [], total: 0 };
        lanCalls += 1;
        if (lanCalls === 1) return (await first, 500);
        return (await second, { items: [account(1, { address: 'lan0@example.test', display_name: 'Nguyễn Thị Lan' })], total: 1 });
      },
    });
    await page.goto('/admin/accounts');
    await expect(page.getByText('Không có tài khoản nào.')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-24-empty-before') });
    await checkAxe(page, 'SPEC-6-AC-24-empty-before');
    const filter = page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị');
    await filter.fill('lan');
    await page.getByRole('button', { name: 'Lọc' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-24') });
    await checkAxe(page, 'SPEC-6-AC-24');
    releaseFirst();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-24-error-before') });
    await checkAxe(page, 'SPEC-6-AC-24-error-before');
    await page.getByRole('button', { name: 'Lọc' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await expect(page.getByRole('alert')).toHaveCount(0);
    releaseSecond();
    await expect(page.getByText('lan0@example.test')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-24-after') });
    await checkAxe(page, 'SPEC-6-AC-24-after');
  });
});

// PLAN-7/TK-03: form tạo alias, hộp thoại xóa và khung chi tiết (SPEC-6/R-04).
test.describe('form, hộp thoại và chi tiết', () => {
  test('SPEC-6/AC-12 Tạo alias: form bốn trường, nút "Tạo alias" nền #3f4040 chữ #ffffff và nút "Hủy"', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: accounts(2), total: 2 }) });
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Tạo alias' }).click();
    const form = page.getByRole('form', { name: 'Tạo alias' });
    for (const label of ['Địa chỉ alias', 'Tên hiển thị', 'Mật khẩu', 'Hub']) await expect(form.getByLabel(label)).toBeVisible();
    const submit = form.getByRole('button', { name: 'Tạo alias' });
    // Nút bị khóa tới khi danh sách hub tải xong; chỉ đọc màu khi đã bật.
    await expect(submit).toBeEnabled();
    expect(await submit.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(63, 64, 64)', 'rgb(255, 255, 255)']);
    await expect(form.getByRole('button', { name: 'Hủy' })).toBeVisible();
    // SPEC-6 1.1.0: form nằm trong popup giữa màn hình trên lớp phủ.
    const popup = page.getByRole('dialog', { name: 'Tạo alias' });
    expect(await page.locator('.dialog-overlay').evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const box = (await popup.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-12') });
    await checkAxe(page, 'SPEC-6-AC-12');
  });

  test('SPEC-6/AC-47 popup tạo alias ở 375x640: không vượt khung nhìn, trang không cuộn ngang, nút "Tạo alias" và "Hủy" thấy và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    await mockAdmin(page, { accounts: () => ({ items: accounts(2), total: 2 }) });
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Tạo alias' }).click();
    const popup = page.getByRole('dialog', { name: 'Tạo alias' });
    const box = (await popup.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    await noHorizontalScroll(page);
    for (const name of ['Tạo alias', 'Hủy']) {
      const button = popup.getByRole('button', { name });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport();
    }
    await expect(popup.getByRole('button', { name: 'Tạo alias' })).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-47') });
    await checkAxe(page, 'SPEC-6-AC-47');
    await popup.getByRole('button', { name: 'Hủy' }).click();
    await expect(popup).toHaveCount(0);
  });

  test('SPEC-6/AC-13 địa chỉ đã có: dòng lỗi màu #b91c1c và form giữ nội dung đã nhập', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: accounts(1), total: 1 }) });
    await page.route('**/api/admin/aliases', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'ACCOUNT_ADDRESS_EXISTS' }) }));
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Tạo alias' }).click();
    const form = page.getByRole('form', { name: 'Tạo alias' });
    await form.getByLabel('Địa chỉ alias').fill('trung@example.test');
    await form.getByLabel('Tên hiển thị').fill('Trung');
    await form.getByLabel('Mật khẩu').fill('Mat-khau-1!');
    await form.getByRole('button', { name: 'Tạo alias' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Địa chỉ này đã có tài khoản.');
    expect(await alert.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(185, 28, 28)');
    await expect(form.getByLabel('Địa chỉ alias')).toHaveValue('trung@example.test');
    await expect(form.getByLabel('Tên hiển thị')).toHaveValue('Trung');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-13') });
    await checkAxe(page, 'SPEC-6-AC-13');
  });

  test('SPEC-6/AC-14 Xóa: hộp thoại giữa màn hình trên lớp phủ, nêu địa chỉ, nút "Xác nhận xóa" nền #b91c1c và nút "Hủy"', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: 'lan0@example.test' })], total: 1 }) });
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Xóa' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('lan0@example.test');
    expect(await page.locator('.dialog-overlay').evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const viewport = page.viewportSize()!;
    const box = (await dialog.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
    const confirm = dialog.getByRole('button', { name: 'Xác nhận xóa' });
    expect(await confirm.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(185, 28, 28)');
    await expect(dialog.getByRole('button', { name: 'Hủy' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-14') });
    await checkAxe(page, 'SPEC-6-AC-14');
  });

  test('SPEC-6/AC-15 hộp thoại xóa không vượt khung nhìn; bấm "Hủy" thì đóng và 0 lời gọi API xóa', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: `${'d'.repeat(66)}@example.test` })], total: 1 }) });
    let deletes = 0;
    await page.route('**/api/admin/accounts/*', (route) => {
      if (route.request().method() === 'DELETE') deletes += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Xóa' }).click();
    const dialog = page.getByRole('dialog');
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-15') });
    await checkAxe(page, 'SPEC-6-AC-15');
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(dialog).toHaveCount(0);
    expect(deletes).toBe(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-15-closed') });
    await checkAxe(page, 'SPEC-6-AC-15-closed');
  });

  test('SPEC-6/AC-16 bấm địa chỉ: popup giữa màn hình trên lớp phủ, không vượt khung nhìn, có địa chỉ, tên, vai trò, hub, trạng thái; "Đóng" thì popup đóng', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(1)], total: 1 }) });
    await page.goto('/admin/accounts');
    await page.locator('tbody tr').first().locator('.account-address-link').click();
    const popup = page.getByRole('dialog', { name: 'Chi tiết tài khoản' });
    await expect(popup.locator('dt')).toHaveText(['Địa chỉ', 'Tên hiển thị', 'Vai trò', 'Hub', 'Trạng thái']);
    expect(await page.locator('.dialog-overlay').evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const viewport = page.viewportSize()!;
    const box = (await popup.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-16') });
    await checkAxe(page, 'SPEC-6-AC-16');
    await popup.getByRole('button', { name: 'Đóng' }).click();
    await expect(popup).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-16-closed') });
    await checkAxe(page, 'SPEC-6-AC-16-closed');
  });
});

// PLAN-7/TK-04: nhật ký audit (SPEC-6/R-05).
const entries = (count: number, offset = 0) => Array.from({ length: count }, (_, i) => auditEntry(offset + i + 1));

test.describe('nhật ký audit', () => {
  test('SPEC-6/AC-18 đang tải hiện 5 dòng skeleton, rồi 3 bản ghi', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { audit: async () => (await gate, entries(3)) });
    await page.goto('/admin/audit');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-18') });
    await checkAxe(page, 'SPEC-6-AC-18');
    release();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-18-loaded') });
    await checkAxe(page, 'SPEC-6-AC-18-loaded');
  });

  test('SPEC-6/AC-19 0 bản ghi: "Không có bản ghi nào." và không có bảng', async ({ page }) => {
    await mockAdmin(page, { audit: () => [] });
    await page.goto('/admin/audit');
    await expect(page.getByText('Không có bản ghi nào.')).toBeVisible();
    await expect(page.locator('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-19') });
    await checkAxe(page, 'SPEC-6-AC-19');
  });

  test('SPEC-6/AC-20 lỗi: banner có Thử lại; bấm khi API hồi phục thì skeleton rồi 3 bản ghi', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { audit: async () => (++calls === 1 ? 500 : (await gate, entries(3))) });
    await page.goto('/admin/audit');
    const banner = page.getByRole('alert');
    await expect(banner).toContainText('Không tải được nhật ký audit. Hãy thử lại.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-20-error') });
    await checkAxe(page, 'SPEC-6-AC-20-error');
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-20-loading') });
    await checkAxe(page, 'SPEC-6-AC-20-loading');
    release();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-20') });
    await checkAxe(page, 'SPEC-6-AC-20');
  });

  test('SPEC-6/AC-21 đủ 50 bản ghi: có "Xem thêm" ở cuối; bấm và API trả 2 bản ghi nữa thì có 52 dòng và nút biến mất', async ({ page }) => {
    await mockAdmin(page, { audit: (url) => (url.searchParams.get('offset') === '50' ? entries(2, 50) : entries(50)) });
    await page.goto('/admin/audit');
    await expect(page.locator('tbody tr')).toHaveCount(50);
    const more = page.getByRole('button', { name: 'Xem thêm' });
    await expect(more).toBeVisible();
    const lastRow = (await page.locator('tbody tr').last().boundingBox())!;
    expect((await more.boundingBox())!.y).toBeGreaterThan(lastRow.y);
    await more.scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-21') });
    await checkAxe(page, 'SPEC-6-AC-21');
    await more.click();
    await expect(page.locator('tbody tr')).toHaveCount(52);
    await expect(more).toHaveCount(0);
    await page.locator('tbody tr').last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-21-after'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-21-after');
  });

  test('SPEC-6/AC-22 ở 375: mỗi bản ghi là một thẻ có đủ sáu trường, trang không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page, { audit: () => entries(14) });
    await page.goto('/admin/audit');
    await expect(page.locator('tbody tr')).toHaveCount(14);
    expect(await page.locator('tbody tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('block');
    await expect(page.locator('tbody tr').first().locator('td')).toHaveCount(6);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-22'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-22');
  });

  test('SPEC-6/AC-25 lọc lan0@example.test từ có bản ghi, rồi rỗng, rồi lỗi: mỗi lần hiện 5 dòng skeleton rồi kết quả mới', async ({ page }) => {
    const gates: Array<() => void> = [];
    const wait = () => new Promise<void>((resolve) => gates.push(resolve));
    const pending = [wait(), wait(), wait()];
    let filtered = 0;
    await mockAdmin(page, {
      audit: async (url) => {
        if (url.searchParams.get('account') === null) return entries(14);
        const call = filtered++;
        await pending[call];
        return call === 0 ? [] : call === 1 ? 500 : entries(2).map((entry) => ({ ...entry, target: 'lan0@example.test' }));
      },
    });
    await page.goto('/admin/audit');
    await expect(page.locator('tbody tr')).toHaveCount(14);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-25-data-before') });
    await checkAxe(page, 'SPEC-6-AC-25-data-before');
    const apply = async () => {
      await page.getByLabel('Tài khoản').fill('lan0@example.test');
      await page.getByRole('button', { name: 'Lọc' }).click();
      await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    };
    await apply();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-25') });
    await checkAxe(page, 'SPEC-6-AC-25');
    gates[0]!();
    await expect(page.getByText('Không có bản ghi nào.')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-25-empty-before') });
    await checkAxe(page, 'SPEC-6-AC-25-empty-before');
    await apply();
    gates[1]!();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-25-error-before') });
    await checkAxe(page, 'SPEC-6-AC-25-error-before');
    await apply();
    gates[2]!();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await expect(page.locator('tbody tr').first()).toContainText('lan0@example.test');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-25-after') });
    await checkAxe(page, 'SPEC-6-AC-25-after');
  });
});

// PLAN-7/TK-06: trang Hub, danh sách (SPEC-6/R-09, R-06, R-01).
test.describe('trang Hub', () => {
  const ACCENT = 'rgb(184, 56, 15)';
  const GRAY = 'rgb(92, 93, 93)';
  const hubs = (count: number) => Array.from({ length: count }, (_, index) => hubItem(index + 1));

  test('SPEC-6/AC-26 API chậm: đúng 5 dòng skeleton rồi 3 hub theo thứ tự hub-1, hub-2, hub-3', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { hubs: async () => (await gate, { items: hubs(3) }) });
    await page.goto('/admin/hubs');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-26-loading'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-26-loading');
    release();
    await expect(page.locator('tbody tr td:first-child')).toHaveText(['hub-1@example.test', 'hub-2@example.test', 'hub-3@example.test']);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-26'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-26');
  });

  test('SPEC-6/AC-27 0 hub: "Chưa có hub nào." không bảng, không nút Thử lại', async ({ page }) => {
    await mockAdmin(page, { hubs: () => ({ items: [] }) });
    await page.goto('/admin/hubs');
    await expect(page.getByText('Chưa có hub nào.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Thử lại' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-27'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-27');
  });

  test('SPEC-6/AC-28 lỗi ở lần tải đầu: banner có Thử lại, không bảng; bấm Thử lại thì skeleton rồi 3 hub', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, { hubs: async () => (++calls === 1 ? 500 : (await gate, { items: hubs(3) })) });
    await page.goto('/admin/hubs');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Không tải được danh sách hub.');
    await expect(page.getByRole('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-28'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-28');
    await alert.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-28-loading'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-28-loading');
    release();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-28-after'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-28-after');
  });

  test('SPEC-6/AC-29 ở 1280: bảng bốn cột; hub-1 "Đang bật" #b8380f 10/30 có "Tắt hub", "Sửa sức chứa"; hub-2 "Đã tắt" #5c5d5d 0/30 có "Bật hub"; hub-3 30/30 "Không nhận alias mới"; nút "Kiểm delegation"', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1, { load_google: 10, stored_load: 28 }), hubItem(2, { state: 'disabled' }), hubItem(3, { load_google: 30 })] }),
    });
    await page.goto('/admin/hubs');
    await expect(page.locator('thead th')).toHaveText(['Địa chỉ', 'Trạng thái', 'Tải', 'Thao tác']);
    const rows = page.locator('tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator('td:nth-child(-n+3)')).toHaveText(['hub-1@example.test', 'Đang bật', '10/30']);
    await expect(rows.nth(0).getByRole('button')).toHaveText(['Tắt hub', 'Sửa sức chứa']);
    await expect(rows.nth(1).locator('td:nth-child(-n+3)')).toHaveText(['hub-2@example.test', 'Đã tắt', '0/30']);
    await expect(rows.nth(1).getByRole('button')).toHaveText(['Bật hub', 'Sửa sức chứa']);
    await expect(rows.nth(2).locator('td').nth(2)).toHaveText('30/30Không nhận alias mới');
    const color = (locator: ReturnType<Page['locator']>) => locator.evaluate((element) => getComputedStyle(element).color);
    expect(await color(rows.nth(0).locator('.hub-badge'))).toBe(ACCENT);
    expect(await color(rows.nth(1).locator('.hub-badge'))).toBe(GRAY);
    await expect(page.getByRole('button', { name: 'Kiểm delegation' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-29') });
    await checkAxe(page, 'SPEC-6-AC-29');
  });

  test('SPEC-6/AC-30 địa chỉ hub 80 ký tự không dấu cách: trang không cuộn ngang; ở 1280 không đè cột Trạng thái; ở 375 mỗi hub là một thẻ đủ ba trường', async ({ page }, testInfo) => {
    const long = `${'a'.repeat(67)}@example.test`;
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1, { address: long })] }) });
    await page.goto('/admin/hubs');
    await expect(page.locator('tbody tr td:first-child')).toHaveText(long);
    await noHorizontalScroll(page);
    if (testInfo.project.name === 'w1280') {
      const [address, state] = [(await page.locator('tbody td').nth(0).boundingBox())!, (await page.locator('tbody td').nth(1).boundingBox())!];
      expect(address.x + address.width).toBeLessThanOrEqual(state.x + 1);
    } else {
      await expect(page.locator('thead')).toBeAttached();
      expect((await page.locator('thead').boundingBox())!.width).toBeLessThanOrEqual(1);
      for (const label of ['Địa chỉ', 'Trạng thái', 'Tải']) await expect(page.locator(`tbody td[data-label="${label}"]`)).toBeVisible();
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-30'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-30');
  });

  test('SPEC-6/AC-40 ở 1280 bảy mục menu trong khung nhìn, "Hub" là trang hiện tại; ở 375 trong ngăn kéo ☰ "Hub" là trang hiện tại; không cuộn ngang', async ({ page }, testInfo) => {
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
    if (testInfo.project.name === 'w375') await page.getByRole('button', { name: '☰' }).click();
    const items = page.locator('.app-shell-menu a');
    await expect(items).toHaveText(MENU);
    await expect(items.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(items.nth(0)).not.toHaveAttribute('aria-current', 'page');
    const viewport = page.viewportSize()!;
    for (const link of await items.all()) {
      const box = (await link.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      if (testInfo.project.name === 'w1280') expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-40') });
    await checkAxe(page, 'SPEC-6-AC-40');
  });

  test('SPEC-6/AC-41 phiên alias mở /admin/hubs bị từ chối: chuyển về /inbox, không có điều hướng quản trị', async ({ page }) => {
    await mockApi(page);
    await page.goto('/admin/hubs');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.locator('nav.admin-nav')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-41'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-41');
  });
});

// PLAN-7/TK-07: trang Hub, form thêm hub (SPEC-6/R-10).
test.describe('trang Hub, thêm hub', () => {
  const RED = 'rgb(185, 28, 28)';
  const initial = () => [hubItem(1), hubItem(2), hubItem(3)];
  // SPEC-6/R-09 (3.x): hub không có trong ô chọn hub (DSN-1/API-39) hiện "Không nhận alias mới"; hub mới thêm còn chỗ nên ô chọn trả mọi hub hiện có.
  const selectableAll = (page: Page, hubs: ReturnType<typeof hubItem>[]) =>
    page.route('**/api/admin/hubs/selectable', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: hubs.map((hub) => ({ id: hub.id, address: hub.address, load: hub.load_google, capacity: hub.capacity })), default_hub_id: 'h1' }),
      }),
    );
  const color = (locator: ReturnType<Page['locator']>, property: 'color' | 'backgroundColor') => locator.evaluate((element, name) => getComputedStyle(element)[name as 'color'], property);

  test('SPEC-6/AC-31 thêm hub6 có dấu cách hai đầu: gửi địa chỉ đã trim, skeleton, rồi 4 hub với hub6 cuối "Đang bật" 0/30 và ô trống; nút Thêm hub #b8380f', async ({ page }) => {
    const hubs = initial();
    const sent: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reloading = false;
    await mockAdmin(page, {
      hubs: async () => {
        if (reloading) await gate;
        return { items: [...hubs] };
      },
      addHub: (address) => {
        sent.push(address);
        hubs.push(hubItem(6, { address: 'hub6@example.test' }));
        reloading = true;
        return { status: 201, body: { hub: hubItem(6, { address: 'hub6@example.test' }) } };
      },
    });
    await selectableAll(page, hubs);
    await page.goto('/admin/hubs');
    await expect(page.locator('tbody tr')).toHaveCount(3);
    const button = page.getByRole('button', { name: 'Thêm hub' });
    await page.getByLabel('Địa chỉ hub').fill(' hub6@example.test ');
    // Nút chính chỉ có màu nền #3f4040 khi bật (khi ô trống nút khóa và dùng màu khóa).
    expect(await color(button, 'backgroundColor')).toBe('rgb(63, 64, 64)');
    expect(await color(button, 'color')).toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-31-filled'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-31-filled');
    await button.click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await expect(page.getByLabel('Địa chỉ hub')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-31-loading'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-31-loading');
    release();
    await expect(page.locator('tbody tr')).toHaveCount(4);
    expect(sent).toEqual(['hub6@example.test']);
    await expect(page.locator('tbody tr').last().locator('td:nth-child(-n+3)')).toHaveText(['hub6@example.test', 'Đang bật', '0/30']);
    await expect(page.getByLabel('Địa chỉ hub')).toHaveValue('');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-31'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-31');
  });

  test('SPEC-6/AC-34 ở 375: mạo danh thất bại hiện nguyên văn lời giải thích dài #b91c1c dưới form, trang không cuộn ngang, danh sách và ô không đổi', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const explanation =
      'Các scope sau chưa được ủy quyền cho delegation: https://www.googleapis.com/auth/gmail.modify,https://www.googleapis.com/auth/gmail.settings.sharing,https://www.googleapis.com/auth/calendar. Hãy ủy quyền rồi chạy lại health check.';
    await mockAdmin(page, { hubs: () => ({ items: initial() }), addHub: () => ({ status: 422, body: { code: 'HUB_IMPERSONATION_FAILED', details: { explanation } } }) });
    await page.goto('/admin/hubs');
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await page.getByLabel('Địa chỉ hub').fill('hub7@example.test');
    await page.getByRole('button', { name: 'Thêm hub' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText(explanation);
    expect(await color(alert, 'color')).toBe(RED);
    await noHorizontalScroll(page);
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByLabel('Địa chỉ hub')).toHaveValue('hub7@example.test');
    const [form, banner] = [(await page.locator('form.hubs-add').boundingBox())!, (await alert.boundingBox())!];
    expect(banner.y).toBeGreaterThanOrEqual(form.y + form.height - 1);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-34'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-34');
  });

  test('SPEC-6/AC-35 và AC-36 từng lỗi một câu: đã là hub, quản trị viên directory, không có licence; 4xx khác "kiểm tra địa chỉ"; 500 và mất kết nối "thử lại"', async ({ page }) => {
    const answers = [
      { status: 409, body: { code: 'HUB_ALREADY_EXISTS' } },
      { status: 409, body: { code: 'HUB_IS_DIRECTORY_ADMIN' } },
      { status: 409, body: { code: 'HUB_NOT_LICENSED_USER' } },
      { status: 422, body: { code: 'HUB_IMPERSONATION_FAILED' } },
      { status: 400, body: { code: 'INVALID_HUB_INPUT' } },
      { status: 500, body: { code: 'INTERNAL' } },
      { abort: true as const },
    ];
    const expected = [
      'Địa chỉ này đã là hub.',
      'Địa chỉ này là quản trị viên directory, không thể làm hub.',
      'Địa chỉ này không phải người dùng Workspace có licence.',
      'Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại.',
      'Không thêm được hub. Hãy kiểm tra địa chỉ rồi thử lại.',
      'Không thêm được hub. Hãy thử lại.',
      'Không thêm được hub. Hãy thử lại.',
    ];
    let call = 0;
    await mockAdmin(page, { hubs: () => ({ items: initial() }), addHub: () => answers[call++]! });
    await page.goto('/admin/hubs');
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await page.getByLabel('Địa chỉ hub').fill('hub-1@example.test');
    let index = 0;
    for (const message of expected) {
      await page.getByRole('button', { name: 'Thêm hub' }).click();
      await expect(page.getByRole('alert')).toHaveText(message);
      await expect(page.locator('tbody tr')).toHaveCount(3);
      // Ảnh theo từng lần lỗi: 1-3 là AC-35 (ba mã riêng), 4-7 là AC-36 (4xx khác, 500, mất kết nối).
      index += 1;
      await page.screenshot({ path: shot(page, index <= 3 ? `SPEC-6-AC-35-${index}` : `SPEC-6-AC-36-${index}`), fullPage: true });
      await checkAxe(page, index <= 3 ? `SPEC-6-AC-35-${index}` : `SPEC-6-AC-36-${index}`);
    }
    await page.getByLabel('Địa chỉ hub').pressSequentially('x');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-37'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-37');
  });

  test('SPEC-6/AC-32 0 hub rồi thêm hub6: skeleton, rồi bảng có đúng hub6 "Đang bật"; câu "Chưa có hub nào." biến mất', async ({ page }) => {
    const hubs: ReturnType<typeof hubItem>[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reloading = false;
    await mockAdmin(page, {
      hubs: async () => {
        if (reloading) await gate;
        return { items: [...hubs] };
      },
      addHub: () => {
        hubs.push(hubItem(6, { address: 'hub6@example.test' }));
        reloading = true;
        return { status: 201, body: {} };
      },
    });
    await selectableAll(page, hubs);
    await page.goto('/admin/hubs');
    await expect(page.getByText('Chưa có hub nào.')).toBeVisible();
    await page.getByLabel('Địa chỉ hub').fill('hub6@example.test');
    await page.getByRole('button', { name: 'Thêm hub' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-32-loading'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-32-loading');
    release();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr td:nth-child(-n+3)')).toHaveText(['hub6@example.test', 'Đang bật', '0/30']);
    await expect(page.getByText('Chưa có hub nào.')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-32'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-32');
  });

  test('SPEC-6/AC-33 danh sách đang lỗi, API hồi phục rồi thêm hub6: skeleton, rồi bảng có hub6; banner "Không tải được danh sách hub." biến mất', async ({ page }) => {
    const hubs: ReturnType<typeof hubItem>[] = [];
    let healthy = false;
    await mockAdmin(page, {
      hubs: () => (healthy ? { items: [...hubs] } : 500),
      addHub: () => {
        healthy = true;
        hubs.push(hubItem(6, { address: 'hub6@example.test' }));
        return { status: 201, body: {} };
      },
    });
    await page.goto('/admin/hubs');
    await expect(page.getByRole('alert')).toContainText('Không tải được danh sách hub.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-33-before'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-33-before');
    await page.getByLabel('Địa chỉ hub').fill('hub6@example.test');
    await page.getByRole('button', { name: 'Thêm hub' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr td').first()).toHaveText('hub6@example.test');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-33'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-33');
  });

  test('SPEC-6/AC-38 ô trống hoặc chỉ có dấu cách: nút Thêm hub khóa, 0 lời gọi thêm hub', async ({ page }) => {
    let calls = 0;
    await mockAdmin(page, { hubs: () => ({ items: initial() }), addHub: () => (calls++, { status: 201, body: {} }) });
    await page.goto('/admin/hubs');
    const button = page.getByRole('button', { name: 'Thêm hub' });
    await expect(button).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-38-empty'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-38-empty');
    await page.getByLabel('Địa chỉ hub').fill('   ');
    await expect(button).toBeDisabled();
    expect(calls).toBe(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-38') });
    await checkAxe(page, 'SPEC-6-AC-38');
  });

  test('SPEC-6/AC-39 API trả lời chậm: nút khóa cho tới khi API trả lời, bấm lần hai không gửi thêm', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, {
      hubs: () => ({ items: initial() }),
      addHub: async () => {
        calls++;
        await gate;
        return { status: 409, body: { code: 'HUB_ALREADY_EXISTS' } };
      },
    });
    await page.goto('/admin/hubs');
    await page.getByLabel('Địa chỉ hub').fill('hub6@example.test');
    const button = page.getByRole('button', { name: 'Thêm hub' });
    await button.click();
    await expect(button).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-39'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-39');
    await button.click({ force: true });
    release();
    await expect(page.getByRole('alert')).toHaveText('Địa chỉ này đã là hub.');
    await expect(button).toBeEnabled();
    expect(calls).toBe(1);
  });
});

// PLAN-7/TK-09: đặt lại mật khẩu dạng popup và địa chỉ là nút (SPEC-6/R-03, R-11, 2.0.0).
test.describe('đặt lại mật khẩu và địa chỉ', () => {
  test('SPEC-6/AC-49 popup đặt lại mật khẩu: giữa màn hình trên lớp phủ, nêu địa chỉ, nút chính #3f4040 khóa khi ô trống; ở 375 với địa chỉ 80 ký tự không vượt khung nhìn', async ({ page }) => {
    const longAddress = `${'d'.repeat(66)}@example.test`;
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: longAddress })], total: 1 }) });
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click();
    const popup = page.getByRole('dialog', { name: 'Đặt lại mật khẩu' });
    await expect(popup).toContainText(longAddress);
    expect(await page.locator('.dialog-overlay').evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const submit = popup.getByRole('button', { name: 'Đặt lại mật khẩu' });
    await expect(submit).toBeDisabled();
    await popup.getByLabel('Mật khẩu tạm').fill('Temp1234!');
    await expect(submit).toBeEnabled();
    expect(await submit.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(63, 64, 64)', 'rgb(255, 255, 255)']);
    const viewport = page.viewportSize()!;
    const box = (await popup.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(await popup.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-49') });
    await checkAxe(page, 'SPEC-6-AC-49');
  });

  test('SPEC-6/AC-54 địa chỉ là nút: bấm chuột, Tab rồi Enter, Tab rồi Space đều mở chi tiết; chữ màu #b8380f', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: 'lan0@example.test' })], total: 1 }) });
    await page.goto('/admin/accounts');
    const address = page.getByRole('button', { name: 'lan0@example.test' });
    expect(await address.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(184, 56, 15)');
    const detail = page.getByRole('dialog', { name: 'Chi tiết tài khoản' });
    await address.click();
    await expect(detail).toContainText('lan0@example.test');
    await detail.getByRole('button', { name: 'Đóng' }).click();
    for (const key of ['Enter', 'Space']) {
      await address.focus();
      await page.keyboard.press(key);
      await expect(detail).toContainText('lan0@example.test');
      await detail.getByRole('button', { name: 'Đóng' }).click();
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-54') });
    await checkAxe(page, 'SPEC-6-AC-54');
  });

  test('SPEC-6/AC-55 phiên alias mở /admin/accounts bị từ chối: chuyển về /inbox, không có nút hay popup đặt lại mật khẩu', async ({ page }) => {
    await mockApi(page);
    await page.goto('/admin/accounts');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole('button', { name: 'Đặt lại mật khẩu' })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Đặt lại mật khẩu' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-55'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-55');
  });
});

// PLAN-6/TK-25, SPEC-5/R-18: quản trị bằng English (SRC-77).
test.describe('quản trị tiếng Anh', () => {
  const prefs = (page: Page, value: { lang: string; theme: string }) =>
    page.addInitScript((saved) => localStorage.setItem('mailalias.prefs', JSON.stringify(saved)), value);

  test('SPEC-5/AC-67 admin đã chọn English và Tối: trang Tài khoản có tiêu đề "Accounts", nút "Create alias", nền #141515', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await prefs(page, { lang: 'en', theme: 'dark' });
    await mockAdmin(page, { accounts: () => ({ items: [account(1)], total: 1 }) });
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create alias' })).toBeVisible();
    // Nền trang: màu nền đầu tiên không trong suốt tính từ vùng nội dung trở ra.
    const pageBg = await page.getByRole('heading', { name: 'Accounts' }).evaluate((el) => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        const color = getComputedStyle(node).backgroundColor;
        if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color;
      }
      return getComputedStyle(document.documentElement).backgroundColor;
    });
    expect(pageBg).toBe('rgb(20, 21, 21)');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-67') });
    await checkAxe(page, 'SPEC-5-AC-67');
  });

  test('SPEC-5/AC-70 admin ở /admin chọn English: menu có "Language" và "Theme"; trang đổi sang English ngay, không tải lại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    // SPEC-6 3.x: /admin chuyển tới /admin/accounts.
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Tài khoản' })).toBeVisible();
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    const menu = page.locator('header.session-bar [data-session-part="menu"]');
    await menu.click();
    await page.getByRole('group', { name: 'Ngôn ngữ' }).getByRole('menuitemradio', { name: /English/ }).click();
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
    await expect(page.locator('.app-shell-menu a')).toHaveText(['Accounts', 'Hubs', 'Alias upgrades', 'Employee to alias', 'Announcements', 'Reconciliation', 'Audit log']);
    await menu.click();
    await expect(page.getByRole('group', { name: 'Language' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await page.keyboard.press('Escape');
    await page.screenshot({ path: shot(page, 'SPEC-5-R-18-en-admin') });
    await checkAxe(page, 'SPEC-5-R-18-en-admin');
  });
});
