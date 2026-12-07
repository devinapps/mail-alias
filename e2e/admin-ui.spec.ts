import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, ANNOUNCEMENT_ID, auditEntry, hubItem, mockAdmin, type AdminMockOptions } from './support/admin-mock';
import { mockApi } from './support/mock-api';

// PLAN-7: giao diện quản trị theo hai bề rộng (SPEC-6). Ảnh chụp đặt tên theo AC và bề rộng cho ui-review.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

// SPEC-6/AC-47, AC-160: lớp phủ kín khung nhìn, phủ cả thanh trên, sidebar (từ 768px) và thanh dưới (dưới 768px): phép thử hit-test trúng lớp phủ hay hộp thoại.
const expectOverlayCoversBars = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  const points = width >= 768 ? [[width / 2, 26], [100, 300], [width - 4, height - 4]] : [[width / 2, 26], [width / 2, height - 28], [4, height - 4]];
  for (const [x, y] of points) {
    const inOverlay = await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px!, py!)?.closest('.dialog-overlay, .hub-dialog-overlay')), [x, y]);
    expect(inOverlay, `điểm ${x},${y} nằm ngoài lớp phủ`).toBe(true);
  }
  const overlay = (await page.locator('.dialog-overlay, .hub-dialog-overlay').first().boundingBox())!;
  expect([overlay.x, overlay.y, overlay.width, overlay.height]).toEqual([0, 0, width, height]);
};

