import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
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
    await checkAxe(page, 'SPEC-6-AC-71');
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

  test('SPEC-6/AC-72 HUB_HAS_ACCOUNTS: dòng lỗi màu #b4483b dưới hàng hub-1, hub-1 vẫn "Đang bật"', async ({ page }) => {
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
    await expect(error).toHaveCSS('color', 'rgb(180, 72, 59)');
    const hub1Box = (await row(page, 'hub-1@example.test').boundingBox())!;
    const errorBox = (await error.boundingBox())!;
    expect(errorBox.y).toBeGreaterThanOrEqual(hub1Box.y + hub1Box.height - 1);
    expect(errorBox.y).toBeLessThan((await row(page, 'hub-2@example.test').boundingBox())!.y);
    await expect(row(page, 'hub-1@example.test')).toContainText('Đang bật');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-72') });
    await checkAxe(page, 'SPEC-6-AC-72');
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
    await checkAxe(page, 'SPEC-6-AC-73');
    await row(page, 'hub-2@example.test').getByRole('button', { name: 'Bật hub' }).click();
    await expect(page.getByText('Hub này đã được bật.', { exact: true })).toBeVisible();
  });
});

// PLAN-7/TK-21: sửa sức chứa (SPEC-6/R-17) và dòng "Không nhận alias mới" (SPEC-6/R-09). Ô chọn hub (DSN-1/API-39) trả các hub còn nhận alias mới.
const selectable = (page: Page, read: () => MockHub[]) =>
  page.route('**/api/admin/hubs/selectable', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: read().map((hub) => ({ id: hub.id, address: hub.address, load: hub.load_google, capacity: hub.capacity })),
        default_hub_id: null,
      }),
    }),
  );

test.describe('sửa sức chứa hub', () => {
  test('SPEC-6/AC-74 popup nêu hub-1, ô điền 30, "Từ 1 đến 30."; "Lưu" khóa và mở theo giá trị nhập', async ({ page }) => {
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1)] }) });
    await page.goto('/admin/hubs');
    await row(page, 'hub-1@example.test').getByRole('button', { name: 'Sửa sức chứa' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('hub-1@example.test');
    await expect(dialog).toContainText('Từ 1 đến 30.');
    const input = dialog.getByLabel('Sức chứa');
    const save = dialog.getByRole('button', { name: 'Lưu' });
    await expect(input).toHaveValue('30');
    await expect(save).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-74') });
    await checkAxe(page, 'SPEC-6-AC-74');
    for (const value of ['0', '31', '2.5', '', '1e1', '+5', ' 5', '-0', '30']) {
      await input.fill(value);
      await expect(input).toHaveValue(value);
      await expect(save, value).toBeDisabled();
    }
    for (const value of ['05', '1', '29']) {
      await input.fill(value);
      await expect(save, value).toBeEnabled();
    }
  });

  test('SPEC-6/AC-75 lưu 5: một lời gọi, popup đóng, hàng hub-1 "10/5" kèm "Không nhận alias mới"', async ({ page }) => {
    let hubs: MockHub[] = [hubItem(1, { load_google: 10 })];
    const bodies: unknown[] = [];
    await mockAdmin(page, {
      hubs: () => ({ items: hubs }),
      v3: {
        hubCapacity: ({ id, body }) => {
          bodies.push(body);
          hubs = hubs.map((hub) => (hub.id === id ? { ...hub, capacity: body.capacity as number } : hub));
          return { status: 200, body: { capacity: body.capacity, accepting_new: false } };
        },
      },
    });
    await selectable(page, () => hubs.filter((hub) => hub.load_google < hub.capacity));
    await page.goto('/admin/hubs');
    await expect(row(page, 'hub-1@example.test')).not.toContainText('Không nhận alias mới');
    await row(page, 'hub-1@example.test').getByRole('button', { name: 'Sửa sức chứa' }).click();
    await page.getByRole('dialog').getByLabel('Sức chứa').fill('5');
    await page.getByRole('dialog').getByRole('button', { name: 'Lưu' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row(page, 'hub-1@example.test')).toContainText('10/5');
    await expect(row(page, 'hub-1@example.test')).toContainText('Không nhận alias mới');
    expect(bodies).toEqual([{ capacity: 5 }]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-75') });
    await checkAxe(page, 'SPEC-6-AC-75');
  });

  test('SPEC-6/AC-76 INVALID_CAPACITY: popup vẫn mở, dòng lỗi màu #b4483b, ô vẫn 12', async ({ page }) => {
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1)] }),
      v3: { hubCapacity: () => ({ status: 400, body: { code: 'INVALID_CAPACITY' } }) },
    });
    await page.goto('/admin/hubs');
    await row(page, 'hub-1@example.test').getByRole('button', { name: 'Sửa sức chứa' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Sức chứa').fill('12');
    await dialog.getByRole('button', { name: 'Lưu' }).click();
    const error = dialog.getByText('Sức chứa phải là số nguyên từ 1 đến 30.', { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toHaveCSS('color', 'rgb(180, 72, 59)');
    await expect(dialog.getByLabel('Sức chứa')).toHaveValue('12');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-76') });
    await checkAxe(page, 'SPEC-6-AC-76');
  });

  test('SPEC-6/AC-118 hub-1 (đầy vì chỗ giữ) và hub-4 (retiring) có "Không nhận alias mới"; hub-5 không', async ({ page }) => {
    const hubs = [hubItem(1, { load_google: 29 }), hubItem(4, { retiring: true, load_google: 3 }), hubItem(5, { load_google: 28 })];
    await mockAdmin(page, { hubs: () => ({ items: hubs }) });
    // Ô chọn hub đã trừ chỗ giữ: hub-1 29 + 1 ≥ 30, hub-4 retiring; hub-5 28 + 1 < 30.
    await selectable(page, () => hubs.filter((hub) => hub.id === 'h5'));
    await page.goto('/admin/hubs');
    await expect(row(page, 'hub-1@example.test')).toContainText('Không nhận alias mới');
    await expect(row(page, 'hub-4@example.test')).toContainText('Không nhận alias mới');
    await expect(row(page, 'hub-5@example.test')).not.toContainText('Không nhận alias mới');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-118') });
    await checkAxe(page, 'SPEC-6-AC-118');
  });
});

