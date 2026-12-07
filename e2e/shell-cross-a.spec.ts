import { expect, test, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { account, hubItem, mockAdmin } from './support/admin-mock';
import { mailboxRow, mockMailbox } from './support/mock-api';

// PLAN-6/TK-37: kiểm chéo giữa các ứng dụng (SPEC-5/R-04, R-22, SRC-151#L33): hàng chọn view của admin ở 375 và màu nhấn ở bốn ứng dụng ở 1280.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const ACCENT = 'rgb(168, 70, 39)';

const fixtureBody = (name: string) => (JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as { body: unknown }).body;
const fulfillFixture = (name: string) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureBody(name)) });
const session = (page: Page, role: 'alias' | 'admin') =>
  page.route('**/api/auth/session', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ address: role === 'admin' ? 'qt@example.test' : 'an@example.test', displayName: role === 'admin' ? 'Quản trị' : 'Nguyen An', role, mustChangePassword: false, resetNotices: [] }),
    }),
  );
const light = async (page: Page) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'vi', theme: 'light' })));
};

// Mọi chỗ trong trang đang dùng màu nhấn (chữ, nền, viền, vòng focus, bóng, ảnh nền, cả ::before và ::after), kèm điều kiện cho phép của SPEC-5/R-04:
// chấm và chữ đậm của thư chưa đọc, mục đang chọn, link, viền focus (dải gradient không dùng màu nhấn nên không nằm trong danh sách này).
const accentOutsideAllowed = (page: Page) =>
  page.evaluate((accent) => {
    const found: string[] = [];
    const props = ['color', 'backgroundColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'outlineColor', 'boxShadow', 'backgroundImage', 'fill', 'stroke'];
    const name = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().replace(/\s+/g, '.')}` : ''}`;
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(el, pseudo);
        if (pseudo !== null && (style.content === 'none' || style.content === 'normal')) continue;
        if (pseudo === null && el.getClientRects().length === 0) continue;
        for (const prop of props) {
          if (!(style as unknown as Record<string, string>)[prop]!.includes(accent)) continue;
          if (prop === 'outlineColor' && (style.outlineStyle === 'none' || style.outlineWidth === '0px')) continue;
          if (/^border.*Color$/.test(prop) && ['none', 'hidden'].includes(style[prop.replace('Color', 'Style') as 'borderTopStyle'])) continue;
          const unread = el.closest('.thread-row[data-unread="true"]');
          const allowed =
            // Chấm và chữ đậm của thư chưa đọc.
            (unread && pseudo === null && (el.matches('.thread-row-dot') ? prop === 'backgroundColor' : prop === 'color' && Number(style.fontWeight) >= 600)) ||
            // Mục đang chọn: vạch trái 3px của dòng đang mở, mục đang mở của menu.
            (prop === 'boxShadow' && el.matches('[data-selected="true"]')) ||
            (el.matches('[aria-current]') && prop !== 'backgroundColor') ||
            // Link: chữ của thẻ a (và phần tử bên trong) ngoài điều hướng (điều hướng chỉ được dùng màu nhấn khi đang chọn), nút kiểu link của admin (địa chỉ tài khoản), không có nền.
            (prop === 'color' && pseudo === null && style.backgroundColor === 'rgba(0, 0, 0, 0)' && ((el.closest('a[href]') !== null && el.closest('nav, [role="navigation"], .view-row, .app-bottom-nav') === null) || el.matches('button.account-address-link'))) ||
            // Viền focus: chỉ khi phần tử đang có focus bàn phím.
            (prop === 'outlineColor' && el.matches(':focus-visible'));
          if (!allowed) found.push(`${name(el)}${pseudo ?? ''} ${prop}: "${(el.textContent ?? '').trim().slice(0, 30)}"`);
        }
      }
    }
    return found;
  }, ACCENT);

// Không có màu xanh (lam hay lục trội, đủ bão hòa) ở phần tử, chấm ::before của nó và phần tử con.
const hasBlueOrGreen = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((badges) =>
    badges.flatMap((badge) =>
      [badge, ...Array.from(badge.querySelectorAll('*'))].flatMap((el) =>
        [null, '::before', '::after'].flatMap((pseudo) => {
          const style = getComputedStyle(el, pseudo);
          return ['color', 'backgroundColor', 'borderTopColor'].flatMap((prop) => {
            const [r = 0, g = 0, b = 0] = ((style as unknown as Record<string, string>)[prop]!.match(/[\d.]+/g) ?? []).map(Number);
            return Math.max(r, g, b) - Math.min(r, g, b) > 24 && Math.max(g, b) === Math.max(r, g, b) ? [`${prop} ${r},${g},${b}`] : [];
          });
        }),
      ),
    ),
  );

