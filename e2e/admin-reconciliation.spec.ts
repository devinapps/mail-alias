import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { mockAdmin } from './support/admin-mock';

// PLAN-7/TK-28, SPEC-6/R-23: trang Đối soát ở hai bề rộng. Ảnh chụp đặt tên theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const NOTE = 'Đánh dấu đã xem không sửa gì trên Google. Dùng tạo hoặc xóa tài khoản để sửa.';
const NEVER_RUN = 'Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu.';
const report = (items: unknown[], startedAt = new Date(Date.now() - 3 * 3_600_000).toISOString()) => ({
  status: 200,
  body: { run_id: 'r1', started_at: startedAt, trigger: 'daily', hubs: items.length === 0 ? [] : [{ hub_id: 'h1', address: 'hub-1@example.test', items }] },
});
const threeItems = [
  { id: 'i1', kind: 'google_only', address: 'x1@example.test', app_value: null, google_value: 'hub-1@example.test', acknowledged_at: null },
  { id: 'i2', kind: 'app_only', address: 'x2@example.test', app_value: 'hub-1@example.test', google_value: null, acknowledged_at: '2026-11-07T01:00:00.000Z' },
  { id: 'i3', kind: 'stored_load_mismatch', address: null, app_value: '9', google_value: '10', acknowledged_at: null },
];
const neverRun = { status: 200, body: { run_id: null, started_at: null, trigger: null, hubs: [] } };
const rows = (page: Page) => page.locator('main table tbody tr');
const skeleton = (page: Page) => page.locator('[data-skeleton-row]');

