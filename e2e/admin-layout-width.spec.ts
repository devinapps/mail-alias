import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { mockAdmin } from './support/admin-mock';

// PLAN-7/TK-35, TK-37: bề rộng, hàng tiêu đề và thẻ surface của trang quản trị (SPEC-6/R-28, 4.0.0). Bề rộng khối tính trên phần bên phải sidebar 208px (hay cả khung nhìn khi sidebar ẩn), tối đa 1440px; lề trong 16px hai bên (SRC-152#L45).
const shot = (name: string, width: number) => `test-results/ui/${name}-w${width}.png`;
const SIDEBAR = 208;
const MAX = 1440;
const GUTTER = 16;

const box = async (locator: Locator) => (await locator.boundingBox())!;

// Đo khối `.admin-shell` và thẻ đầu tiên; thanh cuộn dọc (nếu có) được trừ khỏi bề rộng khung nhìn.
// Phần trống mỗi bên = (phần bên phải sidebar - khối) / 2; thẻ cách mép khối đúng 16px.
async function expectShellMetrics(page: Page, sidebar: boolean, card: Locator = page.locator('.admin-card').first()) {
  const { clientWidth } = await page.evaluate(() => ({ clientWidth: document.documentElement.clientWidth }));
  const left = sidebar ? SIDEBAR : 0;
  const available = clientWidth - left;
  const block = Math.min(available, MAX);
  const gap = (available - block) / 2;
  const shell = await box(page.locator('.admin-shell'));
  expect(shell.width).toBeCloseTo(block, 0);
  expect(shell.x).toBeCloseTo(left + gap, 0);
  const surface = await box(card);
  expect(surface.width).toBeCloseTo(block - 2 * GUTTER, 0);
  expect(surface.x).toBeCloseTo(left + gap + GUTTER, 0);
  if (sidebar) expect((await box(page.locator('.app-shell-menu'))).width).toBe(SIDEBAR);
  return { shell, surface, gap };
}