// PLAN-7/TK-22: kiểm delegation ở trang Hub (SPEC-6/R-18).
const results = [
  { subject: 'admin@example.test', scope: 'directory', ok: true, explanation: null },
  { subject: 'hub-1@example.test', scope: 'gmail.modify', ok: true, explanation: null },
  { subject: 'hub-1@example.test', scope: 'calendar', ok: false, explanation: 'Thiếu scope calendar.' },
];
const delegationRegion = (page: Page) => page.getByRole('region', { name: 'Kiểm delegation' });
const delegationRows = (page: Page) => delegationRegion(page).locator('tbody tr');

test.describe('kiểm delegation', () => {
  test('SPEC-6/AC-77 nút khóa và skeleton; rồi "2/3 đạt", ba dòng theo thứ tự, dòng 3 "Lỗi" màu #b4483b', async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1)] }),
      v3: { delegation: async () => (await gate, { status: 200, body: { results } }) },
    });
    await page.goto('/admin/hubs');
    const button = page.getByRole('button', { name: 'Kiểm delegation' });
    await button.click();
    await expect(button).toBeDisabled();
    await expect(delegationRegion(page).locator('[data-skeleton-row]').first()).toBeVisible();
    release();
    await expect(delegationRegion(page).getByText('2/3 đạt', { exact: true })).toBeVisible();
    await expect(delegationRows(page)).toHaveCount(3);
    await expect(delegationRows(page).nth(0)).toContainText('admin@example.test');
    await expect(delegationRows(page).nth(1)).toContainText('gmail.modify');
    const failed = delegationRows(page).nth(2).getByText('Lỗi', { exact: true });
    await expect(failed).toHaveCSS('color', 'rgb(180, 72, 59)');
    await expect(delegationRows(page).nth(2)).toContainText('Thiếu scope calendar.');
    await expect(button).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-77'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-77');
  });

  test('SPEC-6/AC-78 500 thì banner có "Thử lại"; Thử lại ra bảng; bấm lại thì skeleton rồi kết quả mới', async ({ page }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const answers = [
      async () => ({ status: 500, body: { code: 'INTERNAL' } }),
      async () => ({ status: 200, body: { results: [results[0]] } }),
      async () => (await gate, { status: 200, body: { results } }),
    ];
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1)] }), v3: { delegation: () => answers.shift()!() } });
    await page.goto('/admin/hubs');
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    const banner = delegationRegion(page).getByRole('alert');
    await expect(banner).toContainText('Không kiểm được delegation. Hãy thử lại.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-78'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-78');
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(delegationRegion(page).getByText('1/1 đạt', { exact: true })).toBeVisible();
    await expect(banner).toHaveCount(0);
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    await expect(delegationRegion(page).locator('[data-skeleton-row]').first()).toBeVisible();
    release();
    await expect(delegationRegion(page).getByText('2/3 đạt', { exact: true })).toBeVisible();
    await expect(delegationRows(page)).toHaveCount(3);
  });

  test('SPEC-6/AC-119 danh sách hub lỗi: banner lỗi tải và nút "Kiểm delegation"; kết quả hiện dưới banner', async ({ page }) => {
    await mockAdmin(page, { v3: { delegation: () => ({ status: 200, body: { results } }) } });
    await page.route('**/api/admin/hubs', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"code":"INTERNAL"}' }));
    await page.goto('/admin/hubs');
    const loadBanner = page.getByText('Không tải được danh sách hub.', { exact: true });
    await expect(loadBanner).toBeVisible();
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    await expect(delegationRegion(page).getByText('2/3 đạt', { exact: true })).toBeVisible();
    expect((await delegationRows(page).first().boundingBox())!.y).toBeGreaterThan((await loadBanner.boundingBox())!.y);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-119'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-119');
  });

  test('SPEC-6/AC-120 dòng 2 Lỗi không giải thích là "—"; 0 kết quả thì "Không có kết quả kiểm nào."', async ({ page }) => {
    const answers = [
      { status: 200, body: { results: [results[0], { subject: 'hub-1@example.test', scope: 'calendar', ok: false, explanation: null }] } },
      { status: 200, body: { results: [] } },
    ];
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1)] }), v3: { delegation: () => answers.shift()! } });
    await page.goto('/admin/hubs');
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    await expect(delegationRows(page).nth(1).locator('td').nth(3)).toContainText('—');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-120'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-120');
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    await expect(delegationRegion(page).getByText('Không có kết quả kiểm nào.', { exact: true })).toBeVisible();
    await expect(delegationRegion(page).getByRole('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-120-empty'), fullPage: true });
    await checkAxe(page, 'SPEC-6-AC-120-empty');
  });
});