test.describe('Đối soát', () => {
  test('SPEC-6/AC-101 5 dòng skeleton rồi nhóm hub-1 ba dòng; dòng 2 "Đã xem", dòng 1 và 3 "Đánh dấu đã xem"; câu ghi chú', async ({ page }) => {
    await mockAdmin(page, { v3: { reconciliation: async () => (await delay(800), report(threeItems)) } });
    await page.goto('/admin/reconciliation');
    await expect(skeleton(page)).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-101-loading') });
    await checkAxe(page, 'SPEC-6-AC-101-loading');
    await expect(page.getByRole('heading', { name: 'hub-1@example.test' })).toBeVisible();
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toContainText('Google có, app không có');
    await expect(rows(page).nth(0)).toContainText('x1@example.test');
    await expect(rows(page).nth(0).getByRole('button', { name: 'Đánh dấu đã xem' })).toBeVisible();
    await expect(rows(page).nth(1)).toContainText('App có, Google không chuyển về hub');
    await expect(rows(page).nth(1)).toContainText('x2@example.test');
    await expect(rows(page).nth(1).getByText('Đã xem', { exact: true })).toBeVisible();
    await expect(rows(page).nth(2)).toContainText('Tải lưu lệch');
    await expect(rows(page).nth(2).locator('td').nth(1)).toHaveText('');
    await expect(rows(page).nth(2).locator('td').nth(2)).toHaveText('9');
    await expect(rows(page).nth(2).locator('td').nth(3)).toHaveText('10');
    await expect(rows(page).nth(2).getByRole('button', { name: 'Đánh dấu đã xem' })).toBeVisible();
    await expect(page.getByText(NOTE)).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-101'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-101');
  });

  test('SPEC-6/AC-102 "Không có chênh lệch nào." chỉ có nút "Chạy đối soát"; 500 thì banner có "Thử lại", thử lại thì báo cáo hiện', async ({ page }) => {
    let failNext = false;
    await mockAdmin(page, { v3: { reconciliation: () => report([]) } });
    await page.goto('/admin/reconciliation');
    await expect(page.getByText('Không có chênh lệch nào.')).toBeVisible();
    await expect(page.locator('main button')).toHaveCount(1);
    await expect(page.locator('main button')).toHaveText('Chạy đối soát');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-102-empty') });
    await checkAxe(page, 'SPEC-6-AC-102-empty');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    failNext = true;
    await mockAdmin(page, { v3: { reconciliation: () => (failNext ? ((failNext = false), { status: 500, body: {} }) : report(threeItems)) } });
    await page.reload();
    const banner = page.getByRole('alert').filter({ hasText: 'Không tải được báo cáo đối soát. Hãy thử lại.' });
    await expect(banner).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-102') });
    await checkAxe(page, 'SPEC-6-AC-102');
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(banner).toHaveCount(0);
  });

  test('SPEC-6/AC-103 dòng 1 trả 200 thì "Đã xem"; dòng 3 trả 409 ALREADY_ACKNOWLEDGED thì "Đã xem" kèm câu; không về skeleton', async ({ page }) => {
    let loads = 0;
    await mockAdmin(page, {
      v3: {
        reconciliation: () => ((loads += 1), report(threeItems)),
        reconciliationAcknowledge: ({ id }) => (id === 'i3' ? { status: 409, body: { code: 'ALREADY_ACKNOWLEDGED' } } : { status: 200, body: { stored_load: 9 } }),
      },
    });
    await page.goto('/admin/reconciliation');
    await rows(page).nth(0).getByRole('button', { name: 'Đánh dấu đã xem' }).click();
    await expect(rows(page).nth(0).getByText('Đã xem', { exact: true })).toBeVisible();
    await rows(page).nth(2).getByRole('button', { name: 'Đánh dấu đã xem' }).click();
    await expect(rows(page).nth(2).getByText('Đã xem', { exact: true })).toBeVisible();
    await expect(rows(page).nth(2).getByText('Chênh lệch này đã được xác nhận trước đó.')).toBeVisible();
    await expect(skeleton(page)).toHaveCount(0);
    expect(loads).toBe(1);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-103'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-103');
  });

  test('SPEC-6/AC-104 "Chạy đối soát" hai lần: 1 lời gọi, nút khóa khi chờ, rồi skeleton và báo cáo mới', async ({ page }) => {
    for (const before of [threeItems, []]) {
      let runs = 0;
      let ran = false;
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await mockAdmin(page, {
        v3: {
          reconciliation: async () => (ran ? (await delay(3000), report([threeItems[0]])) : report(before)),
          reconciliationRun: async () => {
            runs += 1;
            await delay(500);
            ran = true;
            return { status: 202, body: { run_id: 'r2' } };
          },
        },
      });
      await page.goto('/admin/reconciliation');
      const button = page.getByRole('button', { name: 'Chạy đối soát' });
      await button.click();
      await expect(button).toBeDisabled();
      await button.click({ force: true });
      await page.screenshot({ path: shot(page, `SPEC-6-AC-104-running-${before.length}`) });
      await checkAxe(page, `SPEC-6-AC-104-running-${before.length}`);
      await expect(skeleton(page)).toHaveCount(5);
      await expect(rows(page)).toHaveCount(1);
      expect(runs).toBe(1);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-104') });
    await checkAxe(page, 'SPEC-6-AC-104');
  });

  test('SPEC-6/AC-116 chưa có lượt: câu chưa có lượt và nút, không "Không có chênh lệch nào."; có lượt: "Chạy lúc" và "Không có chênh lệch nào."', async ({ page }) => {
    await mockAdmin(page, { v3: { reconciliation: () => neverRun } });
    await page.goto('/admin/reconciliation');
    await expect(page.getByText(NEVER_RUN)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chạy đối soát' })).toBeVisible();
    await expect(page.getByText('Không có chênh lệch nào.')).toHaveCount(0);
    await expect(page.locator('main table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-116') });
    await checkAxe(page, 'SPEC-6-AC-116');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await mockAdmin(page, { v3: { reconciliation: () => report([]) } });
    await page.reload();
    await expect(page.getByText('Không có chênh lệch nào.')).toBeVisible();
    await expect(page.getByText(/^Chạy lúc 3 giờ trước$/)).toBeVisible();
    await expect(page.getByText(NEVER_RUN)).toHaveCount(0);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-116-ran') });
    await checkAxe(page, 'SPEC-6-AC-116-ran');
  });

  test('SPEC-6/AC-117 từ chưa có lượt, "Chạy đối soát": nút khóa khi chờ, rồi skeleton và báo cáo có 1 dòng', async ({ page }) => {
    let ran = false;
    await mockAdmin(page, {
      v3: {
        reconciliation: async () => (ran ? (await delay(500), report([threeItems[0]])) : neverRun),
        reconciliationRun: async () => (await delay(500), (ran = true), { status: 202, body: { run_id: 'r1' } }),
      },
    });
    await page.goto('/admin/reconciliation');
    await expect(page.getByText(NEVER_RUN)).toBeVisible();
    const button = page.getByRole('button', { name: 'Chạy đối soát' });
    await button.click();
    await expect(button).toBeDisabled();
    await expect(skeleton(page)).toHaveCount(5);
    await expect(rows(page)).toHaveCount(1);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-117') });
    await checkAxe(page, 'SPEC-6-AC-117');
  });
});
