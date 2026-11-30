import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { mockAdmin } from './support/admin-mock';

// PLAN-7/TK-35: bề rộng, hàng tiêu đề và thẻ surface của trang quản trị (SPEC-6/R-28, SRC-138). Chỉ đo ở 1280 và 1920 (R-28 áp từ 1280 trở lên); mỗi test tự đặt bề rộng nên cho chạy ở cả hai project.
const shot = (name: string, width: number) => `test-results/ui/${name}-w${width}.png`;
const sizes = [1280, 1920] as const;

const box = async (locator: Locator) => (await locator.boundingBox())!;

// Khối nội dung `.admin-shell` và cột nội dung chứa nó.
async function shellBoxes(page: Page) {
  const shell = await box(page.locator('.admin-shell'));
  const column = await box(page.locator('.app-shell-content'));
  return { shell, column };
}

async function expectShellWidth(page: Page, width: number) {
  const { shell, column } = await shellBoxes(page);
  if (width === 1280) {
    expect(Math.round(shell.width)).toBe(Math.round(column.width));
    expect(Math.round(shell.x)).toBe(Math.round(column.x));
  } else {
    expect(Math.round(shell.width)).toBe(1440);
    const left = shell.x - column.x;
    const right = column.x + column.width - (shell.x + shell.width);
    expect(left).toBeGreaterThan(0);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  }
}

