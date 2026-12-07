import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, hubItem, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-30: kiểm chung xuyên các màn hình quản trị 3.x (SPEC-6/R-06, R-07, R-16, R-18, R-19, R-23, R-24, R-25, N-02). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const prefs = (page: Page, value: { lang?: string; theme?: string }) =>
  page.addInitScript((saved) => localStorage.setItem('mailalias.prefs', JSON.stringify(saved)), value);
// Phần tử nằm trọn trong khung nhìn theo chiều ngang (chữ dài đã xuống dòng thay vì tràn).
const insideViewport = async (page: Page, locator: Locator) => {
  const box = (await locator.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
};
// Ở 375 mỗi dòng là thẻ xếp dọc: các ô của một dòng nằm chồng lên nhau theo chiều dọc.
const stackedCells = async (row: Locator) => {
  // Ô ẩn (không có hộp) hay rỗng (cao 0) không tính.
  const boxes = (await Promise.all((await row.locator('td').all()).map((cell) => cell.boundingBox()))).filter((box) => box !== null && box.height > 0);
  expect(boxes.length).toBeGreaterThan(1);
  for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.y).toBeGreaterThanOrEqual(boxes[index - 1]!.y + boxes[index - 1]!.height - 1);
};

test.describe('kiểm chung xuyên màn hình', () => {
  test('SPEC-6/AC-105 tiếng Anh ở 1280: sidebar bảy mục English, mục "Admin" của bộ chuyển ứng dụng, nút "Create admin"', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await prefs(page, { lang: 'en' });
    await mockAdmin(page, { accounts: () => ({ items: [account(1)], total: 1 }) });
    await page.goto('/admin/accounts');
    // SPEC-6/R-24
    await expect(page.locator('.app-shell-menu a')).toHaveText(['Accounts', 'Hubs', 'Alias upgrades', 'Employee to alias', 'Announcements', 'Reconciliation', 'Audit log']);
    await expect(page.locator('.app-shell-switcher').getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create admin' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-105') });
    await checkAxe(page, 'SPEC-6-AC-105');
  });

  test('SPEC-6/AC-107 ở 375 địa chỉ 80 ký tự và lời giải thích 300 ký tự: xem trước nâng cấp, đối soát, kiểm delegation không cuộn ngang, thẻ xếp dọc, chữ xuống dòng', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const long = `${'a'.repeat(67)}@example.test`;
    expect(long).toHaveLength(80);
    const explanation = `Thiếu ${'x'.repeat(294)}`;
    expect(explanation).toHaveLength(300);
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1)] }),
      v3: {
        upgradePreview: () => ({ status: 200, body: { items: [{ address: long, action: 'upgrade' }] } }),
        reconciliation: () => ({
          status: 200,
          body: {
            run_id: 'r1',
            started_at: new Date().toISOString(),
            trigger: 'daily',
            hubs: [{ hub_id: 'h1', address: 'hub-1@example.test', items: [{ id: 'i1', kind: 'google_only', address: long, app_value: null, google_value: long, acknowledged_at: null }] }],
          },
        }),
        delegation: () => ({ status: 200, body: { results: [{ subject: long, scope: 'calendar', ok: false, explanation }] } }),
      },
    });

    // Xem trước nâng cấp (SPEC-6/R-19).
    await page.goto('/admin/upgrades');
    await page.getByRole('textbox', { name: 'Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ)' }).fill(long);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const upgradeRow = page.locator('main table tbody tr');
    await expect(upgradeRow).toHaveCount(1);
    await insideViewport(page, upgradeRow.getByText(long, { exact: true }));
    await stackedCells(upgradeRow);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-107-upgrades'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-107-upgrades');

    // Bảng đối soát (SPEC-6/R-23).
    await page.goto('/admin/reconciliation');
    const reconRow = page.locator('main table tbody tr');
    await expect(reconRow).toHaveCount(1);
    for (const cell of await reconRow.getByText(long, { exact: true }).all()) await insideViewport(page, cell);
    await stackedCells(reconRow);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-107-reconciliation'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-107-reconciliation');

    // Bảng kiểm delegation (SPEC-6/R-18).
    await page.goto('/admin/hubs');
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    const region = page.getByRole('region', { name: 'Kiểm delegation' });
    const delegationRow = region.locator('tbody tr');
    await expect(delegationRow).toHaveCount(1);
    await insideViewport(page, delegationRow.getByText(long, { exact: true }));
    await insideViewport(page, delegationRow.getByText(explanation, { exact: true }));
    await stackedCells(delegationRow);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-107'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-107');
  });

  test('SPEC-6/AC-108 tắt hub trả lỗi máy chủ rồi không tìm thấy: "Không thực hiện được. Hãy thử lại." dưới hàng; trang Thông báo hết phiên thì về đăng nhập', async ({ page }) => {
    const answers = [
      { status: 500, body: { code: 'INTERNAL' } },
      { status: 404, body: { code: 'HUB_NOT_FOUND' } },
    ];
    let expired = false;
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1), hubItem(2)] }),
      v3: {
        hubDisable: () => answers.shift()!,
        announce: () => ((expired = true), { status: 401, body: { code: 'UNAUTHENTICATED' } }),
      },
    });
    await page.route('**/api/auth/session', (route) =>
      expired
        ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"UNAUTHENTICATED"}' })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
    );
    const row = (address: string) => page.locator('.hubs-table tr', { has: page.getByText(address, { exact: true }) });
    await page.goto('/admin/hubs');
    for (const label of ['500', '404']) {
      await row('hub-1@example.test').getByRole('button', { name: 'Tắt hub' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Tắt hub' }).click();
      // SPEC-6/R-25
      const error = page.getByText('Không thực hiện được. Hãy thử lại.', { exact: true });
      await expect(error).toBeVisible();
      const [hubBox, errorBox, nextBox] = [(await row('hub-1@example.test').boundingBox())!, (await error.boundingBox())!, (await row('hub-2@example.test').boundingBox())!];
      expect(errorBox.y).toBeGreaterThanOrEqual(hubBox.y + hubBox.height - 1);
      expect(errorBox.y).toBeLessThan(nextBox.y);
      await expect(row('hub-1@example.test')).toContainText('Đang bật');
      await noHorizontalScroll(page);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-108-${label}`), fullPage: true });
      await checkAxe(page, `SPEC-6-AC-108-${label}`);
    }

    await page.goto('/admin/announcements');
    await page.getByRole('textbox', { name: 'Tiêu đề' }).fill('Nghỉ lễ');
    await page.getByRole('textbox', { name: 'Nội dung' }).fill('Văn phòng nghỉ ngày 2/9.');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-108') });
    await checkAxe(page, 'SPEC-6-AC-108');
  });

  test('SPEC-6/AC-124 chế độ tối: huy hiệu #a6a8a8 nền #2a2b2b, #fca5a5 nền #3b1515, #a6a8a8; nút chính nền #cf4416 chữ #ffffff; mọi cặp chữ và nền ≥ 4.5:1', async ({ page }) => {
    await prefs(page, { theme: 'dark' });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
      hubs: () => ({ items: [hubItem(1)] }),
    });
    // Tỉ lệ tương phản của mọi phần tử có chữ trong vùng nội dung với nền thật của nó (nền không trong suốt gần nhất).
    const lowContrast = () =>
      page.evaluate(() => {
        const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) =>
          [r!, g!, b!].map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
        const background = (element: Element | null): string => {
          for (let node = element; node; node = node.parentElement) {
            const color = getComputedStyle(node).backgroundColor;
            if (rgb(color)[3] !== 0 && color !== 'transparent') return color;
          }
          return getComputedStyle(document.body).backgroundColor;
        };
        const bad: string[] = [];
        for (const element of document.querySelectorAll('main *')) {
          const own = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '');
          if (!own || (element as HTMLElement).offsetParent === null) continue;
          // Nút khóa không tính (WCAG 1.4.3 miễn trừ thành phần không hoạt động).
          if ((element as HTMLButtonElement).disabled || element.closest('button:disabled')) continue;
          const [a, b] = [lum(rgb(getComputedStyle(element).color)), lum(rgb(background(element)))];
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.5) bad.push(`${element.textContent!.trim().slice(0, 40)} ${ratio.toFixed(2)}`);
        }
        return bad;
      });

    await page.goto('/admin/accounts');
    const badges = page.locator('.account-state');
    await expect(badges).toHaveCount(3);
    expect(await badges.evaluateAll((items) => items.map((item) => [item.textContent, getComputedStyle(item).color, getComputedStyle(item).backgroundColor]))).toEqual([
      ['Đang bật', 'rgb(166, 168, 168)', 'rgb(42, 43, 43)'],
      ['Đang chờ dọn', 'rgb(252, 165, 165)', 'rgb(59, 21, 21)'],
      ['Đã tắt', 'rgb(166, 168, 168)', 'rgb(42, 43, 43)'],
    ]);
    const primary = page.getByRole('button', { name: 'Tạo alias' });
    await expect(primary).toHaveCSS('background-color', 'rgb(207, 68, 22)');
    await expect(primary).toHaveCSS('color', 'rgb(255, 255, 255)');
    expect(await lowContrast()).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-124-accounts'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-124-accounts');

    await page.goto('/admin/hubs');
    const hubBadge = page.locator('.hub-badge');
    await expect(hubBadge).toHaveText('Đang bật');
    await expect(hubBadge).toHaveCSS('color', 'rgb(166, 168, 168)');
    await expect(hubBadge).toHaveCSS('background-color', 'rgb(42, 43, 43)');
    expect(await lowContrast()).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-124'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-124');
  });
});
