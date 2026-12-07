import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { JOB_ID, type MockHandler, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-23, SPEC-6/R-19, R-25: trang Nâng cấp alias ở hai bề rộng. Ảnh chụp đặt tên theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

const box = (page: Page) => page.getByRole('textbox', { name: 'Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ)' });
const rows = (page: Page) => page.locator('main table tbody tr');
const previewOf = (items: [string, string][]): MockHandler => () => ({ status: 200, body: { items: items.map(([address, action]) => ({ address, action })) } });
const jobItem = (account_id: string, extra: Record<string, unknown> = {}) => ({ account_id, result: 'pending', error: null, downtime_ms: null, uncopied: [], ...extra });

test.describe('Nâng cấp alias', () => {
  test('SPEC-6/AC-79 ô trống rồi chỉ có dấu cách và dòng trống: "Xem trước" khóa, không có "Chạy nâng cấp", 0 lời gọi', async ({ page }) => {
    const adminCalls: string[] = [];
    await mockAdmin(page);
    await page.goto('/admin/upgrades');
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/admin/')) adminCalls.push(request.url());
    });
    await expect(page.getByRole('button', { name: 'Xem trước' })).toBeDisabled();
    await box(page).fill('  \n\n  ');
    await expect(page.getByRole('button', { name: 'Xem trước' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Chạy nâng cấp' })).toHaveCount(0);
    expect(adminCalls).toEqual([]);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-79') });
    await checkAxe(page, 'SPEC-6-AC-79');
  });

  test('SPEC-6/AC-80 bốn địa chỉ đã bỏ dấu cách, bảng bốn nhãn theo thứ tự, b1 có "Hoàn tác", "Chạy nâng cấp" mở', async ({ page }) => {
    const sent: unknown[] = [];
    const preview = previewOf([
      ['a1@example.test', 'upgrade'],
      ['b1@example.test', 'already_group'],
      ['admin1@example.test', 'skipped_admin'],
      ['c1@example.test', 'not_plain_alias'],
    ]);
    await mockAdmin(page, { v3: { upgradePreview: (request) => (sent.push(request.body), preview(request)) } });
    await page.goto('/admin/upgrades');
    await box(page).fill(' a1@example.test \n\nb1@example.test\nadmin1@example.test\nc1@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await expect(rows(page)).toHaveCount(4);
    expect(sent).toEqual([{ addresses: ['a1@example.test', 'b1@example.test', 'admin1@example.test', 'c1@example.test'] }]);
    await expect(rows(page).locator('td:nth-child(2)')).toHaveText(['Sẽ nâng cấp', 'Đã ở dạng group', 'Login admin, bỏ qua', 'Không phải plain alias, bỏ qua']);
    await expect(rows(page).nth(1).getByRole('button', { name: 'Hoàn tác' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chạy nâng cấp' })).toBeEnabled();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-80'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-80');
  });

  test('SPEC-6/AC-81 không dòng nào "Sẽ nâng cấp": "Chạy nâng cấp" khóa', async ({ page }) => {
    await mockAdmin(page, {
      v3: {
        upgradePreview: previewOf([
          ['b1@example.test', 'already_group'],
          ['admin1@example.test', 'skipped_admin'],
          ['c1@example.test', 'not_plain_alias'],
          ['d1@example.test', 'not_plain_alias'],
        ]),
      },
    });
    await page.goto('/admin/upgrades');
    await box(page).fill('b1@example.test\nadmin1@example.test\nc1@example.test\nd1@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Chạy nâng cấp' })).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-81'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-81');
  });

  test('SPEC-6/AC-82 chạy 4 giây: "Đang chạy…", hỏi lại mỗi 2 giây; rồi a1 "Đã nâng cấp", "Không nhận thư: 2 giây", "Hoàn tác"; tải lại vẫn hiện kết quả', async ({ page }) => {
    const polls: number[] = [];
    let started = 0;
    await mockAdmin(page, {
      v3: {
        upgradePreview: previewOf([['a1@example.test', 'upgrade']]),
        upgradeStart: () => ((started = Date.now()), { status: 202, body: { job_id: JOB_ID } }),
        job: () => {
          polls.push(Date.now());
          return Date.now() - started < 4000
            ? { status: 200, body: { kind: 'upgrade', status: 'running', items: [jobItem('id-a1')] } }
            : { status: 200, body: { kind: 'upgrade', status: 'done', items: [jobItem('id-a1', { result: 'done', downtime_ms: 1200 })] } };
        },
      },
    });
    await page.goto('/admin/upgrades');
    await box(page).fill('a1@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByRole('button', { name: 'Chạy nâng cấp' }).click();
    await expect(page.getByText('Đang chạy…')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`\\?job=${JOB_ID}$`));
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-82-running') });
    await checkAxe(page, 'SPEC-6-AC-82-running');
    const row = rows(page).first();
    await expect(row.getByText('Đã nâng cấp')).toBeVisible({ timeout: 10_000 });
    await expect(row.getByText('Không nhận thư: 2 giây')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Hoàn tác' })).toBeVisible();
    await expect(page.getByText('Đang chạy…')).toHaveCount(0);
    expect(polls.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < polls.length; i += 1) expect(polls[i]! - polls[i - 1]!).toBeGreaterThanOrEqual(1900);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-82') });
    await checkAxe(page, 'SPEC-6-AC-82');
    // SPEC-6/R-25: tải lại trang thì hỏi lại job ở ?job= và khôi phục kết quả.
    await page.reload();
    await expect(rows(page).first().getByText('a1@example.test')).toBeVisible();
    await expect(rows(page).first().getByText('Đã nâng cấp')).toBeVisible();
  });

  const stopped = async (page: Page) => {
    await mockAdmin(page, {
      v3: {
        upgradePreview: (request) => ({ status: 200, body: { items: (request.body.addresses as string[]).map((address) => ({ address, action: 'upgrade' })) } }),
        job: () => ({
          status: 200,
          body: { kind: 'upgrade', status: 'done', items: [jobItem('id-a1', { result: 'done', downtime_ms: 900 }), jobItem('id-a2', { result: 'error', error: 'mail list changed' }), jobItem('id-a3')] },
        }),
      },
    });
    await page.goto('/admin/upgrades');
    await box(page).fill('a1@example.test\na2@example.test\na3@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByRole('button', { name: 'Chạy nâng cấp' }).click();
    await expect(rows(page).first().getByText('Đã nâng cấp')).toBeVisible();
  };

  test('SPEC-6/AC-83 job dừng ở a2: a1 "Đã nâng cấp", a2 "Lỗi" kèm "mail list changed", banner dừng', async ({ page }) => {
    await stopped(page);
    await expect(rows(page).nth(1).getByText('Lỗi', { exact: true })).toBeVisible();
    await expect(rows(page).nth(1).getByText('mail list changed')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Nâng cấp dừng ở a2@example.test. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua.');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-83'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-83');
  });

  test('SPEC-6/AC-84 sửa danh sách thì bảng kết quả biến mất và bỏ ?job=; bấm "Xem trước" thì xem trước chạy lại', async ({ page }) => {
    await stopped(page);
    await box(page).fill('a2@example.test\na3@example.test');
    await expect(page.locator('main table')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page).not.toHaveURL(/job=/);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-84') });
    await checkAxe(page, 'SPEC-6-AC-84');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await expect(rows(page).locator('td:nth-child(2)')).toHaveText(['Sẽ nâng cấp', 'Sẽ nâng cấp']);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-84-preview') });
    await checkAxe(page, 'SPEC-6-AC-84-preview');
  });

  test('SPEC-6/AC-85 xem trước 500: banner có "Thử lại"; Thử lại ra bảng; sửa danh sách thì banner biến mất', async ({ page }) => {
    let fail = true;
    await mockAdmin(page, { v3: { upgradePreview: (request) => (fail ? { status: 500 } : previewOf([['a1@example.test', 'upgrade']])(request)) } });
    await page.goto('/admin/upgrades');
    await box(page).fill('a1@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const banner = page.getByRole('alert');
    await expect(banner).toContainText('Không xem trước được. Hãy thử lại.');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-85') });
    await checkAxe(page, 'SPEC-6-AC-85');
    fail = false;
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(banner).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-85-retry') });
    await checkAxe(page, 'SPEC-6-AC-85-retry');
    fail = true;
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await expect(banner).toBeVisible();
    await box(page).fill('a1@example.test\nb1@example.test');
    await expect(banner).toHaveCount(0);
  });

  test('SPEC-6/AC-86 Hoàn tác b1: hộp thoại, Hủy 0 lời gọi; xác nhận thì "Đã hoàn tác về plain alias"; UPGRADE_NOT_GROUP màu #b4483b', async ({ page }) => {
    const rollbacks: string[] = [];
    let reject = false;
    await mockAdmin(page, {
      v3: {
        upgradePreview: previewOf([['b1@example.test', 'already_group']]),
        upgradeRollback: ({ id }) => (rollbacks.push(id), reject ? { status: 409, body: { code: 'UPGRADE_NOT_GROUP' } } : { status: 200, body: { address: id } }),
      },
    });
    await page.goto('/admin/upgrades');
    await box(page).fill('b1@example.test');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await rows(page).first().getByRole('button', { name: 'Hoàn tác' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Hoàn tác b1@example.test về plain alias? Địa chỉ có thể không nhận thư trong lúc khôi phục.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-86-dialog') });
    await checkAxe(page, 'SPEC-6-AC-86-dialog');
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(dialog).toHaveCount(0);
    expect(rollbacks).toEqual([]);

    await rows(page).first().getByRole('button', { name: 'Hoàn tác' }).click();
    await dialog.getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(rows(page).first().getByText('Đã hoàn tác về plain alias')).toBeVisible();
    expect(rollbacks).toEqual(['b1@example.test']);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-86') });
    await checkAxe(page, 'SPEC-6-AC-86');

    reject = true;
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await rows(page).first().getByRole('button', { name: 'Hoàn tác' }).click();
    await dialog.getByRole('button', { name: 'Hoàn tác' }).click();
    const error = rows(page).first().getByText('Địa chỉ này không ở dạng group, không hoàn tác được.');
    await expect(error).toBeVisible();
    await expect(error).toHaveCSS('color', 'rgb(180, 72, 59)');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-86-not-group') });
    await checkAxe(page, 'SPEC-6-AC-86-not-group');
  });
});
