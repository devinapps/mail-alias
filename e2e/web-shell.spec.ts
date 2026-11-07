import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockAuth } from './support/auth-mock';
import { mockApi, thread } from './support/mock-api';

test('mở trang gốc của web và thấy khung ứng dụng', async ({ page }) => {
  await page.goto('/');
  // Khung ứng dụng (React) đã dựng vào #root; không có API giả nên không kiểm màn hình cụ thể.
  await expect(page.locator('#root')).not.toBeEmpty();
});

// PLAN-6/TK-24, SPEC-5/R-18, R-04: lựa chọn ngôn ngữ và giao diện; màu máy giả qua emulateMedia.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const fixtureBody = (name: string) => (JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as { body: unknown }).body;
const fulfillFixture = (name: string) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureBody(name)) });
const mockAppsApi = async (page: Page) => {
  await page.route('**/api/drive/usage', fulfillFixture('drive-usage.response'));
  await page.route('**/api/drive/items?**', fulfillFixture('drive-list.response'));
  await page.route(/\/api\/calendar\//, fulfillFixture('calendar-events.response'));
};
const openInbox = async (page: Page) => {
  await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
  await page.goto('/inbox');
  await expect(page.locator('.thread-list-rows')).toBeVisible();
};
const openMenu = (page: Page) => page.locator('header.session-bar [data-session-part="menu"]').click();
const choose = async (page: Page, group: string, item: RegExp) => {
  await openMenu(page);
  await page.getByRole('group', { name: group }).getByRole('menuitemradio', { name: item }).click();
};
const bg = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const fg = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).color);
const pageBg = (page: Page) => bg(page.locator('.app-shell-content'));
const logoLoaded = (page: Page) => expect.poll(() => page.locator('header img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

// Tương phản WCAG 2.1 giữa hai màu dạng rgb(r, g, b).
const contrast = (a: string, b: string) => {
  const lum = (color: string) => {
    const [r, g, bl] = color.match(/\d+/g)!.slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const PAGE_LIGHT = 'rgb(247, 247, 247)';
const PAGE_DARK = 'rgb(20, 21, 21)';
const SURFACE_DARK = 'rgb(31, 32, 32)';
const TEXT_DARK = 'rgb(232, 230, 227)';

test.describe('lựa chọn ngôn ngữ và giao diện', () => {
  test('SPEC-5/AC-61 chưa lưu gì, máy sáng: menu có Ngôn ngữ (Tiếng Việt đang chọn) và Giao diện (Theo hệ thống đang chọn); nút Soạn thư; nền #f7f7f7', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await openMenu(page);
    const lang = page.getByRole('group', { name: 'Ngôn ngữ' });
    const theme = page.getByRole('group', { name: 'Giao diện' });
    await expect(lang.getByRole('menuitemradio')).toHaveText(['✓Tiếng Việt', 'English']);
    await expect(lang.getByRole('menuitemradio', { name: /Tiếng Việt/ })).toHaveAttribute('aria-checked', 'true');
    await expect(theme.getByRole('menuitemradio')).toHaveText(['Sáng', 'Tối', '✓Theo hệ thống']);
    await expect(theme.getByRole('menuitemradio', { name: /Theo hệ thống/ })).toHaveAttribute('aria-checked', 'true');
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-61') });
  });

  test('SPEC-5/AC-65 chưa lưu gì, máy tối: nền #141515, thẻ danh sách #1f2020, chữ #e8e6e3, tương phản ≥ 4.5; logo hiện đủ', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    expect(await pageBg(page)).toBe(PAGE_DARK);
    expect(await bg(page.locator('.thread-list-rows'))).toBe(SURFACE_DARK);
    expect(await fg(page.locator('body'))).toBe(TEXT_DARK);
    expect(contrast(TEXT_DARK, PAGE_DARK)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(TEXT_DARK, SURFACE_DARK)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(await fg(page.locator('.thread-row').first()), SURFACE_DARK)).toBeGreaterThanOrEqual(4.5);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-65') });
  });

  test('SPEC-5/AC-66 máy tối, đã chọn Sáng: tải lại vẫn nền #f7f7f7; chọn Theo hệ thống thì nền #141515 ngay', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    await choose(page, 'Giao diện', /Sáng/);
    await page.reload();
    await expect(page.locator('.thread-list-rows')).toBeVisible();
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-66') });
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await choose(page, 'Giao diện', /Theo hệ thống/);
    await expect.poll(() => pageBg(page)).toBe(PAGE_DARK);
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
  });

  test('SPEC-5/AC-68 localStorage bị chặn: chọn English rồi Tối áp ngay không lỗi; tải lại về Tiếng Việt và Theo hệ thống', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.addInitScript(() => {
      const blocked = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
      Storage.prototype.getItem = blocked;
      Storage.prototype.setItem = blocked;
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    await choose(page, 'Ngôn ngữ', /English/);
    await choose(page, 'Giao diện', /Tối/);
    // Chữ English của giao diện là TK-25; ở đây kiểm lang của trang.
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect.poll(() => pageBg(page)).toBe(PAGE_DARK);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-68') });
    await page.reload();
    await expect(page.locator('.thread-list-rows')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
  });

  test('SPEC-5/AC-71 chưa lưu gì, máy tối: /login nền #141515, thẻ #1f2020, chữ #e8e6e3; tiêu đề "Đăng nhập"', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    expect(await bg(page.locator('.auth-page'))).toBe(PAGE_DARK);
    expect(await bg(page.locator('.auth-card'))).toBe(SURFACE_DARK);
    expect(await fg(page.getByRole('heading', { name: 'Đăng nhập' }))).toBe(TEXT_DARK);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-71') });
  });

  test('SPEC-5/AC-76 Theo hệ thống, máy sáng rồi đổi sang tối: nền #141515 ngay, không tải lại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => pageBg(page)).toBe(PAGE_DARK);
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-76') });
  });

  test('SPEC-5/AC-77 chọn English rồi Tiếng Việt: lang của trang en rồi vi', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await openInbox(page);
    await choose(page, 'Ngôn ngữ', /English/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await choose(page, 'Ngôn ngữ', /Tiếng Việt/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  });

  test('SPEC-5/AC-79 chế độ Tối: nút tạo thư nền #cf4416 chữ #ffffff, tương phản ≥ 4.5', async ({ page }) => {
    await openInbox(page);
    await choose(page, 'Giao diện', /Tối/);
    if (page.viewportSize()!.width < 1280) await page.getByRole('button', { name: '☰' }).click();
    // Chữ "Compose" là bản dịch của TK-25; nút tạo thư ở chế độ tối là nút chính.
    const create = page.locator('a.app-create').first();
    await expect.poll(() => bg(create)).toBe('rgb(207, 68, 22)');
    expect(await fg(create)).toBe('rgb(255, 255, 255)');
    expect(contrast('rgb(207, 68, 22)', 'rgb(255, 255, 255)')).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-79') });
  });

  test('SPEC-5/AC-13 đã chọn Sáng, máy tối: nền thẻ #ffffff, chữ #2b2c2c, màu nhấn #b8380f, Plus Jakarta Sans, chữ thân ≥ 14px', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    await choose(page, 'Giao diện', /Sáng/);
    const rows = page.locator('.thread-list-rows');
    await expect.poll(() => bg(rows)).toBe('rgb(255, 255, 255)');
    expect(await fg(page.locator('body'))).toBe('rgb(43, 44, 44)');
    expect(await page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--accent').trim())).toBe('#b8380f');
    expect(await page.locator('body').evaluate((el) => [getComputedStyle(el).fontFamily, parseFloat(getComputedStyle(el).fontSize) >= 14])).toEqual([
      expect.stringContaining('Plus Jakarta Sans'),
      true,
    ]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-13-dark-os') });
  });

  test('SPEC-5/AC-25 chế độ Sáng: bấm vào ô Tiêu đề thì viền thành #b8380f', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail/compose');
    const subject = page.getByLabel('Tiêu đề');
    await subject.click();
    await expect.poll(() => subject.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(184, 56, 15)');
  });

  test('SPEC-5/AC-45 menu: Đổi mật khẩu, Lịch sử bảo mật, hai nhóm Ngôn ngữ và Giao diện, rồi Đăng xuất chữ #b91c1c kẻ #e5e5e5', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    await openMenu(page);
    const menu = page.getByRole('menu');
    expect(await menu.evaluate((el) => Array.from(el.children).map((child) => child.getAttribute('aria-label') ?? child.textContent))).toEqual([
      'Đổi mật khẩu',
      'Lịch sử bảo mật',
      'Ngôn ngữ',
      'Giao diện',
      'Đăng xuất',
    ]);
    const logout = page.getByRole('menuitem', { name: 'Đăng xuất' });
    expect(await logout.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor])).toEqual(['rgb(185, 28, 28)', 'rgb(229, 229, 229)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-45') });
    await page.getByRole('menuitem', { name: 'Lịch sử bảo mật' }).click();
    await expect(page).toHaveURL(/\/security-history$/);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('SPEC-5/AC-47 phiên buộc đổi mật khẩu ở /change-password: menu có ba mục và hai nhóm Ngôn ngữ, Giao diện', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: true, resetNotices: [] }),
      }),
    );
    await page.goto('/change-password');
    await openMenu(page);
    await expect(page.getByRole('menuitem')).toHaveText(['Đổi mật khẩu', 'Lịch sử bảo mật', 'Đăng xuất']);
    await expect(page.getByRole('group', { name: 'Ngôn ngữ' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Giao diện' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-47') });
    await page.getByRole('menuitem', { name: 'Lịch sử bảo mật' }).click();
    await expect(page).toHaveURL(/\/security-history$/);
  });

  test('SPEC-5/R-18 chế độ tối ở /inbox, /drive, /calendar: ảnh chụp', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockAppsApi(page);
    await openInbox(page);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-R-18-dark-inbox') });
    for (const path of ['/drive', '/calendar']) {
      await page.goto(path);
      await expect.poll(() => pageBg(page)).toBe(PAGE_DARK);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: shot(page, `SPEC-5-R-18-dark-${path.slice(1)}`) });
    }
  });
});