// Thẻ surface (SRC-78#L55): nền --surface, bo 12px, nằm trên nền page.
const card = (page: Page, inner: Locator) => page.locator('.admin-card', { has: inner });
async function expectSurfaceCard(page: Page, inner: Locator) {
  const surface = card(page, inner).first();
  await expect(surface).toBeVisible();
  await expect(surface).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(surface).toHaveCSS('border-top-left-radius', '12px');
  const outer = await box(surface);
  const inside = await box(inner);
  expect(inside.x).toBeGreaterThanOrEqual(outer.x);
  expect(inside.y).toBeGreaterThanOrEqual(outer.y);
  expect(inside.x + inside.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inside.y + inside.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
  return surface;
}

// Nút nằm cùng hàng với tiêu đề (tâm dọc lệch không quá nửa nút), sau tiêu đề; nút ngoài cùng (flushRight) sát mép phải khối nội dung.
async function expectOnTitleRow(page: Page, title: Locator, button: Locator, flushRight = true) {
  const t = await box(title);
  const b = await box(button);
  const { shell } = await shellBoxes(page);
  expect(Math.abs(t.y + t.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(b.height / 2);
  expect(b.x).toBeGreaterThan(t.x + t.width);
  const shellStyle = await page.locator('.admin-shell').evaluate((element) => {
    const style = getComputedStyle(element);
    return Number.parseFloat(style.paddingRight);
  });
  if (flushRight) expect(Math.abs(shell.x + shell.width - shellStyle - (b.x + b.width))).toBeLessThanOrEqual(1);
}

const centeredIn = async (inner: Locator, outer: Locator) => {
  const i = await box(inner);
  const o = await box(outer);
  expect(Math.abs(i.x + i.width / 2 - (o.x + o.width / 2))).toBeLessThanOrEqual(2);
};

test.describe('bề rộng và thẻ trang quản trị', () => {
  for (const width of sizes) {
    test(`SPEC-6/AC-132 Tài khoản ở ${width}: nội dung ${width === 1280 ? 'chiếm hết cột' : '1440px canh giữa'}; "Tạo alias", "Tạo admin" cùng hàng tiêu đề sát mép phải; ô lọc và bảng trong một thẻ`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockAdmin(page, {
        accounts: () => ({
          items: [{ id: 'a1', address: 'an@example.test', display_name: 'An', hub: { id: 'h1', address: 'hub-1@example.test' }, role: 'alias', state: 'enabled' }],
          total: 1,
        }),
      });
      await page.goto('/admin/accounts');
      const heading = page.getByRole('heading', { name: 'Tài khoản', level: 1 });
      await expect(page.getByRole('table')).toBeVisible();
      await expectShellWidth(page, width);
      const createAlias = page.getByRole('button', { name: 'Tạo alias' });
      const createAdmin = page.getByRole('button', { name: 'Tạo admin' });
      await expectOnTitleRow(page, heading, createAlias, false);
      await expectOnTitleRow(page, heading, createAdmin);
      const filter = page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị');
      const surface = await expectSurfaceCard(page, page.getByRole('table'));
      await expect(surface.locator(filter)).toHaveCount(1);
      await page.screenshot({ path: shot('SPEC-6-AC-132', width) });
      await checkAxe(page, `SPEC-6-AC-132-w${width}`);
    });
  }

  test('SPEC-6/AC-133 Hub rỗng ở 1920: "Kiểm delegation" cùng hàng tiêu đề canh phải; ô "Địa chỉ hub" rộng 480px trong thẻ "Thêm hub"; "Chưa có hub nào." canh giữa trong thẻ danh sách', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await mockAdmin(page, { hubs: () => ({ items: [] }) });
    await page.goto('/admin/hubs');
    const empty = page.getByText('Chưa có hub nào.');
    await expect(empty).toBeVisible();
    await expectShellWidth(page, 1920);
    await expectOnTitleRow(page, page.getByRole('heading', { name: 'Hub', level: 1 }), page.getByRole('button', { name: 'Kiểm delegation' }));
    const input = page.getByLabel('Địa chỉ hub');
    expect(Math.round((await box(input)).width)).toBe(480);
    const addCard = await expectSurfaceCard(page, input);
    await expect(addCard.getByRole('button', { name: 'Thêm hub' })).toHaveCount(1);
    const listCard = await expectSurfaceCard(page, empty);
    await expect(listCard.locator(input)).toHaveCount(0);
    await centeredIn(empty, listCard);
    await page.screenshot({ path: shot('SPEC-6-AC-133', 1920) });
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectShellWidth(page, 1280);
    await page.screenshot({ path: shot('SPEC-6-AC-133', 1280) });
    await checkAxe(page, 'SPEC-6-AC-133');
  });

  test('SPEC-6/AC-134 Audit, Nâng cấp alias, Thông báo, Đối soát ở 1920: khối nội dung 1440px canh giữa; bộ lọc hay form và nội dung trong thẻ surface; "Không có bản ghi nào." canh giữa trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await mockAdmin(page, {});

    await page.goto('/admin/audit');
    const none = page.getByText('Không có bản ghi nào.');
    await expect(none).toBeVisible();
    await expectShellWidth(page, 1920);
    const auditCard = await expectSurfaceCard(page, none);
    await expect(auditCard.getByLabel('Từ ngày')).toHaveCount(1);
    await centeredIn(none, auditCard);
    await page.screenshot({ path: shot('SPEC-6-AC-134-audit', 1920) });

    await page.goto('/admin/upgrades');
    await expect(page.getByRole('heading', { name: 'Nâng cấp alias', level: 1 })).toBeVisible();
    await expectShellWidth(page, 1920);
    await expectSurfaceCard(page, page.locator('textarea'));
    await page.screenshot({ path: shot('SPEC-6-AC-134-upgrades', 1920) });

    await page.goto('/admin/announcements');
    await expect(page.getByRole('heading', { name: 'Thông báo', level: 1 })).toBeVisible();
    await expectShellWidth(page, 1920);
    await expectSurfaceCard(page, page.locator('textarea'));
    await page.screenshot({ path: shot('SPEC-6-AC-134-announcements', 1920) });

    await page.goto('/admin/reconciliation');
    await expect(page.getByRole('heading', { name: 'Đối soát', level: 1 })).toBeVisible();
    const never = page.getByText(/Chưa có lượt đối soát nào/);
    await expect(never).toBeVisible();
    await expectShellWidth(page, 1920);
    const reconCard = await expectSurfaceCard(page, never);
    await centeredIn(never, reconCard);
    await page.screenshot({ path: shot('SPEC-6-AC-134-reconciliation', 1920) });

    await page.goto('/admin/conversions');
    await expect(page.getByRole('heading', { name: 'Chuyển nhân viên thành alias', level: 1 })).toBeVisible();
    await expectShellWidth(page, 1920);
    await expectSurfaceCard(page, page.locator('input[name="employee_address"]'));
    await page.screenshot({ path: shot('SPEC-6-AC-134-conversions', 1920) });
    await checkAxe(page, 'SPEC-6-AC-134');
  });

  test('SPEC-6/AC-134 Tài khoản ở 375: "Tạo alias" và "Tạo admin" nằm dưới tiêu đề, trang không cuộn ngang', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockAdmin(page, {});
    await page.goto('/admin/accounts');
    const heading = page.getByRole('heading', { name: 'Tài khoản', level: 1 });
    await expect(heading).toBeVisible();
    const t = await box(heading);
    for (const name of ['Tạo alias', 'Tạo admin']) expect((await box(page.getByRole('button', { name }))).y).toBeGreaterThanOrEqual(t.y + t.height);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    await page.screenshot({ path: shot('SPEC-6-AC-134-accounts', 375) });
  });
});
