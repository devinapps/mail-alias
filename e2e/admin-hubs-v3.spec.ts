import { expect, test, type Page } from '@playwright/test';
import { hubItem, mockAdmin, type MockHub } from './support/admin-mock';

// PLAN-7/TK-20: tắt và bật hub ở trang Hub (SPEC-6/R-16). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const row = (page: Page, address: string) =>
  page.locator('.hubs-table tr', {
    has: page.getByText(address, { exact: true }),
  });
const countCalls = (page: Page, pattern: RegExp) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (pattern.test(new URL(request.url()).pathname)) calls.push(request.url());
  });
  return calls;
};

test.describe('tắt và bật hub', () => {
  test('SPEC-6/AC-71 "Tắt hub" hỏi xác nhận, "Hủy" không gọi, xác nhận gọi một lần và tải lại; "Bật hub" không hỏi', async ({ page }) => {
    let hubs: MockHub[] = [hubItem(1), hubItem(2)];
    await mockAdmin(page, {
      hubs: () => ({ items: hubs }),
      v3: {
        hubDisable: ({ id }) => {
          hubs = hubs.map((hub) => (hub.id === id ? { ...hub, state: 'disabled' } : hub));
          return { status: 200, body: { state: 'disabled' } };
        },
      },
    });
    const disables = countCalls(page, /\/disable$/);
    const enables = countCalls(page, /\/enable$/);
    await page.goto('/admin/hubs');
    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Tắt hub' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('hub-2@example.test');
    await expect(dialog).toContainText('Tắt hub hub-2@example.test? Hub sẽ không nhận alias mới. Bật lại cần app vẫn mạo danh được hộp thư này.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-71') });
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(dialog).toHaveCount(0);
    expect(disables).toHaveLength(0);

    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Tắt hub' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Tắt hub' }).click();
    await expect(row(page, 'hub-2@example.test')).toContainText('Đã tắt');
    expect(disables).toHaveLength(1);
    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Bật hub' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => enables.length).toBe(1);
  });

  test('SPEC-6/AC-72 HUB_HAS_ACCOUNTS: dòng lỗi màu #b91c1c dưới hàng hub-1, hub-1 vẫn "Đang bật"', async ({ page }) => {
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1, { load_google: 10 }), hubItem(2)] }),
      v3: {
        hubDisable: () => ({ status: 409, body: { code: 'HUB_HAS_ACCOUNTS' } }),
      },
    });
    await page.goto('/admin/hubs');
    await row(page, 'hub-1@example.test').getByRole('button', { name: 'Tắt hub' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Tắt hub' }).click();
    const error = page.getByText('Không tắt được: hub còn alias. Muốn ngừng hub thì retire.');
    await expect(error).toBeVisible();
    await expect(error).toHaveCSS('color', 'rgb(185, 28, 28)');
    const hub1Box = (await row(page, 'hub-1@example.test').boundingBox())!;
    const errorBox = (await error.boundingBox())!;
    expect(errorBox.y).toBeGreaterThanOrEqual(hub1Box.y + hub1Box.height - 1);
    expect(errorBox.y).toBeLessThan((await row(page, 'hub-2@example.test').boundingBox())!.y);
    await expect(row(page, 'hub-1@example.test')).toContainText('Đang bật');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-72') });
  });

  test('SPEC-6/AC-73 bật hub-2: lần đầu hiện nguyên văn giải thích và vẫn "Đã tắt"; lần sau "Hub này đã được bật."', async ({ page }) => {
    const answers = [
      {
        status: 422,
        body: {
          code: 'HUB_IMPERSONATION_FAILED',
          details: {
            explanation: 'Delegation chưa ủy quyền scope gmail.modify.',
          },
        },
      },
      { status: 409, body: { code: 'HUB_ALREADY_ENABLED' } },
    ];
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1), hubItem(2, { state: 'disabled' })] }),
      v3: { hubEnable: () => answers.shift()! },
    });
    await page.goto('/admin/hubs');
    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Bật hub' }).click();
    await expect(
      page.getByText('Delegation chưa ủy quyền scope gmail.modify.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(row(page, 'hub-2@example.test')).toContainText('Đã tắt');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-73') });
    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Bật hub' }).click();
    await expect(page.getByText('Hub này đã được bật.', { exact: true })).toBeVisible();
  });
});