test.describe('kiểm chéo giữa các ứng dụng (PLAN-6/TK-37)', () => {
  test('SPEC-5/AC-124 admin ở /admin/accounts rộng 375: hàng chọn view cuộn ngang dưới thanh trên có bảy mục theo thứ tự SPEC-6/R-01, Tài khoản đang chọn; không nút tròn nổi, ngăn kéo hay ☰; bấm Hub mở trang Hub', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await light(page);
    await mockAdmin(page, { accounts: () => ({ items: [account(1)], total: 1 }), hubs: () => ({ items: [hubItem(1)] }) });
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toBeVisible();
    const row = page.locator('.view-row');
    await expect(row.locator('a')).toHaveText(MENU);
    await expect(row.getByRole('link', { name: 'Tài khoản', exact: true })).toHaveAttribute('aria-current', 'page');
    // Hàng nằm ngay dưới thanh trên (56px ở 375), cuộn ngang trong chính nó, trang không cuộn ngang.
    const bar = (await page.locator('header.session-bar').boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    expect(bar.height).toBe(56);
    expect(rowBox.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    expect(rowBox.y).toBeLessThan(bar.y + bar.height + 16);
    expect(await row.evaluate((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    // Không nút tròn nổi: không phần tử bấm được nào cố định trên màn hình ngoài thanh trên và thanh dưới; không ☰, không ngăn kéo.
    await expect(page.locator('.floating-action')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const floating = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a, button, [role="button"]'))
        .filter((el) => getComputedStyle(el).position === 'fixed' && !el.closest('header, .app-bottom-nav'))
        .map((el) => `${el.tagName} ${(el.textContent ?? '').trim()}`),
    );
    expect(floating).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-124') });
    await row.getByRole('link', { name: 'Hub', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/hubs$/);
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
  });

  test('SPEC-5/AC-133 rộng 1280, Sáng: ở Hộp thư, Lịch, Drive rồi Quản trị #a84627 chỉ ở chấm và chữ đậm thư chưa đọc, mục đang chọn, link, viền focus; huy hiệu "Đang bật" nền #f6efe7 chữ #6b625a kèm chữ, không #a84627, không màu xanh', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await light(page);

    // Phiên alias.
    await mockMailbox(page, { inbox: [mailboxRow('T1', 'Thư chưa đọc', true), mailboxRow('T2', 'Thư đã đọc', false)] });
    await page.route('**/api/drive/usage', fulfillFixture('drive-usage.response'));
    await page.route('**/api/drive/items?**', fulfillFixture('drive-list.response'));
    await page.route(/\/api\/calendar\//, fulfillFixture('calendar-events.response'));
    await page.clock.setFixedTime(new Date('2026-11-12T09:30:00+07:00'));

    // Hộp thư: một dòng chưa đọc (chấm, chữ đậm) và một dòng đã đọc đang mở (mục đang chọn).
    await page.goto('/inbox');
    await expect(page.locator('li.thread-row')).toHaveCount(2);
    await page.locator('li.thread-row').filter({ hasText: 'Thư đã đọc' }).click();
    await expect(page.locator('li.thread-row[data-selected="true"]')).toHaveCount(1);
    await expect(page.getByRole('article')).toHaveCount(1);
    expect(await page.locator('li.thread-row[data-unread="true"] .thread-row-dot').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(ACCENT);
    expect(await accentOutsideAllowed(page), 'Hộp thư').toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-133-mail') });

    await page.goto('/calendar?view=week&date=2026-11-12');
    await expect(page.locator('.cal-grid .fc-event').first()).toBeVisible();
    expect(await accentOutsideAllowed(page), 'Lịch').toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-133-calendar') });

    await page.goto('/drive');
    await expect(page.locator('.drive-table tbody tr').first()).toBeVisible();
    await expect(page.getByRole('progressbar').first()).toBeVisible();
    expect(await accentOutsideAllowed(page), 'Drive').toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-133-drive') });

    // Phiên admin: huy hiệu "Đang bật" ở Tài khoản và Hub.
    await session(page, 'admin');
    await mockAdmin(page, { accounts: () => ({ items: [account(1)], total: 1 }), hubs: () => ({ items: [hubItem(1)] }) });
    for (const [path, selector] of [['/admin/accounts', '.account-state'], ['/admin/hubs', '.hub-badge']] as const) {
      await page.goto(path);
      const badge = page.locator(selector).first();
      await expect(badge).toHaveText('Đang bật');
      expect(await badge.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(246, 239, 231)', 'rgb(107, 98, 90)']);
      expect(await page.locator(selector).first().evaluate((el) => getComputedStyle(el, '::before').backgroundColor), `${path} chấm`).not.toBe(ACCENT);
      expect(await hasBlueOrGreen(page, selector), `${path} huy hiệu không xanh`).toEqual([]);
      expect(await accentOutsideAllowed(page), `Quản trị ${path}`).toEqual([]);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-133-admin${path.replace('/admin', '')}`) });
    }
  });
});