// Thẻ surface (SRC-149#L53): nền --surface, bo --radius-card 8px, nằm trên nền page.
const card = (page: Page, inner: Locator) => page.locator('.admin-card', { has: inner });
async function expectSurfaceCard(page: Page, inner: Locator) {
  const surface = card(page, inner).first();
  await expect(surface).toBeVisible();
  await expect(surface).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(surface).toHaveCSS('border-top-left-radius', '8px');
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
  const shell = await box(page.locator('.admin-shell'));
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
  test('SPEC-6/AC-132 Tài khoản: khối nội dung gồm lề 16px theo phần bên phải sidebar 208px ở 1280, 1648, 1650, 1920; ẩn sidebar ở 1920 rồi 1439, 1440, 1442; 375 thẻ 343px; "Tạo alias", "Tạo admin" cùng hàng tiêu đề sát mép phải; ô lọc và bảng trong một thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await mockAdmin(page, {
      accounts: () => ({
        items: [{ id: 'a1', address: 'an@example.test', display_name: 'An', hub: { id: 'h1', address: 'hub-1@example.test' }, role: 'alias', state: 'enabled' }],
        total: 1,
      }),
    });
    await page.goto('/admin/accounts');
    const heading = page.getByRole('heading', { name: 'Tài khoản', level: 1 });
    await expect(page.getByRole('table')).toBeVisible();
    // Có sidebar: khối = phần bên phải sidebar (1072 ở 1280), thẻ 1040px cách mép sidebar 16px.
    const sidebarWidths: Array<[number, number, number, number]> = [
      // [bề rộng, khối, thẻ, thẻ cách mép sidebar]
      [1280, 1072, 1040, 16],
      [1648, 1440, 1408, 16],
      [1650, 1440, 1408, 17],
      [1920, 1440, 1408, 152],
    ];
    for (const [width, block, cardWidth, fromSidebar] of sidebarWidths) {
      await page.setViewportSize({ width, height: 900 });
      const { shell, surface } = await expectShellMetrics(page, true);
      expect(Math.round(shell.width)).toBe(block);
      expect(Math.round(surface.width)).toBe(cardWidth);
      expect(Math.round(surface.x - SIDEBAR)).toBe(fromSidebar);
      if (width === 1648) expect(Math.round(width - (surface.x + surface.width))).toBe(16);
      if (width === 1280) {
        const createAlias = page.getByRole('button', { name: 'Tạo alias' });
        const createAdmin = page.getByRole('button', { name: 'Tạo admin' });
        await expectOnTitleRow(page, heading, createAlias, false);
        await expectOnTitleRow(page, heading, createAdmin);
        const filter = page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị');
        const card = await expectSurfaceCard(page, page.getByRole('table'));
        await expect(card.locator(filter)).toHaveCount(1);
        await page.screenshot({ path: shot('SPEC-6-AC-132', 1280) });
      }
    }
    // Ẩn sidebar ở 1920: khối vẫn 1440px, phần trống mỗi bên 240px, thẻ cách mép khung nhìn 256px.
    await page.getByRole('button', { name: '☰' }).click();
    await expect(page.locator('.app-shell-menu')).toBeHidden();
    const hidden = await expectShellMetrics(page, false);
    expect(Math.round(hidden.shell.width)).toBe(1440);
    expect(Math.round(hidden.gap)).toBe(240);
    expect(Math.round(hidden.surface.x)).toBe(256);
    await page.screenshot({ path: shot('SPEC-6-AC-132-hidden', 1920) });
    for (const [width, block, margin] of [[1439, 1439, 16], [1440, 1440, 16], [1442, 1440, 17]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('.app-shell-menu')).toBeHidden();
      const metrics = await expectShellMetrics(page, false);
      expect(Math.round(metrics.shell.width)).toBe(block);
      expect(Math.round(metrics.surface.width)).toBe(block - 32);
      expect(Math.round(metrics.surface.x)).toBe(margin);
    }
    // 375: thẻ 343px cách hai mép 16px.
    await page.setViewportSize({ width: 375, height: 812 });
    const narrow = await expectShellMetrics(page, false);
    expect(Math.round(narrow.surface.width)).toBe(343);
    expect(Math.round(narrow.surface.x)).toBe(16);
    expect(Math.round(375 - (narrow.surface.x + narrow.surface.width))).toBe(16);
    await page.screenshot({ path: shot('SPEC-6-AC-132', 375) });
    await checkAxe(page, 'SPEC-6-AC-132');
  });

  test('SPEC-6/AC-133 Hub rỗng ở 1920: "Kiểm delegation" cùng hàng tiêu đề canh phải; ô "Địa chỉ hub" rộng 480px trong thẻ "Thêm hub"; "Chưa có hub nào." canh giữa trong thẻ danh sách', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await mockAdmin(page, { hubs: () => ({ items: [] }) });
    await page.goto('/admin/hubs');
    const empty = page.getByText('Chưa có hub nào.');
    await expect(empty).toBeVisible();
    await expectShellMetrics(page, true);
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
    await expectShellMetrics(page, true);
    await page.screenshot({ path: shot('SPEC-6-AC-133', 1280) });
    await checkAxe(page, 'SPEC-6-AC-133');
  });

  test('SPEC-6/AC-134 Audit, Nâng cấp alias, Thông báo, Đối soát ở 1920: khối nội dung 1440px canh giữa; bộ lọc hay form và nội dung trong thẻ surface; "Không có bản ghi nào." canh giữa trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await mockAdmin(page, {});

    await page.goto('/admin/audit');
    const none = page.getByText('Không có bản ghi nào.');
    await expect(none).toBeVisible();
    await expectShellMetrics(page, true);
    const auditCard = await expectSurfaceCard(page, none);
    await expect(auditCard.getByLabel('Từ ngày')).toHaveCount(1);
    await centeredIn(none, auditCard);
    await page.screenshot({ path: shot('SPEC-6-AC-134-audit', 1920) });

    await page.goto('/admin/upgrades');
    await expect(page.getByRole('heading', { name: 'Nâng cấp alias', level: 1 })).toBeVisible();
    await expectShellMetrics(page, true);
    await expectSurfaceCard(page, page.locator('textarea'));
    await page.screenshot({ path: shot('SPEC-6-AC-134-upgrades', 1920) });

    await page.goto('/admin/announcements');
    await expect(page.getByRole('heading', { name: 'Thông báo', level: 1 })).toBeVisible();
    await expectShellMetrics(page, true);
    await expectSurfaceCard(page, page.locator('textarea'));
    await page.screenshot({ path: shot('SPEC-6-AC-134-announcements', 1920) });

    await page.goto('/admin/reconciliation');
    await expect(page.getByRole('heading', { name: 'Đối soát', level: 1 })).toBeVisible();
    const never = page.getByText(/Chưa có lượt đối soát nào/);
    await expect(never).toBeVisible();
    await expectShellMetrics(page, true);
    const reconCard = await expectSurfaceCard(page, never);
    await centeredIn(never, reconCard);
    await page.screenshot({ path: shot('SPEC-6-AC-134-reconciliation', 1920) });

    await page.goto('/admin/conversions');
    await expect(page.getByRole('heading', { name: 'Chuyển nhân viên thành alias', level: 1 })).toBeVisible();
    await expectShellMetrics(page, true);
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
