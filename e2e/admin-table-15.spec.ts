import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { account, ANNOUNCEMENT_ID, auditEntry, hubItem, mockAdmin, type AdminMockOptions } from './support/admin-mock';

// PLAN-7/TK-41: bảng, huy hiệu, nút và ô nhập của trang quản trị theo design system 1.5 (SPEC-6 5.0.0, R-28, R-03, R-09; SRC-158#L46, L57, L61, L62, L63).
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MUTED_BG = 'rgb(246, 239, 231)'; // #f6efe7
const MUTED_TEXT = 'rgb(107, 98, 90)'; // #6b625a
const BORDER = 'rgb(234, 223, 211)'; // #eadfd3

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


const toRgb = (value: string) => value.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
const luminance = (value: string) => {
  const [r, g, b] = toRgb(value).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
const SECONDARY = '.admin-shell .ui-button[data-variant="secondary"]:enabled:not(.dialog-confirm):not(.hub-dialog-confirm):not(.conversions-delete-old)';

test.describe('bảng, huy hiệu, nút, ô nhập 1.5', () => {
  test('SPEC-6/AC-159 mỗi trang có bảng: nút phụ nền #f6efe7 bo 10px; tiêu đề cột nền #f6efe7 chữ 12 đậm không in hoa; hàng tối thiểu 56px; hover đổi nền; sidebar 220px; ở 375 mỗi bản ghi là một thẻ', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    for (const name of ['accounts', 'hubs', 'upgrades', 'reconciliation', 'audit', 'announcements'] as const) {
      await openPage(page, name);
      const headers = await page.locator('.admin-shell th').evaluateAll((elements) => elements.map((element) => { const style = getComputedStyle(element); return [style.backgroundColor, style.fontSize, style.fontWeight, style.textTransform]; }));
      expect(headers.length, `không thấy tiêu đề cột ở ${name}`).toBeGreaterThan(0);
      for (const header of headers) expect(header, `tiêu đề cột ở ${name}`).toEqual([MUTED_BG, '12px', '700', 'none']);
      await page.mouse.move(1, 1);
      await expect
        .poll(() => page.locator(SECONDARY).evaluateAll((elements, muted) => elements.map((element) => { const s = getComputedStyle(element); return [element.textContent?.trim(), s.backgroundColor, s.borderTopLeftRadius]; }).filter(([, background, radius]) => background !== muted || radius !== '10px'), MUTED_BG), { message: `nút phụ ở ${name}` })
        .toEqual([]);
      expect(await page.locator(SECONDARY).count(), `có nút phụ ở ${name}`).toBeGreaterThan(0);
      if (!narrow(page)) {
        const rows = await page.locator('.admin-shell tbody tr').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
        for (const height of rows) expect(height, `hàng bảng ở ${name}`).toBeGreaterThanOrEqual(56);
      }
      // Hover dòng: nền khác nền thường và khác #f6efe7.
      if (!narrow(page)) {
        const row = page.locator('.admin-shell tbody tr').first();
        const normal = await row.evaluate((element) => getComputedStyle(element).backgroundColor);
        await row.hover();
        await expect.poll(() => row.evaluate((element) => getComputedStyle(element).backgroundColor), { message: `hover ở ${name}` }).not.toBe(normal);
        expect(await row.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(MUTED_BG);
      }
    }
    await openPage(page, 'accounts');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-159-accounts'), fullPage: true });
    if (!narrow(page)) {
      const cell = page.locator('.accounts-table tbody tr', { hasText: LONG_ADDRESS }).locator('td').first();
      const metrics = await cell.evaluate((element) => ({ rowHeight: element.parentElement!.getBoundingClientRect().height, clipped: element.scrollWidth > element.clientWidth, overflowY: element.scrollHeight > element.clientHeight }));
      expect(metrics.rowHeight).toBeGreaterThan(56);
      expect(metrics.clipped).toBe(false);
      expect(metrics.overflowY).toBe(false);
      await expect(page.locator('.app-shell-rail')).toHaveCount(0);
      expect((await page.locator('.app-shell-menu').boundingBox())!.width).toBe(220);
      expect(await page.locator('.app-shell').evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ')[0])).toBe('220px');
      for (const element of await page.locator('.app-shell > *').all()) expect([72, 256]).not.toContain(Math.round((await element.boundingBox())?.width ?? 0));
      // Nút chính 38px, nút nhỏ ở cột Thao tác 34px, ô nhập bộ lọc 42px.
      expect((await page.getByRole('button', { name: 'Tạo alias' }).boundingBox())!.height).toBe(38);
      for (const button of await page.locator('.accounts-table tbody .ui-button').all()) expect((await button.boundingBox())!.height).toBe(34);
      for (const input of await page.locator('.accounts-filter input').all()) expect((await input.boundingBox())!.height).toBe(42);
    } else {
      await expect(page.locator('.app-shell-menu')).toBeHidden();
      await expect(page.locator('.floating-action')).toHaveCount(0);
      const cards = await page.locator('.accounts-table tbody tr').evaluateAll((elements) => elements.map((element) => [getComputedStyle(element).display, getComputedStyle(element).borderTopWidth]));
      expect(cards).toEqual([['block', '1px'], ['block', '1px'], ['block', '1px']]);
    }
    await checkAxe(page, 'SPEC-6-AC-159');
  });

  test('SPEC-6/AC-159 ô nhập cao 42px ở bộ lọc, ô địa chỉ hub, trang Nâng cấp, Chuyển nhân viên, Thông báo', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    const heights = async (selector: string) => page.locator(selector).evaluateAll((elements) => elements.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getBoundingClientRect().height));
    await openPage(page, 'audit');
    expect(await heights('.audit-filter input')).not.toEqual([]);
    for (const h of await heights('.audit-filter input')) expect(h).toBe(42);
    await openPage(page, 'hubs');
    for (const h of await heights('.hubs-add input')) expect(h).toBe(42);
    await openPage(page, 'conversions');
    const conv = await heights('.conversions-form input, .conversions-form select');
    expect(conv.length).toBeGreaterThan(0);
    for (const h of conv) expect(h).toBe(42);
    await openPage(page, 'upgrades');
    expect(await upgradesBox(page).evaluate((e) => getComputedStyle(e).borderTopLeftRadius)).toBe('10px');
    await openPage(page, 'announcements');
    await page.getByRole('button', { name: 'Soạn thông báo mới' }).click();
    const title = page.getByRole('textbox', { name: 'Tiêu đề' });
    expect((await title.boundingBox())!.height).toBe(42);
  });

  test('SPEC-6/AC-08 ở 1280: "Đang bật" nền #f6efe7 chữ #6b625a chấm 6px, không #a84627; "Đang chờ dọn" nền #f9ebe8 chữ #8f2a1f; "Đã tắt" và "Thiết lập chưa xong" trung tính; hover dòng thì huy hiệu dòng khác viền 1px #eadfd3', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' }), account(4, { state: 'setup_incomplete' })], total: 4 }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('.account-state')).toHaveCount(4);
    const look = () =>
      page.locator('.account-state').evaluateAll((badges) =>
        badges.map((badge) => { const s = getComputedStyle(badge); const d = getComputedStyle(badge, '::before'); return [badge.textContent, s.color, s.backgroundColor, s.borderRadius, d.content, d.width, d.height, d.backgroundColor]; }),
      );
    expect(await look()).toEqual([
      ['Đang bật', MUTED_TEXT, MUTED_BG, '999px', '""', '6px', '6px', MUTED_TEXT],
      ['Đang chờ dọn', 'rgb(143, 42, 31)', 'rgb(249, 235, 232)', '999px', '""', '6px', '6px', 'rgb(143, 42, 31)'],
      ['Đã tắt', MUTED_TEXT, MUTED_BG, '999px', '""', '6px', '6px', MUTED_TEXT],
      ['Thiết lập chưa xong', MUTED_TEXT, MUTED_BG, '999px', '""', '6px', '6px', MUTED_TEXT],
    ]);
    const enabledRow = page.locator('tbody tr').nth(0);
    const normal = await enabledRow.evaluate((e) => getComputedStyle(e).backgroundColor);
    await enabledRow.hover();
    await expect.poll(() => enabledRow.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(normal);
    expect(await enabledRow.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(MUTED_BG);
    const other = enabledRow.locator('.account-state'); // PLAN/AC-08 ghi "dòng khác" mơ hồ: đo huy hiệu của dòng đang hover (hành vi 4.0.0 giữ nguyên)
    await expect(other).toHaveCSS('border-top-width', '1px');
    await expect(other).toHaveCSS('border-top-color', BORDER);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-08') });
    await checkAxe(page, 'SPEC-6-AC-08');
  });

  test('SPEC-6/AC-29 ở 1280: huy hiệu hub "Đang bật" nền #f6efe7 chữ #6b625a, "Đã tắt" chữ #6b625a', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page, { hubs: () => ({ items: [hubItem(1, { load_google: 10 }), hubItem(2, { state: 'disabled' })] }) });
    await page.goto('/admin/hubs');
    const badges = page.locator('.hub-badge');
    await expect(badges).toHaveText(['Đang bật', 'Đã tắt']);
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('color', MUTED_TEXT);
      await expect(badge).toHaveCSS('background-color', MUTED_BG);
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-29') });
    await checkAxe(page, 'SPEC-6-AC-29');
  });

  test('SPEC-6/AC-124 chế độ tối: "Đang bật" nền #2c2822 chữ #b0a69b; "Đang chờ dọn" nền #38221f chữ #e3aaa1; "Đã tắt" #b0a69b; nút chính #b9795a chữ #1c120d; tương phản >= 4.5', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await prefs(page, { theme: 'dark' });
    await mockAdmin(page, {
      accounts: () => ({ items: [account(1), account(2, { state: 'cleanup_pending' }), account(3, { state: 'disabled' })], total: 3 }),
      hubs: () => ({ items: [hubItem(1)] }),
    });
    await page.goto('/admin/accounts');
    await expect(page.locator('.account-state')).toHaveCount(3);
    const look = (selector: string) => page.locator(selector).evaluateAll((badges) => badges.map((b) => [b.textContent, getComputedStyle(b).color, getComputedStyle(b).backgroundColor]));
    const accounts = await look('.account-state');
    expect(accounts).toEqual([
      ['Đang bật', 'rgb(176, 166, 155)', 'rgb(44, 40, 34)'],
      ['Đang chờ dọn', 'rgb(227, 170, 161)', 'rgb(56, 34, 31)'],
      ['Đã tắt', 'rgb(176, 166, 155)', 'rgb(44, 40, 34)'],
    ]);
    const primary = page.getByRole('button', { name: 'Tạo alias' });
    await expect(primary).toHaveCSS('background-color', 'rgb(185, 121, 90)');
    await expect(primary).toHaveCSS('color', 'rgb(28, 18, 13)');
    for (const [, color, background] of accounts) expect(contrast(color!, background!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('rgb(28, 18, 13)', 'rgb(185, 121, 90)')).toBeGreaterThanOrEqual(4.5);
    await page.goto('/admin/hubs');
    await expect(page.locator('.hub-badge')).toHaveText('Đang bật');
    expect(await look('.hub-badge')).toEqual([['Đang bật', 'rgb(176, 166, 155)', 'rgb(44, 40, 34)']]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-124-badges') });
    await checkAxe(page, 'SPEC-6-AC-124');
  });
});