// PLAN-7/TK-01: khung quản trị và điều hướng (SPEC-6/R-01).
test.describe('khung quản trị', () => {
  // SPEC-6/AC-03 (4.0.0): ở 1280 mục là liên kết trong sidebar, ở 375 là liên kết trong hàng chọn view; AC-01, AC-02 và AC-40 của khung 4.0.0 nằm ở e2e/admin-shell.spec.ts.
  test('SPEC-6/AC-03 ở /admin/accounts mục "Tài khoản" là trang hiện tại (nền accent-soft, chữ accent-soft-text), sáu mục còn lại không; tiêu đề "Tài khoản"', async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Tài khoản', level: 1 })).toBeVisible();
    const items = page.locator(testInfo.project.name === 'w375' ? '.view-row a' : '.app-shell-menu a');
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

  test('SPEC-6/AC-08 ở 1280: "Đang bật" trung tính nền #f0f0f0 chữ #5c5d5d chấm 6px, không #b8380f; "Đang chờ dọn" nền #fef2f2 chữ #991b1b; "Thiết lập chưa xong" khác nhãn "Đã tắt"; hover dòng "Đang bật" thì huy hiệu viền 1px #e5e5e5', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' }), account(4, { state: 'setup_incomplete' })], total: 4 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('thead th')).toHaveText(['Địa chỉ', 'Tên hiển thị', 'Hub', 'Vai trò', 'Trạng thái', 'Thao tác']);
    const look = () =>
      page.locator('.account-state').evaluateAll((badges) =>
        badges.map((badge) => {
          const style = getComputedStyle(badge);
          const dot = getComputedStyle(badge, '::before');
          return [badge.textContent, style.color, style.backgroundColor, style.borderRadius, dot.content, dot.width, dot.height, dot.backgroundColor];
        }),
      );
    expect(await look()).toEqual([
      ['Đang bật', 'rgb(92, 93, 93)', 'rgb(240, 240, 240)', '999px', '""', '6px', '6px', 'rgb(92, 93, 93)'],
      ['Đang chờ dọn', 'rgb(153, 27, 27)', 'rgb(254, 242, 242)', '999px', '""', '6px', '6px', 'rgb(153, 27, 27)'],
      ['Đã tắt', 'rgb(92, 93, 93)', 'rgb(240, 240, 240)', '999px', '""', '6px', '6px', 'rgb(92, 93, 93)'],
      ['Thiết lập chưa xong', 'rgb(92, 93, 93)', 'rgb(240, 240, 240)', '999px', '""', '6px', '6px', 'rgb(92, 93, 93)'],
    ]);
    const enabledRow = page.locator('tbody tr').nth(0);
    const enabledBadge = enabledRow.locator('.account-state');
    await enabledRow.hover();
    await expect(enabledRow).toHaveCSS('background-color', 'rgb(240, 240, 240)');
    await expect(enabledBadge).toHaveCSS('border-top-width', '1px');
    await expect(enabledBadge).toHaveCSS('border-top-color', 'rgb(229, 229, 229)');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-08') });
    await checkAxe(page, 'SPEC-6-AC-08');
  });

  test('SPEC-6/AC-09 ở 375: mỗi tài khoản là một thẻ, địa chỉ 80 ký tự không làm trang cuộn ngang, địa chỉ và ba nút trong khung nhìn, không có nút Chi tiết', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const longAddress = `${'d'.repeat(67)}@example.test`;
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
    // Nút bị khóa tới khi danh sách hub tải xong; khi bật, nền đổi trong 150ms (SPEC-6/AC-157) nên chờ màu về #3f4040.
    await expect(submit).toBeEnabled();
    await expect(submit).toHaveCSS('background-color', 'rgb(63, 64, 64)');
    await expect(submit).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(form.getByRole('button', { name: 'Hủy' })).toBeVisible();
    // SPEC-6 1.1.0: form nằm trong popup giữa màn hình trên lớp phủ.
    const popup = page.getByRole('dialog', { name: 'Tạo alias' });
    expect(await page.locator('.dialog-overlay').evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const box = (await popup.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2)).toBeLessThanOrEqual(2);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-12') });
    await checkAxe(page, 'SPEC-6-AC-12');
  });

  test('SPEC-6/AC-47 popup tạo alias ở 375x640 rồi 375x320 với ba dòng lỗi: cao tối đa 608px rồi 288px, lớp phủ phủ cả hai thanh, thân cuộn trong popup, hàng nút dính đáy thấy và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 640 });
    await mockAdmin(page, { accounts: () => ({ items: accounts(2), total: 2 }) });
    await page.route('**/api/admin/aliases', (route) =>
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'INVALID_ACCOUNT_INPUT', details: { errors: { password: ['too_short', 'no_digit', 'no_symbol'] } } }) }),
    );
    await page.goto('/admin/accounts');
    await page.getByRole('button', { name: 'Tạo alias' }).click();
    const popup = page.getByRole('dialog', { name: 'Tạo alias' });
    await expect(popup.getByRole('button', { name: 'Tạo alias' })).toBeEnabled();
    // Khung cao 640: popup không vượt khung nhìn, cao tối đa 608px (640 trừ 16px mỗi phía), lớp phủ phủ cả thanh trên và thanh dưới.
    const box = (await popup.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.height).toBeLessThanOrEqual(608);
    await expectOverlayCoversBars(page);
    await noHorizontalScroll(page);
    for (const name of ['Tạo alias', 'Hủy']) {
      const button = popup.getByRole('button', { name });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport();
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-47') });
    await checkAxe(page, 'SPEC-6-AC-47');
    // Bàn phím ảo mở: khung cao 320, form bị từ chối vì mật khẩu vi phạm ba luật nên có ba dòng lỗi.
    await popup.getByLabel('Địa chỉ alias').fill('trung@example.test');
    await popup.getByLabel('Mật khẩu').fill('a');
    await popup.getByRole('button', { name: 'Tạo alias' }).click();
    await expect(popup.getByRole('alert')).toHaveCount(3);
    await page.setViewportSize({ width: 375, height: 320 });
    const small = (await popup.boundingBox())!;
    expect(small.y).toBeGreaterThanOrEqual(0);
    expect(small.y + small.height).toBeLessThanOrEqual(320);
    expect(small.height).toBeLessThanOrEqual(288);
    await expectOverlayCoversBars(page);
    await noHorizontalScroll(page);
    // Thân cuộn được bên trong popup; hàng nút dính ở đáy popup, thấy và bấm được mà không cuộn thân popup.
    expect(await popup.evaluate((element) => [element.scrollHeight > element.clientHeight, element.scrollTop])).toEqual([true, 0]);
    for (const name of ['Tạo alias', 'Hủy']) {
      const button = popup.getByRole('button', { name });
      await expect(button).toBeInViewport({ ratio: 1 });
      const rect = (await button.boundingBox())!;
      expect(rect.y + rect.height).toBeLessThanOrEqual(small.y + small.height);
      // Hàng nút chạm đáy popup (còn padding của hàng, không còn thân form lọt xuống dưới nút).
      expect(small.y + small.height - (rect.y + rect.height)).toBeLessThanOrEqual(16);
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-47-short') });
    await checkAxe(page, 'SPEC-6-AC-47-short');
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
    await mockAdmin(page, { accounts: () => ({ items: [account(1, { address: `${'d'.repeat(67)}@example.test` })], total: 1 }) });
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

  test('SPEC-6/AC-29 ở 1280: bảng bốn cột; hub-1 "Đang bật" trung tính 10/30 có "Tắt hub", "Sửa sức chứa"; hub-2 "Đã tắt" #5c5d5d 0/30 có "Bật hub"; hub-3 30/30 "Không nhận alias mới"; nút "Kiểm delegation"', async ({ page }, testInfo) => {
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
    expect(await color(rows.nth(0).locator('.hub-badge'))).toBe(GRAY);
    expect(await color(rows.nth(1).locator('.hub-badge'))).toBe(GRAY);
    // SPEC-6/R-09: "Đang bật" là huy hiệu trung tính (nền surface-muted), không dùng #b8380f.
    await expect(rows.nth(0).locator('.hub-badge')).toHaveCSS('background-color', 'rgb(240, 240, 240)');
    await expect(rows.nth(1).locator('.hub-badge')).toHaveCSS('background-color', 'rgb(240, 240, 240)');
    // Chấm 6px trước chữ phải được vẽ: `content` khác none (getComputedStyle vẫn trả width/height đã khai khi content: none).
    const dot = (locator: ReturnType<Page['locator']>) =>
      locator.evaluate((element) => { const css = getComputedStyle(element, '::before'); return [css.content, css.width, css.height, css.backgroundColor]; });
    expect(await dot(rows.nth(0).locator('.hub-badge'))).toEqual(['""', '6px', '6px', GRAY]);
    expect(await dot(rows.nth(1).locator('.hub-badge'))).toEqual(['""', '6px', '6px', GRAY]);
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
    // Nút chính chỉ có màu nền #3f4040 khi bật (khi ô trống nút khóa và dùng màu khóa); nền đổi trong 150ms (SPEC-6/AC-157) nên chờ màu về #3f4040.
    await expect(button).toHaveCSS('background-color', 'rgb(63, 64, 64)');
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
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
    const longAddress = `${'d'.repeat(67)}@example.test`;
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
    // Nền đổi trong 150ms (SPEC-6/AC-157) nên chờ màu về #3f4040.
    await expect(submit).toHaveCSS('background-color', 'rgb(63, 64, 64)');
    await expect(submit).toHaveCSS('color', 'rgb(255, 255, 255)');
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

// PLAN-7/TK-37: bán kính, bóng, nút ghost, tiêu đề cột, hàng bảng 44px, thanh trên và popup của bảy trang quản trị (SPEC-6/R-03, R-28, 4.0.0; SRC-149#L53..L60). Mỗi test chạy ở w1280 và w375.
const narrow = (page: Page) => page.viewportSize()!.width < 768;
const prefs = (page: Page, value: { theme: 'light' | 'dark' }) => page.addInitScript((saved) => localStorage.setItem('mailalias.prefs', JSON.stringify(saved)), value);
const upgradesBox = (page: Page) => page.getByRole('textbox', { name: 'Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ)' });
const reconciliationReport = {
  run_id: 'r1',
  started_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  trigger: 'daily',
  hubs: [{ hub_id: 'h1', address: 'hub-1@example.test', items: [{ id: 'i1', kind: 'google_only', address: 'x1@example.test', app_value: null, google_value: 'hub-1@example.test', acknowledged_at: null }] }],
};
const announcementStatus = { recipient_count: 12, sent_count: 11, failures: [{ account_id: 'f0', address: 'lan3@example.test', error_text: 'mailbox full' }] };
const delegationResults = [
  { subject: 'admin@example.test', scope: 'directory', ok: true, explanation: null },
  { subject: 'hub-1@example.test', scope: 'calendar', ok: false, explanation: 'Thiếu scope calendar.' },
];
const hubsData = [hubItem(1), hubItem(2, { state: 'disabled' })];
const LONG_ADDRESS = `${'d'.repeat(67)}@example.test`;

// Bảy trang quản trị, mỗi trang có dữ liệu để thấy bảng hay thẻ (kể cả bảng xem trước nâng cấp, kiểm delegation và đối soát).
const adminPages: Record<string, { path: string; options: AdminMockOptions; show: (page: Page) => Promise<void> }> = {
  accounts: {
    path: '/admin/accounts',
    options: { accounts: () => ({ items: [account(1, { address: LONG_ADDRESS }), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }) },
    show: async (page) => void (await expect(page.locator('.accounts-table tbody tr')).toHaveCount(3)),
  },
  hubs: {
    path: '/admin/hubs',
    options: { hubs: () => ({ items: hubsData }), v3: { delegation: () => ({ status: 200, body: { results: delegationResults } }) } },
    show: async (page) => {
      await expect(page.locator('.hubs-table tbody tr')).toHaveCount(2);
      await page.getByRole('button', { name: 'Kiểm delegation' }).click();
      await expect(page.getByRole('region', { name: 'Kiểm delegation' }).locator('tbody tr')).toHaveCount(2);
    },
  },
  upgrades: {
    path: '/admin/upgrades',
    options: { v3: { upgradePreview: () => ({ status: 200, body: { items: [{ address: 'a1@example.test', action: 'upgrade' }, { address: 'b1@example.test', action: 'already_group' }] } }) } },
    show: async (page) => {
      await upgradesBox(page).fill('a1@example.test\nb1@example.test');
      await page.getByRole('button', { name: 'Xem trước' }).click();
      await expect(page.locator('main table tbody tr')).toHaveCount(2);
    },
  },
  conversions: {
    path: '/admin/conversions',
    options: {},
    show: async (page) => void (await expect(page.getByRole('heading', { name: 'Chuyển nhân viên thành alias', level: 1 })).toBeVisible()),
  },
  announcements: {
    path: `/admin/announcements?announcement=${ANNOUNCEMENT_ID}`,
    options: { v3: { announcement: () => ({ status: 200, body: announcementStatus }) } },
    show: async (page) => void (await expect(page.locator('main table tbody tr')).toHaveCount(1)),
  },
  reconciliation: {
    path: '/admin/reconciliation',
    options: { v3: { reconciliation: () => ({ status: 200, body: reconciliationReport }) } },
    show: async (page) => void (await expect(page.locator('main table tbody tr')).toHaveCount(1)),
  },
  audit: {
    path: '/admin/audit',
    options: { audit: () => [auditEntry(1), auditEntry(2)] },
    show: async (page) => void (await expect(page.locator('.audit-table tbody tr')).toHaveCount(2)),
  },
};
async function openPage(page: Page, name: keyof typeof adminPages) {
  const target = adminPages[name]!;
  await mockAdmin(page, target.options);
  await page.goto(target.path);
  await target.show(page);
}

// Popup của mỗi trang có popup: tạo alias, tạo admin, đặt lại mật khẩu, xóa, sức chứa, hộp thoại xác nhận (tắt hub, gửi thông báo, hoàn tác nâng cấp).
const popups: Record<string, { page: keyof typeof adminPages; open: (page: Page) => Promise<void> }> = {
  'tạo alias': { page: 'accounts', open: (page) => page.getByRole('button', { name: 'Tạo alias' }).click() },
  'tạo admin': { page: 'accounts', open: (page) => page.getByRole('button', { name: 'Tạo admin', exact: true }).click() },
  'đặt lại mật khẩu': { page: 'accounts', open: (page) => page.getByRole('button', { name: 'Đặt lại mật khẩu' }).first().click() },
  xóa: { page: 'accounts', open: (page) => page.getByRole('button', { name: 'Xóa' }).first().click() },
  'sức chứa': { page: 'hubs', open: (page) => page.getByRole('button', { name: 'Sửa sức chứa' }).first().click() },
  'xác nhận tắt hub': { page: 'hubs', open: (page) => page.getByRole('button', { name: 'Tắt hub' }).first().click() },
  'xác nhận gửi thông báo': {
    page: 'announcements',
    open: async (page) => {
      await page.getByRole('button', { name: 'Soạn thông báo mới' }).click();
      await page.getByRole('textbox', { name: 'Tiêu đề' }).fill('Nghỉ lễ');
      await page.getByRole('textbox', { name: 'Nội dung' }).fill('Văn phòng nghỉ ngày 2/9.');
      await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    },
  },
  'xác nhận hoàn tác nâng cấp': {
    page: 'upgrades',
    open: (page) => page.getByRole('button', { name: 'Hoàn tác' }).first().click(),
  },
};
async function openPopup(page: Page, name: keyof typeof popups) {
  await openPage(page, popups[name]!.page);
  await popups[name]!.open(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

const CONTROLS = 'button:not(.account-address-link), input:not([type="checkbox"]):not([type="radio"]), select, textarea';
// Bán kính bốn góc của mọi phần tử khớp (thứ tự: trên trái, trên phải, dưới phải, dưới trái).
const radii = (scope: Locator | Page, selector: string) =>
  scope.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);
      return { text: (element.textContent ?? element.getAttribute('name') ?? '').trim().slice(0, 30) || element.tagName, radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius] };
    }),
  );
const expectRadius = (found: { text: string; radius: string[] }[], expected: string, what: string) => {
  expect(found.length, `không thấy ${what}`).toBeGreaterThan(0);
  for (const item of found) expect(item.radius, `${what} "${item.text}"`).toEqual([expected, expected, expected, expected]);
  return found.length;
};
// Thẻ surface: mọi khung nền surface của trang (thẻ chung, nhóm hub của đối soát, thẻ bảng kiểm delegation là `.admin-card` từ PLAN-7/TK-39); dưới 768px thêm thẻ mỗi bản ghi của bảng.
const CARDS = '.admin-card, .reconciliation-hub, .hubs-delegation .ui-empty';
const BADGES = '.account-state, .hub-badge';

test.describe('giao diện quản trị 4.0.0', () => {
  test('SPEC-6/AC-135 mỗi trang trong bảy trang và mỗi popup: nút và ô nhập bo 6px, thẻ surface bo 8px, huy hiệu bo 999px', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    let checked = 0;
    for (const name of Object.keys(adminPages)) {
      await openPage(page, name);
      const content = page.locator('.admin-shell');
      checked += expectRadius(await radii(content, CONTROLS), '6px', `nút hay ô nhập ở ${name}`);
      checked += expectRadius(await radii(content, CARDS), '8px', `thẻ ở ${name}`);
      if (narrow(page) && ['accounts', 'hubs', 'audit'].includes(name)) checked += expectRadius(await radii(content, 'tbody tr'), '8px', `thẻ bản ghi ở ${name}`);
      if (name === 'accounts' || name === 'hubs') checked += expectRadius(await radii(content, BADGES), '999px', `huy hiệu ở ${name}`);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-135-${name}`), fullPage: true });
    }
    for (const name of Object.keys(popups)) {
      const dialog = await openPopup(page, name);
      checked += expectRadius(await radii(dialog, CONTROLS), '6px', `nút hay ô nhập trong popup ${name}`);
      checked += expectRadius(await radii(page, '[role="dialog"]'), '8px', `popup ${name}`);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-135-popup-${name.replaceAll(' ', '-')}`) });
    }
    expect(checked).toBeGreaterThan(50);
    await checkAxe(page, 'SPEC-6-AC-135');
  });

  // 'system' = Theo hệ thống trên máy tối: emulateMedia dark và KHÔNG đặt lựa chọn giao diện đã lưu (SPEC-5/R-04, R-18): vẫn là chế độ Tối nên nút chính không bóng.
  for (const mode of ['light', 'dark', 'system'] as const) {
    test(`SPEC-6/AC-157 chế độ ${{ light: 'sáng', dark: 'tối', system: 'Theo hệ thống, máy tối' }[mode]}: bóng thẻ, popup và nút chính của bảy trang và mỗi popup`, async ({ page }) => {
      const shadows = {
        system: { card: 'rgba(0, 0, 0, 0.4) 0px 1px 2px 0px', popup: 'rgba(0, 0, 0, 0.5) 0px 10px 30px 0px', primary: 'none' },
        light: { card: 'rgba(15, 23, 42, 0.06) 0px 1px 2px 0px', popup: 'rgba(15, 23, 42, 0.15) 0px 10px 30px 0px', primary: 'rgba(15, 23, 42, 0.2) 0px 1px 2px 0px' },
        dark: { card: 'rgba(0, 0, 0, 0.4) 0px 1px 2px 0px', popup: 'rgba(0, 0, 0, 0.5) 0px 10px 30px 0px', primary: 'none' },
      }[mode];
      const shadowsOf = (scope: Locator | Page, selector: string) =>
        scope.locator(selector).evaluateAll((elements) => elements.map((element) => [element.textContent?.trim().slice(0, 30) || element.tagName, getComputedStyle(element).boxShadow]));
      await page.emulateMedia({ colorScheme: mode === 'light' ? 'light' : 'dark' });
      if (mode !== 'system') await prefs(page, { theme: mode });
      for (const name of Object.keys(adminPages)) {
        await openPage(page, name);
        const cards = await shadowsOf(page.locator('.admin-shell'), CARDS);
        expect(cards.length, `không thấy thẻ ở ${name}`).toBeGreaterThan(0);
        for (const [text, shadow] of cards) expect(shadow, `thẻ "${text}" ở ${name}`).toBe(shadows.card);
      }
      await openPage(page, 'accounts');
      const primary = await shadowsOf(page.locator('.admin-shell'), '.ui-button[data-variant="primary"]:enabled');
      expect(primary.length).toBeGreaterThan(0);
      for (const [text, shadow] of primary) expect(shadow, `nút chính "${text}"`).toBe(shadows.primary);
      let checkedPrimary = 0;
      for (const name of Object.keys(popups)) {
        const dialog = await openPopup(page, name);
        for (const [text, shadow] of await shadowsOf(page, '[role="dialog"]')) expect(shadow, `popup ${name} "${text}"`).toBe(shadows.popup);
        for (const [text, shadow] of await shadowsOf(dialog, '.ui-button[data-variant="primary"]:enabled')) expect(shadow, `nút chính "${text}" trong popup ${name}`).toBe(shadows.primary);
        // Một số popup khóa nút chính theo thiết kế (vd đặt lại mật khẩu chờ nhập): chỉ yêu cầu tổng số nút đã kiểm > 0 để vòng lặp không rỗng mà vẫn xanh.
        checkedPrimary += await dialog.locator('.ui-button[data-variant="primary"]:enabled').count();
      }
      expect(checkedPrimary, 'không kiểm được nút chính nào trong các popup').toBeGreaterThan(0);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-157-${mode}`) });
    });
  }

  test('SPEC-6/AC-157 transition 150ms ở nút, ô nhập, dòng bảng và mục điều hướng; bật giảm chuyển động thì tắt', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
    await mockAdmin(page, adminPages.accounts!.options);
    await page.goto('/admin/accounts');
    await adminPages.accounts!.show(page);
    const targets = [
      ['nút', page.locator('.admin-shell .ui-button').first()],
      ['ô nhập', page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị')],
      ['dòng bảng', page.locator('.accounts-table tbody tr').first()],
      ...(narrow(page)
        ? [['mục hàng chọn view', page.locator('.view-row a').first()] as const, ['mục thanh dưới', page.locator('.app-bottom-nav .app-nav-item').first()] as const]
        : [['mục điều hướng', page.locator('.app-shell-menu a').first()] as const]),
    ] as const;
    const transitions = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return { property: style.transitionProperty.split(', '), duration: style.transitionDuration.split(', ') };
      });
    for (const [label, locator] of targets) {
      const { property, duration } = await transitions(locator);
      expect(property.includes('all') || (property.includes('background-color') && property.includes('box-shadow')), `${label}: transition nền và bóng`).toBe(true);
      expect(duration.every((value) => value === '0.15s'), `${label}: ${duration.join(' ')}`).toBe(true);
    }
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    for (const [label, locator] of targets) {
      const { duration } = await transitions(locator);
      expect(duration.every((value) => value === '0s'), `${label} khi giảm chuyển động: ${duration.join(' ')}`).toBe(true);
    }
  });

  test('SPEC-6/AC-158 mỗi trang trong bảy trang: thanh trên cao 52px và dải brand-gradient #f39748 tới #ec503e cao 2px bên dưới; ở 375 thanh trên một hàng', async ({ page }) => {
    for (const name of Object.keys(adminPages)) {
      await openPage(page, name);
      const bar = page.locator('header.session-bar');
      expect((await bar.boundingBox())!.height, name).toBe(52);
      const strip = await bar.evaluate((element) => {
        const style = getComputedStyle(element, '::after');
        const rect = element.getBoundingClientRect();
        return { height: style.height, image: style.backgroundImage, top: rect.bottom };
      });
      expect(strip.height).toBe('2px');
      expect(strip.image).toBe('linear-gradient(90deg, rgb(243, 151, 72), rgb(236, 80, 62))');
      if (narrow(page)) {
        const tops = await bar.locator('> *').evaluateAll((elements) => elements.map((element) => Math.round(element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2)));
        expect(Math.max(...tops) - Math.min(...tops), `thanh trên ở ${name} một hàng`).toBeLessThanOrEqual(26);
      }
      await page.screenshot({ path: shot(page, `SPEC-6-AC-158-${name}`) });
    }
  });

  test('SPEC-6/AC-159 mỗi trang có bảng: nút phụ ghost, tiêu đề cột nền surface-muted chữ 12 in hoa; ở 1280 hàng bảng tối thiểu 44px, địa chỉ 80 ký tự xuống dòng không bị cắt, sidebar 208px không cột icon 72px; ở 375 mỗi bản ghi là một thẻ', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    for (const name of ['accounts', 'hubs', 'upgrades', 'reconciliation', 'audit', 'announcements']) {
      await openPage(page, name);
      // Tiêu đề cột: nền surface-muted (#f0f0f0), chữ 12px in hoa.
      const headers = await page.locator('.admin-shell th').evaluateAll((elements) => elements.map((element) => { const style = getComputedStyle(element); return [style.backgroundColor, style.fontSize, style.textTransform]; }));
      expect(headers.length, `không thấy tiêu đề cột ở ${name}`).toBeGreaterThan(0);
      for (const header of headers) expect(header, `tiêu đề cột ở ${name}`).toEqual(['rgb(240, 240, 240)', '12px', 'uppercase']);
      // Nút phụ ghost: nền trong (bỏ nút chính, nút nguy hiểm và nút khóa).
      // Bỏ con trỏ khỏi nút vừa bấm (hover đổi nền trong 150ms) rồi chờ nền về trong.
      await page.mouse.move(1, 1);
      await expect
        .poll(
          () =>
            page
              .locator('.admin-shell .ui-button[data-variant="secondary"]:enabled:not(.dialog-confirm):not(.hub-dialog-confirm):not(.conversions-delete-old)')
              .evaluateAll((elements) => elements.map((element) => [element.textContent?.trim(), getComputedStyle(element).backgroundColor]).filter(([, background]) => background !== 'rgba(0, 0, 0, 0)')),
          { message: `nút phụ không ghost ở ${name}` },
        )
        .toEqual([]);
      if (!narrow(page)) {
        const rows = await page.locator('.admin-shell tbody tr').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
        for (const height of rows) expect(height, `hàng bảng ở ${name}`).toBeGreaterThanOrEqual(44);
      }
    }
    await openPage(page, 'accounts');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-159-accounts'), fullPage: true });
    if (!narrow(page)) {
      const long = page.locator('.accounts-table tbody tr', { hasText: LONG_ADDRESS });
      const cell = long.locator('td').first();
      const metrics = await cell.evaluate((element) => ({ rowHeight: element.parentElement!.getBoundingClientRect().height, clipped: element.scrollWidth > element.clientWidth, overflowY: element.scrollHeight > element.clientHeight }));
      expect(metrics.rowHeight).toBeGreaterThan(44);
      expect(metrics.clipped).toBe(false);
      expect(metrics.overflowY).toBe(false);
      await expect(page.locator('.app-shell-rail')).toHaveCount(0);
      expect((await page.locator('.app-shell-menu').boundingBox())!.width).toBe(208);
      expect(await page.locator('.app-shell').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ')[0])).toBe('208px');
      for (const element of await page.locator('.app-shell > *').all()) expect([72, 256]).not.toContain(Math.round((await element.boundingBox())?.width ?? 0));
    } else {
      // Ở 375 không sidebar, ngăn kéo, ☰, nút tròn nổi hay nút menu trang; mỗi tài khoản là một thẻ.
      await expect(page.locator('.app-shell-menu')).toBeHidden();
      await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('.floating-action')).toHaveCount(0);
      const cards = await page.locator('.accounts-table tbody tr').evaluateAll((elements) => elements.map((element) => [getComputedStyle(element).display, getComputedStyle(element).borderTopWidth]));
      expect(cards).toEqual([['block', '1px'], ['block', '1px'], ['block', '1px']]);
    }
    await checkAxe(page, 'SPEC-6-AC-159');
  });

  test('SPEC-6/AC-160 mỗi popup: giữa màn hình trên lớp phủ, nền surface (sáng #fff, tối #1f2020), bo 8px; nút và ô bo 6px; lớp phủ kín khung nhìn (1280 phủ thanh trên và sidebar, 375 phủ thanh trên và thanh dưới); không vượt khung nhìn', async ({ page }) => {
    const { width, height } = page.viewportSize()!;
    // SPEC-6/R-04, ASM-34: nền popup là giá trị của token --surface theo chế độ (SPEC-5/AC-69); #2a2b2b của SPEC-8/R-28 chỉ áp cho hộp thoại Lịch.
    for (const [mode, background] of [['dark', 'rgb(31, 32, 32)'], ['light', 'rgb(255, 255, 255)']] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await prefs(page, { theme: mode });
      for (const name of Object.keys(popups)) {
        const dialog = await openPopup(page, name);
        const style = await dialog.evaluate((element) => { const css = getComputedStyle(element); return [css.backgroundColor, css.borderTopLeftRadius]; });
        expect.soft(style, `popup ${name} chế độ ${mode}`).toEqual([background, '8px']);
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await prefs(page, { theme: 'light' });
    for (const name of Object.keys(popups)) {
      const dialog = await openPopup(page, name);
      expectRadius(await radii(dialog, CONTROLS), '6px', `nút hay ô nhập trong popup ${name}`);
      const box = (await dialog.boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - width / 2), `popup ${name} giữa theo chiều ngang`).toBeLessThanOrEqual(2);
      expect(Math.abs(box.y + box.height / 2 - height / 2), `popup ${name} giữa theo chiều dọc`).toBeLessThanOrEqual(2);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await expectOverlayCoversBars(page);
      await noHorizontalScroll(page);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-160-${name.replaceAll(' ', '-')}`) });
    }
    await checkAxe(page, 'SPEC-6-AC-160');
  });

  // Luật lớp phủ của trang quản trị (hàng nút dính, nền surface) gắn với .admin-shell nên không đổi hộp thoại Lịch dùng chung .dialog-box (SPEC-8/R-28).
  test('SPEC-6/AC-160 hộp thoại Lịch dùng chung .dialog-box không nhận hàng nút dính và nền surface của trang quản trị', async ({ page }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'chỉ ở 1280');
    const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as { body: { title: string } };
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.clock.setFixedTime(new Date('2026-11-12T09:30:00+07:00'));
    await mockApi(page);
    await page.route(/\/api\/calendar\//, (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/api\/calendar/, '');
      const body = path === '/events' ? fixture('calendar-events.response').body : fixture('calendar-event-detail.response').body;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('/calendar?view=week&date=2026-11-12');
    const title = fixture('calendar-event-detail.response').body.title;
    await page.locator('.fc-event', { hasText: title }).first().click();
    await page.getByRole('complementary', { name: title }).getByRole('button', { name: 'Hủy sự kiện' }).click();
    const dialog = page.getByRole('dialog', { name: 'Hủy sự kiện?' });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => getComputedStyle(element).backgroundColor), 'nền hộp thoại Lịch vẫn là surface-raised').toBe('rgb(42, 43, 43)');
    const actions = dialog.locator('.admin-form-actions');
    expect(await actions.count(), 'hộp thoại hủy sự kiện có hàng nút').toBeGreaterThan(0);
    const style = await actions.first().evaluate((element) => { const css = getComputedStyle(element); return [css.position, css.paddingTop, css.paddingBottom, css.backgroundColor]; });
    expect(style).toEqual(['static', '0px', '0px', 'rgba(0, 0, 0, 0)']);
  });
});

