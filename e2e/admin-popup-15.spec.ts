import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, ANNOUNCEMENT_ID, auditEntry, hubItem, mockAdmin, type AdminMockOptions } from './support/admin-mock';

// PLAN-7/TK-42: popup, hộp thoại và form tạo của bảy trang quản trị theo design system 1.5 hướng B (SPEC-6/R-04, R-28 5.0.0; SRC-158#L56..L59). Mỗi test chạy ở w1280 và w375.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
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

const INPUTS = 'input:not([type="checkbox"]):not([type="radio"]), select, textarea';
const primaryRadii = (scope: Locator | Page) => radii(scope, '.ui-button[data-variant="primary"]');

test.describe('popup và form tạo 1.5 hướng B', () => {
  test('SPEC-6/AC-135 bảy trang và mỗi popup: nút phụ và ô nhập 10px, nút chính 999px, thẻ surface 16px, huy hiệu 999px', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    let checked = 0;
    const secondary = (scope: Locator | Page) => radii(scope, 'button:not(.account-address-link):not([data-variant="primary"])');
    for (const name of Object.keys(adminPages)) {
      await openPage(page, name);
      const content = page.locator('.admin-shell');
      checked += expectRadius(await secondary(content), '10px', `nút phụ ở ${name}`);
      const inputs = await radii(content, INPUTS);
      if (inputs.length) checked += expectRadius(inputs, '10px', `ô nhập ở ${name}`);
      const primary = await primaryRadii(content);
      if (primary.length) checked += expectRadius(primary, '999px', `nút chính ở ${name}`);
      checked += expectRadius(await radii(content, CARDS), '16px', `thẻ ở ${name}`);
      if (name === 'accounts' || name === 'hubs') checked += expectRadius(await radii(content, BADGES), '999px', `huy hiệu ở ${name}`);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-135-${name}`), fullPage: true });
    }
    for (const name of Object.keys(popups)) {
      const dialog = await openPopup(page, name);
      checked += expectRadius(await secondary(dialog), '10px', `nút phụ trong popup ${name}`);
      const inputs = await radii(dialog, INPUTS);
      if (inputs.length) checked += expectRadius(inputs, '10px', `ô nhập trong popup ${name}`);
      const primary = await primaryRadii(dialog);
      if (primary.length) checked += expectRadius(primary, '999px', `nút chính trong popup ${name}`);
      checked += expectRadius(await radii(page, '[role="dialog"]'), '16px', `popup ${name}`);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-135-popup-${name.replaceAll(' ', '-')}`) });
    }
    expect(checked).toBeGreaterThan(50);
    await checkAxe(page, 'SPEC-6-AC-135');
  });

  test('SPEC-6/AC-135 ô nhập trong popup tạo alias, tạo admin và đặt lại mật khẩu cao 42px (SRC-158#L57)', async ({ page }) => {
    for (const name of ['tạo alias', 'tạo admin', 'đặt lại mật khẩu']) {
      const dialog = await openPopup(page, name);
      const heights = await dialog.locator(INPUTS).evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
      expect(heights.length, `không thấy ô nhập ở popup ${name}`).toBeGreaterThan(0);
      for (const height of heights) expect(height, `popup ${name}`).toBe(42);
    }
  });

  // 'system' = Theo hệ thống trên máy tối: emulateMedia dark và không đặt lựa chọn đã lưu.
  for (const mode of ['light', 'dark', 'system'] as const) {
    test(`SPEC-6/AC-157 chế độ ${{ light: 'sáng', dark: 'tối', system: 'Theo hệ thống, máy tối' }[mode]}: bóng thẻ, popup và nút chính`, async ({ page }) => {
      const shadows = {
        light: { card: 'rgba(80, 50, 20, 0.08) 0px 2px 10px 0px', popup: 'rgba(80, 50, 20, 0.18) 0px 14px 40px 0px', primary: 'rgba(150, 80, 40, 0.18) 0px 3px 10px 0px' },
        dark: { card: 'rgba(0, 0, 0, 0.35) 0px 2px 10px 0px', popup: 'rgba(0, 0, 0, 0.55) 0px 14px 40px 0px', primary: 'none' },
      }[mode === 'light' ? 'light' : 'dark'];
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
      let checkedPrimary = 0;
      for (const name of Object.keys(popups)) {
        const dialog = await openPopup(page, name);
        for (const [text, shadow] of await shadowsOf(page, '[role="dialog"]')) expect(shadow, `popup ${name} "${text}"`).toBe(shadows.popup);
        if (mode !== 'light') for (const [text, shadow] of await shadowsOf(dialog, '.ui-button[data-variant="primary"]:enabled')) expect(shadow, `nút chính "${text}" trong popup ${name}`).toBe('none');
        checkedPrimary += await dialog.locator('.ui-button[data-variant="primary"]:enabled').count();
      }
      expect(checkedPrimary).toBeGreaterThan(0);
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

  test('SPEC-6/AC-160 mỗi popup: giữa màn hình trên lớp phủ, nền surface (sáng #ffffff, tối #232019), bo 16px; nút phụ và ô 10px, nút chính 999px; lớp phủ kín khung nhìn; không vượt khung nhìn', async ({ page }) => {
    const { width, height } = page.viewportSize()!;
    for (const [mode, background] of [['dark', 'rgb(35, 32, 25)'], ['light', 'rgb(255, 255, 255)']] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await prefs(page, { theme: mode });
      for (const name of Object.keys(popups)) {
        const dialog = await openPopup(page, name);
        const style = await dialog.evaluate((element) => { const css = getComputedStyle(element); return [css.backgroundColor, css.borderTopLeftRadius]; });
        expect.soft(style, `popup ${name} chế độ ${mode}`).toEqual([background, '16px']);
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await prefs(page, { theme: 'light' });
    for (const name of Object.keys(popups)) {
      const dialog = await openPopup(page, name);
      expectRadius(await radii(dialog, 'button:not([data-variant="primary"])'), '10px', `nút phụ trong popup ${name}`);
      const inputs = await radii(dialog, INPUTS);
      if (inputs.length) expectRadius(inputs, '10px', `ô nhập trong popup ${name}`);
      const primary = await primaryRadii(dialog);
      if (primary.length) expectRadius(primary, '999px', `nút chính trong popup ${name}`);
      const box = (await dialog.boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - width / 2), `popup ${name} giữa theo chiều ngang`).toBeLessThanOrEqual(2);
      expect(Math.abs(box.y + box.height / 2 - height / 2), `popup ${name} giữa theo chiều dọc`).toBeLessThanOrEqual(2);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      await expectOverlayCoversBars(page);
      await noHorizontalScroll(page);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-160-${name.replaceAll(' ', '-')}`) });
    }
    await checkAxe(page, 'SPEC-6-AC-160');
  });

  test('SPEC-6/AC-160 nút phụ trong popup nền surface-muted bo 10px', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const dialog = await openPopup(page, 'tạo alias');
    const cancel = dialog.getByRole('button', { name: 'Hủy' });
    await expect(cancel).toHaveCSS('background-color', 'rgb(246, 239, 231)');
    await expect(cancel).toHaveCSS('border-top-left-radius', '10px');
  });
});
