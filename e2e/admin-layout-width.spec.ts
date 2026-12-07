import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, ANNOUNCEMENT_ID, auditEntry, hubItem, JOB_ID, type MockHandler, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-35, TK-37: bề rộng, hàng tiêu đề và thẻ surface của trang quản trị (SPEC-6/R-28, 5.0.0). Bề rộng khối tính trên phần bên phải sidebar 220px (hay cả khung nhìn khi sidebar ẩn), tối đa 1440px; lề trong 16px hai bên (SRC-152#L45).
const shot = (name: string, width: number) => `test-results/ui/${name}-w${width}.png`;
const SIDEBAR = 220;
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
  await expect(surface).toHaveCSS('border-top-left-radius', '16px');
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
  test('SPEC-6/AC-132 Tài khoản: khối nội dung gồm lề 16px theo phần bên phải sidebar 220px ở 1280, 1660, 1662, 1920; ẩn sidebar ở 1920 rồi 1439, 1440, 1442; 375 thẻ 343px; "Tạo alias", "Tạo admin" cùng hàng tiêu đề sát mép phải; ô lọc và bảng trong một thẻ', async ({ page }) => {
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
    // Có sidebar: khối = phần bên phải sidebar (1060 ở 1280), thẻ 1028px cách mép sidebar 16px.
    const sidebarWidths: Array<[number, number, number, number]> = [
      // [bề rộng, khối, thẻ, thẻ cách mép sidebar]
      [1280, 1060, 1028, 16],
      [1660, 1440, 1408, 16],
      [1662, 1440, 1408, 17],
      [1920, 1440, 1408, 146],
    ];
    for (const [width, block, cardWidth, fromSidebar] of sidebarWidths) {
      await page.setViewportSize({ width, height: 900 });
      const { shell, surface } = await expectShellMetrics(page, true);
      expect(Math.round(shell.width)).toBe(block);
      expect(Math.round(surface.width)).toBe(cardWidth);
      expect(Math.round(surface.x - SIDEBAR)).toBe(fromSidebar);
      if (width === 1660) expect(Math.round(width - (surface.x + surface.width))).toBe(16);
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

// PLAN-7/TK-39: ngưỡng bố cục 768px và bảng cuộn ngang trong thẻ ở 768 tới dưới 1000px (SPEC-6/R-28, ASM-35, R-06).
const MENU_COUNT = 7;
const LONG = (kind: string) => `${kind.padEnd(67, 'x')}@example.test`; // đúng 80 ký tự, không dấu cách

async function pageScrolls(page: Page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, innerWidth: window.innerWidth }));
}
async function expectNoPageScroll(page: Page, width: number) {
  const m = await pageScrolls(page);
  expect(m.scrollWidth, 'bề rộng cuộn của trang').toBeLessThanOrEqual(width);
  expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
}

// Thẻ chứa bảng (hay danh sách) cuộn ngang: đo thẻ, bảng, bề rộng cuộn, rồi kéo hết cỡ và đo nội dung dịch chuyển.
async function dragCardToEnd(page: Page, scroller: Locator, table: Locator, opts: { cardWidth: number; minTable: number; viewport: number }) {
  await expect(scroller).toBeVisible();
  const before = await box(scroller);
  expect(Math.round(before.width), 'bề rộng thẻ').toBe(opts.cardWidth);
  const tableBefore = await box(table);
  expect(tableBefore.width, 'bề rộng bảng').toBeGreaterThanOrEqual(opts.minTable);
  expect(tableBefore.width, 'bảng rộng hơn thẻ').toBeGreaterThan(before.width);
  const metrics = await scroller.evaluate((element) => ({ overflowX: getComputedStyle(element).overflowX, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
  expect(metrics.overflowX).toBe('auto');
  expect(metrics.scrollWidth, 'bề rộng cuộn của thẻ').toBeGreaterThan(opts.cardWidth);
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  await scroller.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  const tableAfter = await box(table);
  expect(tableAfter.x, 'kéo thẻ thì nội dung dịch chuyển').toBeLessThan(tableBefore.x - 100);
  await expectNoPageScroll(page, opts.viewport);
  return await box(scroller);
}

// Phần tử nằm trọn trong thẻ (sau khi kéo hết cỡ) và bấm được: không bị cắt, không bị che.
async function expectInsideAndClickable(element: Locator, cardBox: { x: number; width: number }, clickable = true, leftEdge = true) {
  const b = await box(element);
  if (leftEdge) expect(b.x, 'mép trái trong thẻ').toBeGreaterThanOrEqual(cardBox.x - 1);
  expect(b.x + b.width, 'mép phải trong thẻ').toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
  // Bấm được: điểm giữa nút trúng chính nút (không bị thẻ cắt hay phần tử khác che). Không dùng click thử vì Playwright cuộn thẻ và làm lệch phép đo các nút sau.
  if (clickable) expect(await element.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit === node || node.contains(hit);
  })).toBe(true);
}

// Chữ các cột không đè lên nhau: ô liền kề không chồng ngang và chữ không tràn khỏi ô của nó.
async function expectCellsApart(table: Locator) {
  const problems = await table.evaluate((element) => {
    const found: string[] = [];
    for (const row of Array.from(element.querySelectorAll('tr'))) {
      const cells = Array.from(row.querySelectorAll(':scope > td, :scope > th')) as HTMLElement[];
      cells.forEach((cell, index) => {
        if (cell.scrollWidth > cell.clientWidth + 1) found.push(`ô ${index} tràn: ${cell.scrollWidth} > ${cell.clientWidth}`);
        const next = cells[index + 1];
        if (next !== undefined && cell.getBoundingClientRect().right > next.getBoundingClientRect().left + 0.5) found.push(`ô ${index} đè ô ${index + 1}`);
      });
    }
    return found;
  });
  expect(problems).toEqual([]);
}

// Nhãn nút và tiêu đề cột không xuống dòng (768 tới dưới 1000px).
async function expectNoWrapLabels(table: Locator) {
  const bad = await table.evaluate((element) =>
    Array.from(element.querySelectorAll('th, button:not(.account-address-link)')).filter((node) => getComputedStyle(node).whiteSpace !== 'nowrap').map((node) => node.textContent),
  );
  expect(bad).toEqual([]);
}

const cardOf = (page: Page, inner: Locator) => page.locator('.admin-card', { has: inner });
const accountRows = (): { items: ReturnType<typeof account>[]; total: number } => ({
  items: [
    account(1, { id: 'a1', address: LONG('lan'), display_name: 'Lan', state: 'setup_incomplete' }),
    account(2, { id: 'a2', address: LONG('mai'), display_name: 'Mai', state: 'enabled' }),
  ],
  total: 2,
});

test.describe('ngưỡng 768px và bảng cuộn ngang trong thẻ', () => {
  test('SPEC-6/AC-143 Tài khoản ở 768 (bố cục 1280, bảng cuộn trong thẻ) rồi 767 (bố cục 375, thẻ xếp dọc); trang không cuộn ngang', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
    });
    await page.goto('/admin/accounts');
    const table = page.getByRole('table', { name: 'Tài khoản' });
    await expect(table).toBeVisible();
    await expect(page.getByRole('button', { name: '☰' })).toBeVisible();
    await expect(page.locator('.app-shell-switcher')).toBeVisible();
    expect((await box(page.locator('.app-shell-menu'))).width).toBe(SIDEBAR);
    await expect(page.locator('.app-shell-menu a')).toHaveCount(MENU_COUNT);
    await expect(table.getByRole('columnheader')).toHaveCount(6);
    await expect(page.locator('.app-bottom-nav')).toBeHidden();
    await expect(page.locator('.view-row')).toBeHidden();
    await expectNoPageScroll(page, 768);
    const card = cardOf(page, table).first();
    const cardBox = await box(card);
    expect(Math.round(cardBox.width)).toBe(516);
    const tableBox = await box(table);
    expect(tableBox.width).toBeGreaterThanOrEqual(880);
    expect(tableBox.width).toBeGreaterThan(cardBox.width);
    await page.screenshot({ path: shot('SPEC-6-AC-143', 768) });

    await page.setViewportSize({ width: 767, height: 900 });
    await page.reload();
    await expect(table).toBeVisible();
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.locator('.app-shell-menu')).toBeHidden();
    await expect(page.locator('.app-shell-switcher')).toBeHidden();
    expect((await box(page.locator('.app-bottom-nav'))).height).toBe(60);
    await expect(page.locator('.app-bottom-nav .app-nav-item')).toHaveCount(4);
    await expect(page.locator('.view-row a')).toHaveCount(MENU_COUNT);
    const displays = await table.locator('tbody tr').evaluateAll((rows) => rows.map((row) => getComputedStyle(row).display));
    expect(displays).toEqual(['block', 'block', 'block']);
    await expectNoPageScroll(page, 767);
    await page.screenshot({ path: shot('SPEC-6-AC-143', 767) });
  });

  test('SPEC-6/AC-144 Hub ở 1024 và 1279 (bảng bốn cột vừa thẻ, thẻ không cuộn ngang) rồi 767 (mỗi hub một thẻ bốn trường)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1), hubItem(2, { state: 'disabled' }), hubItem(3)] }) });
    await page.goto('/admin/hubs');
    const table = page.getByRole('table', { name: 'Hub' });
    await expect(table).toBeVisible();
    for (const width of [1024, 1279]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator('.app-shell-menu')).toBeVisible();
      expect((await box(page.locator('.app-shell-menu'))).width).toBe(SIDEBAR);
      await expect(table.getByRole('columnheader')).toHaveCount(4);
      await expect(page.locator('.app-bottom-nav')).toBeHidden();
      const card = cardOf(page, table).first();
      const m = await card.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
      expect(m.scrollWidth, `thẻ hub không cuộn ngang ở ${width}`).toBe(m.clientWidth);
      const [c, t] = [await box(card), await box(table)];
      expect(t.x + t.width).toBeLessThanOrEqual(c.x + c.width);
      await expectCellsApart(table);
      await expectNoPageScroll(page, width);
      await page.screenshot({ path: shot('SPEC-6-AC-144', width) });
    }
    await page.setViewportSize({ width: 767, height: 900 });
    await page.reload();
    await expect(table).toBeVisible();
    await expect(page.locator('.app-shell-menu')).toBeHidden();
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await expect(page.locator('.view-row')).toBeVisible();
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(3);
    expect(await rows.evaluateAll((all) => all.map((row) => getComputedStyle(row).display))).toEqual(['block', 'block', 'block']);
    await expect(rows.first().locator('td')).toHaveCount(4);
    await expectNoPageScroll(page, 767);
  });

  test('SPEC-6/AC-156 tên hiển thị 80 ký tự: thanh trên một hàng ở 768 và 1279, các mục nằm trong khung nhìn và không đè nhau', async ({ page }) => {
    await mockAdmin(page, { displayName: 'N'.repeat(80) });
    const normal = await (async () => {
      const other = await page.context().newPage();
      await other.setViewportSize({ width: 768, height: 900 });
      await mockAdmin(other, { displayName: 'An' });
      await other.goto('/admin/accounts');
      await expect(other.locator('header.session-bar')).toBeVisible();
      const height = (await box(other.locator('header.session-bar'))).height;
      await other.close();
      return height;
    })();
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin/accounts');
    const bar = page.locator('header.session-bar');
    await expect(bar).toBeVisible();
    for (const width of [768, 1279]) {
      await page.setViewportSize({ width, height: 900 });
      const barBox = await box(bar);
      expect(barBox.height, `thanh trên một hàng ở ${width}`).toBe(normal);
      const parts = [
        page.getByRole('button', { name: '☰' }),
        page.locator('a.session-bar-brand'),
        ...(await page.locator('.app-shell-switcher .app-nav-item').all()),
        page.getByRole('button', { name: 'Chế độ sáng/tối' }),
        page.locator('[data-session-part="menu"]'),
      ];
      expect(parts).toHaveLength(8);
      const boxes = [];
      for (const part of parts) {
        const b = await box(part);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
        expect(b.y).toBeGreaterThanOrEqual(barBox.y - 1);
        expect(b.y + b.height).toBeLessThanOrEqual(barBox.y + barBox.height + 1);
        boxes.push(b);
      }
      boxes.sort((a, b) => a.x - b.x);
      for (let i = 1; i < boxes.length; i += 1) expect(boxes[i - 1]!.x + boxes[i - 1]!.width).toBeLessThanOrEqual(boxes[i]!.x + 0.5);
      await expectNoPageScroll(page, width);
      await page.screenshot({ path: shot('SPEC-6-AC-156', width) });
    }
  });

  test('SPEC-6/AC-161 Tài khoản ở 768, địa chỉ 80 ký tự: bảng >= 880px trong thẻ 516px, kéo thẻ thì nội dung dịch chuyển, nút nằm trong thẻ và bấm được, trang không cuộn', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, { accounts: accountRows });
    await page.goto('/admin/accounts');
    const table = page.getByRole('table', { name: 'Tài khoản' });
    await expect(table).toBeVisible();
    await expect(page.locator('.app-shell-menu')).toBeVisible();
    const scroller = cardOf(page, table).first();
    const cardBox = await dragCardToEnd(page, scroller, table, { cardWidth: 516, minTable: 880, viewport: 768 });
    await expectNoWrapLabels(table);
    // Dòng setup incomplete: "Xem bước", "Đặt lại mật khẩu", "Xóa", "Cấp vai trò admin"; dòng đang bật: thêm "Tắt login" (Xem bước và Tắt login không cùng dòng, xem báo cáo).
    const lan = table.locator('tbody tr').first();
    const mai = table.locator('tbody tr').nth(1);
    for (const name of ['Xem bước', 'Đặt lại mật khẩu', 'Xóa', 'Cấp vai trò admin']) await expectInsideAndClickable(lan.getByRole('button', { name, exact: true }), cardBox);
    for (const name of ['Đặt lại mật khẩu', 'Tắt login', 'Xóa', 'Cấp vai trò admin']) await expectInsideAndClickable(mai.getByRole('button', { name, exact: true }), cardBox);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-161', 768) });
  });

  test('SPEC-6/AC-162 Hub ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, mọi nút ở cột Thao tác trong thẻ và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      hubs: () => ({ items: [hubItem(1, { address: LONG('hub-bat'), load_google: 30, capacity: 30 }), hubItem(2, { address: LONG('hub-tat'), state: 'disabled' })] }),
    });
    await page.goto('/admin/hubs');
    const table = page.getByRole('table', { name: 'Hub' });
    await expect(table).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, table).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    const rows = table.locator('tbody tr');
    for (const [row, names] of [[rows.nth(0), ['Tắt hub', 'Sửa sức chứa']], [rows.nth(1), ['Bật hub', 'Sửa sức chứa']]] as const) {
      for (const name of names) await expectInsideAndClickable(row.getByRole('button', { name, exact: true }), cardBox);
      // Mọi nút ở cột Thao tác (kể cả nút thêm sau này) đều nằm trong thẻ.
      for (const button of await row.locator('td:last-child button').all()) await expectInsideAndClickable(button, cardBox);
    }
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-162', 768) });
  });

  test('SPEC-6/AC-163 Audit ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, cột cuối trong thẻ, cột không đè nhau', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, { audit: () => [auditEntry(1, { actor: LONG('quan-tri'), target: LONG('muc-tieu') })] });
    await page.goto('/admin/audit');
    const table = page.getByRole('table', { name: 'Nhật ký audit' });
    await expect(table).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, table).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.locator('tbody tr').first().locator('td').last(), cardBox, false);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-163', 768) });
  });

  test('SPEC-6/AC-164 Đối soát ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, "Đánh dấu đã xem" trong thẻ và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      v3: {
        reconciliation: () => ({
          status: 200,
          body: {
            run_id: 'r1',
            started_at: new Date(Date.now() - 3_600_000).toISOString(),
            trigger: 'daily',
            hubs: [{ hub_id: 'h1', address: 'hub-1@example.test', items: [{ id: 'i1', kind: 'google_only', address: LONG('chenh'), app_value: null, google_value: 'hub-1@example.test', acknowledged_at: null }] }],
          },
        }),
      },
    });
    await page.goto('/admin/reconciliation');
    const table = page.locator('.reconciliation-table');
    await expect(table).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, table).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.getByRole('button', { name: 'Đánh dấu đã xem' }), cardBox);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-164', 768) });
  });

  test('SPEC-6/AC-165 Kiểm delegation ở 768: bảng kết quả >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, cột Giải thích trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      v3: { delegation: () => ({ status: 200, body: { results: [{ subject: LONG('doi-tuong'), scope: 'gmail.modify', ok: false, explanation: 'Thiếu scope. '.repeat(24).slice(0, 300) }] } }) },
    });
    await page.goto('/admin/hubs');
    await page.getByRole('button', { name: 'Kiểm delegation' }).click();
    const table = page.getByRole('region', { name: 'Kiểm delegation' }).locator('table');
    await expect(table).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, page.locator('table')).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.locator('tbody tr').first().locator('td').last(), cardBox, false);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-165', 768) });
  });

  const upgradePreview: MockHandler = ({ body }) => ({ status: 200, body: { items: (body.addresses as string[]).map((address) => ({ address, action: 'already_group' })) } });

  test('SPEC-6/AC-166 xem trước Nâng cấp alias ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, "Hoàn tác" trong thẻ và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, { v3: { upgradePreview } });
    await page.goto('/admin/upgrades');
    await page.getByRole('textbox', { name: 'Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ)' }).fill(LONG('nang-cap'));
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const table = page.locator('.upgrades-table');
    await expect(table).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, table).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.getByRole('button', { name: 'Hoàn tác' }), cardBox);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-166', 768) });
  });

  test('SPEC-6/AC-167 bảng lỗi theo alias của Thông báo ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, cột "Lỗi" trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      v3: {
        announce: ({ body }) => (body.confirm === true ? { status: 202, body: { announcement_id: ANNOUNCEMENT_ID } } : { status: 200, body: { n: 12, prompt: 'Gửi Nghỉ lễ tới 12 alias?' } }),
        announcement: () => ({
          status: 200,
          body: { recipient_count: 12, sent_count: 11, failures: [{ account_id: 'f1', address: LONG('loi'), error_text: 'Hộp thư đầy. '.repeat(24).slice(0, 300) }] },
        }),
      },
    });
    await page.goto('/admin/announcements');
    await page.getByRole('textbox', { name: 'Tiêu đề' }).fill('Nghỉ lễ');
    await page.getByRole('textbox', { name: 'Nội dung' }).fill('Văn phòng nghỉ ngày 2/9.');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận gửi' }).click();
    const table = page.locator('.announcements-table');
    await expect(table).toBeVisible({ timeout: 10_000 });
    const cardBox = await dragCardToEnd(page, cardOf(page, table).first(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.locator('tbody tr').first().locator('td').last(), cardBox, false);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-167', 768) });
  });

  test('SPEC-6/AC-168 kết quả chạy Nâng cấp alias ở 768: bảng >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, "Hoàn tác" trong thẻ và bấm được', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      v3: {
        upgradePreview: ({ body }) => ({ status: 200, body: { items: (body.addresses as string[]).map((address) => ({ address, action: 'upgrade' })) } }),
        upgradeStart: () => ({ status: 202, body: { job_id: JOB_ID } }),
        job: () => ({
          status: 200,
          body: { kind: 'upgrade', status: 'done', items: [{ account_id: 'id-a1', result: 'done', error: null, downtime_ms: 1200, uncopied: [] }] },
        }),
      },
    });
    await page.goto('/admin/upgrades');
    await page.getByRole('textbox', { name: 'Địa chỉ cần nâng cấp (mỗi dòng một địa chỉ)' }).fill(LONG('nang-cap'));
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByRole('button', { name: 'Chạy nâng cấp' }).click();
    await expect(page.getByText('Đã nâng cấp')).toBeVisible();
    const table = page.locator('.upgrades-table').last();
    await expect(table.getByText('Không nhận thư: 2 giây')).toBeVisible();
    const cardBox = await dragCardToEnd(page, cardOf(page, table).last(), table, { cardWidth: 516, minTable: 640, viewport: 768 });
    await expectNoWrapLabels(table);
    await expectInsideAndClickable(table.getByRole('button', { name: 'Hoàn tác' }), cardBox);
    await expectCellsApart(table);
    await page.screenshot({ path: shot('SPEC-6-AC-168', 768) });
  });

  test('SPEC-6/AC-169 danh sách bước chuyển đổi ở 768: danh sách >= 640px trong thẻ 516px, kéo thẻ thì dịch chuyển, bước cuối trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await mockAdmin(page, {
      v3: {
        conversionPreview: () => ({
          status: 200,
          body: {
            ok: false,
            steps: [
              { step: 'copy', from: LONG('nhan-vien'), to: 'nv1.alias@example.test', items: ['mail'] },
              { step: 'ready_checks', address: LONG('nhan-vien'), error: 'Lỗi bước cuối. '.repeat(20).slice(0, 300) },
            ],
          },
        }),
      },
    });
    await page.route('**/api/admin/hubs/selectable', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ id: 'hub-1', address: 'hub-1@example.test', load: 3, capacity: 30 }], default_hub_id: 'hub-1' }) }),
    );
    await page.goto('/admin/conversions');
    await page.getByLabel('Địa chỉ nhân viên').fill(LONG('nhan-vien'));
    await page.getByLabel('Hub đích').selectOption('hub-1');
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const list = page.getByRole('list', { name: 'Xem trước' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    const cardBox = await dragCardToEnd(page, cardOf(page, list).first(), list, { cardWidth: 516, minTable: 640, viewport: 768 });
    // Mục dài hơn thẻ nên mép trái nằm ngoài khi kéo hết cỡ; chỉ mép phải (cuối dòng kết quả) phải trong thẻ.
    await expectInsideAndClickable(list.getByRole('listitem').last(), cardBox, false, false);
    await page.screenshot({ path: shot('SPEC-6-AC-169', 768) });
  });

  test('SPEC-6/AC-170 Tài khoản ở 999 (thẻ 747px, cuộn ngang), 1000 (thẻ 748px) và 1280 (thẻ 1028px): từ 1000px bảng vừa thẻ, không cuộn ngang, mọi nút trong thẻ', async ({ page }) => {
    await page.setViewportSize({ width: 999, height: 900 });
    await mockAdmin(page, { accounts: accountRows });
    await page.goto('/admin/accounts');
    const table = page.getByRole('table', { name: 'Tài khoản' });
    await expect(table).toBeVisible();
    const scroller = cardOf(page, table).first();
    const cardBox = await dragCardToEnd(page, scroller, table, { cardWidth: 747, minTable: 880, viewport: 999 });
    for (const button of await table.locator('.account-actions button').all()) await expectInsideAndClickable(button, cardBox);
    await page.screenshot({ path: shot('SPEC-6-AC-170', 999) });

    for (const [width, cardWidth] of [[1000, 748], [1280, 1028]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await expect(table).toBeVisible();
      await scroller.evaluate((element) => {
        element.scrollLeft = 0;
      });
      const c = await box(scroller);
      expect(Math.round(c.width)).toBe(cardWidth);
      const m = await scroller.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
      expect(m.scrollWidth, `thẻ không cuộn ngang ở ${width}`).toBe(m.clientWidth);
      await expect(table.getByRole('columnheader')).toHaveCount(6);
      const t = await box(table);
      expect(t.x).toBeGreaterThanOrEqual(c.x);
      expect(t.x + t.width).toBeLessThanOrEqual(c.x + c.width);
      for (const button of await table.locator('.account-actions button').all()) await expectInsideAndClickable(button, c);
      for (const link of await table.locator('.account-address-link').all()) {
        await expectInsideAndClickable(link, c, false);
        const cell = await link.evaluate((element) => ({ own: element.getBoundingClientRect().right, cell: element.closest('td')!.getBoundingClientRect().right }));
        expect(cell.own).toBeLessThanOrEqual(cell.cell + 1);
      }
      await expect(table.locator('.account-actions').first()).toHaveCSS('flex-wrap', 'wrap');
      await expectCellsApart(table);
      await expectNoPageScroll(page, width);
      if (width === 1000) {
        // Ở 1000 địa chỉ dài không đủ chỗ trên một dòng nên xuống dòng trong ô.
        const link = table.locator('.account-address-link').first();
        expect((await box(link)).height).toBeGreaterThan(30);
      }
      await page.screenshot({ path: shot('SPEC-6-AC-170', width) });
    }
  });
});