// PLAN-7/TK-38: huy hiệu trạng thái trung tính ở chế độ Tối (SPEC-6/R-03, R-09, 4.0.0; SRC-149 chế độ tối).
test.describe('huy hiệu chế độ tối', () => {
  test('SPEC-6/AC-124 chế độ tối: "Đang bật" nền #2a2b2b chữ #a6a8a8 không #cf4416; "Đang chờ dọn" nền #3b1515 chữ #fca5a5; "Đã tắt" #a6a8a8; hub "Đang bật" trung tính; nút chính #cf4416 chữ #ffffff', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await prefs(page, { theme: 'dark' });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
      hubs: () => ({ items: [hubItem(1)] }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('.account-state')).toHaveCount(3);
    const look = (selector: string) =>
      page.locator(selector).evaluateAll((badges) =>
        badges.map((badge) => [badge.textContent, getComputedStyle(badge).color, getComputedStyle(badge).backgroundColor, getComputedStyle(badge, '::before').content, getComputedStyle(badge, '::before').backgroundColor]),
      );
    expect(await look('.account-state')).toEqual([
      ['Đang bật', 'rgb(166, 168, 168)', 'rgb(42, 43, 43)', '""', 'rgb(166, 168, 168)'],
      ['Đang chờ dọn', 'rgb(252, 165, 165)', 'rgb(59, 21, 21)', '""', 'rgb(252, 165, 165)'],
      ['Đã tắt', 'rgb(166, 168, 168)', 'rgb(42, 43, 43)', '""', 'rgb(166, 168, 168)'],
    ]);
    const primary = page.getByRole('button', { name: 'Tạo alias' });
    await expect(primary).toHaveCSS('background-color', 'rgb(207, 68, 22)');
    await expect(primary).toHaveCSS('color', 'rgb(255, 255, 255)');
    await page.goto('/admin/hubs');
    await expect(page.locator('.hub-badge')).toHaveText('Đang bật');
    expect(await look('.hub-badge')).toEqual([['Đang bật', 'rgb(166, 168, 168)', 'rgb(42, 43, 43)', '""', 'rgb(166, 168, 168)']]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-124-badges') });
  });
});
