import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockAuth } from './support/auth-mock';
import { mockAdmin } from './support/admin-mock';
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

const PAGE_LIGHT = 'rgb(251, 247, 242)';
const PAGE_DARK = 'rgb(25, 22, 20)';
const SURFACE_DARK = 'rgb(35, 32, 25)';
const TEXT_DARK = 'rgb(241, 235, 228)';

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

  test('SPEC-5/AC-65 chưa lưu gì, máy tối: nền #191614, thẻ danh sách #232019, chữ #f1ebe4, tương phản ≥ 4.5; logo hiện đủ', async ({ page }) => {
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

  test('SPEC-5/AC-66 máy tối, đã chọn Sáng: tải lại vẫn nền #fbf7f2; chọn Theo hệ thống thì nền #191614 ngay', async ({ page }, testInfo) => {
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
    await choose(page, 'Theme', /Dark/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('link', { name: 'Compose' })).toBeVisible();
    await expect(page.getByPlaceholder('Search mail')).toBeVisible();
    await expect.poll(() => pageBg(page)).toBe(PAGE_DARK);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-68') });
    await page.reload();
    await expect(page.locator('.thread-list-rows')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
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
    await choose(page, 'Language', /Tiếng Việt/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  });

  test('SPEC-5/AC-79 chế độ Tối: nút "Compose" nền #b9795a chữ #1c120d, tương phản ≥ 4.5, không bóng', async ({ page }) => {
    await openInbox(page);
    await choose(page, 'Ngôn ngữ', /English/);
    await choose(page, 'Theme', /Dark/);
    // 4.0.0: ở 375 không còn ngăn kéo ☰; "Compose" là nút nổi do MailLayout truyền qua `bottomActions` (PLAN-6/TK-33).
    const create = page.getByRole('link', { name: 'Compose' }).first();
    await expect.poll(() => bg(create)).toBe('rgb(185, 121, 90)');
    expect(await fg(create)).toBe('rgb(28, 18, 13)');
    expect(contrast('rgb(185, 121, 90)', 'rgb(28, 18, 13)')).toBeGreaterThanOrEqual(4.5);
    expect(await create.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-79') });
  });

  test('SPEC-5/AC-13 đã chọn Sáng, máy tối: nền thẻ #ffffff, chữ #2f2a26, màu nhấn #a84627, Plus Jakarta Sans, chữ thân ≥ 14px', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    await choose(page, 'Giao diện', /Sáng/);
    const rows = page.locator('.thread-list-rows');
    await expect.poll(() => bg(rows)).toBe('rgb(255, 255, 255)');
    expect(await fg(page.locator('body'))).toBe('rgb(47, 42, 38)');
    expect(await page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--accent').trim())).toBe('#a84627');
    expect(await page.locator('body').evaluate((el) => [getComputedStyle(el).fontFamily, parseFloat(getComputedStyle(el).fontSize) >= 14])).toEqual([
      expect.stringContaining('Plus Jakarta Sans'),
      true,
    ]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-13-dark-os') });
  });

  test('SPEC-5/AC-25 chế độ Sáng: bấm vào ô Tiêu đề thì viền thành #bd5230 kèm vòng focus 0 0 0 4px rgb(226 83 31 / 28%)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.route('**/api/mail/signature', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
    await page.goto('/mail/compose');
    const subject = page.getByLabel('Tiêu đề');
    await subject.click();
    await expect.poll(() => subject.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(189, 82, 48)');
    expect(await subject.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('rgba(226, 83, 31, 0.28) 0px 0px 0px 4px');
  });

  test('SPEC-5/AC-45 menu: Đổi mật khẩu, Chữ ký, Lịch sử bảo mật, hai nhóm Ngôn ngữ và Giao diện, rồi Đăng xuất chữ #b4483b kẻ #eadfd3', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    await openMenu(page);
    const menu = page.getByRole('menu');
    expect(await menu.evaluate((el) => Array.from(el.children).map((child) => child.getAttribute('aria-label') ?? child.textContent))).toEqual([
      'Đổi mật khẩu',
      'Chữ ký',
      'Lịch sử bảo mật',
      'Ngôn ngữ',
      'Giao diện',
      'Đăng xuất',
    ]);
    const logout = page.getByRole('menuitem', { name: 'Đăng xuất' });
    expect(await logout.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor])).toEqual(['rgb(180, 72, 59)', 'rgb(234, 223, 211)']);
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

// PLAN-6/TK-25, SPEC-5/R-18: chữ English theo bản dịch đã duyệt SRC-77; dữ liệu người dùng không dịch.
const VI_CHAR = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i;
const english = (page: Page) => page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'system' })));
const fixtureNames = (name: string) => [...JSON.stringify(fixtureBody(name)).matchAll(/"name":"([^"]*)"/g)].map((match) => match[1]);
// Chữ trên trang sau khi bỏ dữ liệu người dùng: phần còn lại là chữ giao diện.
const uiText = async (page: Page, userData: string[]) => userData.reduce((text, data) => text.split(data).join(' '), await page.locator('body').innerText());

test.describe('giao diện tiếng Anh', () => {
  test('SPEC-5/AC-62 đang soạn thư "Báo cáo", chọn English: không tải lại; "Compose", "Search mail", menu "Change password", "Security history", "Sign out"; thư giữ tiêu đề', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.route('**/api/mail/signature', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
    await page.goto('/mail/compose');
    const subject = page.getByLabel('Tiêu đề');
    await subject.fill('Báo cáo');
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await choose(page, 'Ngôn ngữ', /English/);
    await expect(page.getByRole('link', { name: 'Compose' })).toBeVisible();
    await expect(page.getByPlaceholder('Search mail')).toBeVisible();
    await openMenu(page);
    await expect(page.getByRole('menuitem')).toHaveText(['Change password', 'Signature', 'Security history', 'Sign out']);
    await page.keyboard.press('Escape');
    await expect(subject).toHaveValue('Báo cáo');
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-62') });
  });

  test('SPEC-5/AC-63 đã chọn English: tải lại vẫn English; đăng xuất rồi /login có tiêu đề "Sign in" và nút "Sign in"', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await openInbox(page);
    await choose(page, 'Ngôn ngữ', /English/);
    await page.reload();
    await expect(page.getByRole('link', { name: 'Compose' })).toBeVisible();
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/auth/session', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"UNAUTHENTICATED"}' }));
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-63') });
  });

  test('SPEC-5/AC-64 English: thư "Họp giao ban" và tệp "bao-cao-q3.pdf" giữ nguyên; nhãn thời gian, tên cột tiếng Anh; không còn chữ tiếng Việt của giao diện', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await english(page);
    await mockAppsApi(page);
    const yesterday9 = new Date();
    yesterday9.setDate(yesterday9.getDate() - 1);
    yesterday9.setHours(9, 0, 0, 0);
    const row = thread(1, { subject: 'Họp giao ban', snippet: 'Nội dung', senders: [{ name: 'Lê Bình', isSelf: false }], internalDate: yesterday9.getTime() });
    await mockApi(page, { threads: () => ({ threads: [row], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByTestId('subject')).toHaveText('Họp giao ban');
    await expect(page.getByTestId('time')).toHaveText(/^(just now|\d+ min ago|\d+h ago|\d{2}\/\d{2})$/);
    expect(await uiText(page, ['Họp giao ban', 'Nội dung', 'Lê Bình'])).not.toMatch(VI_CHAR);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-64-inbox') });
    await page.goto('/drive');
    await expect(page.getByText('bao-cao-q3.pdf')).toBeVisible();
    await expect(page.getByRole('columnheader')).toContainText(['Name', 'Owner', 'Last modified', 'Size']);
    expect(await uiText(page, fixtureNames('drive-list.response'))).not.toMatch(VI_CHAR);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-64-drive') });
  });

  test('SPEC-5/AC-69 form "Sự kiện mới" có tiêu đề "Họp nhóm": chọn English rồi Tối, form vẫn mở, "New event", "Title", nền form #2c2822', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAppsApi(page);
    await mockApi(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/calendar?date=2026-11-07');
    await page.getByRole('button', { name: 'Tạo sự kiện' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Tiêu đề').fill('Họp nhóm');
    // Lớp phủ của hộp thoại che thanh trên nên chọn bằng bàn phím: Enter trên nút menu rồi trên mục chọn.
    const chooseByKeyboard = async (group: string, item: RegExp) => {
      await page.locator('header.session-bar [data-session-part="menu"]').focus();
      await page.keyboard.press('Enter');
      await page.getByRole('group', { name: group }).getByRole('menuitemradio', { name: item }).focus();
      await page.keyboard.press('Enter');
    };
    await chooseByKeyboard('Ngôn ngữ', /English/);
    await chooseByKeyboard('Theme', /Dark/);
    await expect(form).toBeVisible();
    await expect(form.getByRole('heading', { name: 'New event' })).toBeVisible();
    await expect(form.getByLabel('Title')).toHaveValue('Họp nhóm');
    await expect.poll(() => bg(page.locator('.cal-form-dialog'))).toBe('rgb(44, 40, 34)');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-69') });
  });

  test('SPEC-5/AC-72 phiên buộc đổi mật khẩu: menu có "Ngôn ngữ", "Giao diện"; chọn English thì nút thành "Change password"', async ({ page }, testInfo) => {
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
    await expect(page.getByRole('group', { name: 'Ngôn ngữ' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Giao diện' })).toBeVisible();
    await page.getByRole('group', { name: 'Ngôn ngữ' }).getByRole('menuitemradio', { name: /English/ }).click();
    await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-72') });
  });

  test('SPEC-5/AC-73 English, sai mật khẩu: thông báo "Incorrect address or password."', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await english(page);
    await mockAuth(page, { session: 'anonymous', login: () => 401 });
    await page.goto('/login');
    await page.getByLabel('Email address').fill('an@example.test');
    await page.getByLabel('Password').fill('sai-mat-khau');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Incorrect address or password.');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-73') });
  });

  test('SPEC-5/AC-74 English, tuần có 7/11/2026: tên thứ tiếng Anh, ngày "07/11"; tiêu đề tháng "November 2026"', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await english(page);
    await mockAppsApi(page);
    await mockApi(page);
    await page.goto('/calendar?date=2026-11-07&view=week');
    await expect(page.locator('.fc-col-header-cell').filter({ hasText: '07/11' })).toHaveText(/^(Sat|Saturday) 07\/11$/);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-74') });
    await page.goto('/calendar?date=2026-11-07&view=month');
    await expect(page.getByText('November 2026')).toBeVisible();
  });

  test('SPEC-5/AC-75 hai tab Tiếng Việt, tab 1 chọn English: tab 2 đổi sang English không tải lại', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await openInbox(page);
    const second = await context.newPage();
    await mockApi(second, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await second.goto('/inbox');
    await expect(second.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    await second.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await choose(page, 'Ngôn ngữ', /English/);
    await expect(second.getByRole('link', { name: 'Compose' })).toBeVisible();
    expect(await second.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
  });

  test('SPEC-5/R-18 English ở /inbox, /drive, /calendar: ảnh chụp 1280', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await english(page);
    await mockAppsApi(page);
    await openInbox(page);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-R-18-en-inbox') });
    for (const path of ['/drive', '/calendar']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: shot(page, `SPEC-5-R-18-en-${path.slice(1)}`) });
    }
  });
});

// PLAN-6/TK-32, SPEC-5/R-17, R-09 (SRC-149#L61, SRC-149#L62): shell chung từ 768px.
test.describe('shell chung 1.4 ở 1280', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
  });
  const barRect = (page: Page) => page.locator('header.session-bar').boundingBox();

  test('SPEC-5/AC-20 (1.5) thanh trên 60px nền #ffffff, viền dưới #eadfd3, không dải gradient; ☰ trái logo, avatar "N" nền #bd5230 trong nút tài khoản', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    const bar = page.locator('header.session-bar');
    expect((await barRect(page))!.height).toBe(60);
    expect(await bg(bar)).toBe('rgb(255, 255, 255)');
    expect(await bar.evaluate((el) => getComputedStyle(el).borderBottomColor)).toBe('rgb(234, 223, 211)');
    expect(await bar.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
    const [toggle, logo, search, theme, account] = await Promise.all(
      [bar.getByRole('button', { name: '☰' }), bar.getByRole('link', { name: 'InApps' }), bar.getByRole('searchbox'), bar.getByRole('button', { name: 'Chế độ sáng/tối' }), bar.locator('[data-session-part="menu"]')].map((l) => l.boundingBox()),
    );
    expect(toggle!.x + toggle!.width).toBeLessThanOrEqual(logo!.x);
    expect(logo!.x).toBeLessThan(search!.x);
    expect(search!.x + search!.width).toBeLessThanOrEqual(theme!.x);
    expect(theme!.x + theme!.width).toBeLessThanOrEqual(account!.x);
    const avatar = bar.locator('.avatar');
    await expect(avatar).toHaveText('N');
    expect(await bg(avatar)).toBe('rgb(189, 82, 48)');
    expect(await fg(avatar)).toBe('rgb(255, 255, 255)');
    expect(await bar.locator('.avatar svg, .avatar img').count()).toBe(0);
    const current = bar.getByRole('link', { name: 'Hộp thư' });
    expect(await bg(current)).toBe('rgb(251, 234, 223)');
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-20') });
  });

  test('SPEC-5/AC-145 chế độ Tối: nền avatar #b9795a (không phải #bd5230), chữ #1c120d', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    const avatar = page.locator('header.session-bar .avatar');
    expect(await bg(avatar)).toBe('rgb(185, 121, 90)');
    expect(await fg(avatar)).toBe('rgb(28, 18, 13)');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-145') });
  });

  test('SPEC-5/AC-127 máy tối, Theo hệ thống: bấm nút sáng/tối thì nền #f7f7f7 và menu đánh dấu "Sáng"; tải lại vẫn sáng; bấm lần nữa thì #141515 và "Tối"', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openInbox(page);
    const toggle = page.getByRole('button', { name: 'Chế độ sáng/tối' });
    await toggle.click();
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await openMenu(page);
    await expect(page.getByRole('menuitemradio', { name: /Sáng/ })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('.thread-list-rows')).toBeVisible();
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await page.getByRole('button', { name: 'Chế độ sáng/tối' }).click();
    expect(await pageBg(page)).toBe(PAGE_DARK);
    await openMenu(page);
    await expect(page.getByRole('menuitemradio', { name: /Tối/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('SPEC-5/AC-50 bấm ☰ thì sidebar 220px ẩn, nội dung rộng ra; bấm lần nữa hiện lại', async ({ page }) => {
    await openInbox(page);
    const sidebar = page.getByRole('navigation', { name: 'Các danh sách thư' });
    const content = page.locator('.app-shell-content');
    expect((await sidebar.boundingBox())!.width).toBe(220);
    expect(await bg(sidebar)).toBe(PAGE_LIGHT); // SRC-158#L65: sidebar nền page
    const before = (await content.boundingBox())!.width;
    await page.getByRole('button', { name: '☰' }).click();
    await expect(sidebar).toHaveCount(0);
    expect((await content.boundingBox())!.width).toBeGreaterThan(before);
    expect((await barRect(page))!.height).toBe(60);
    await page.getByRole('button', { name: '☰' }).click();
    await expect(sidebar).toBeVisible();
  });
});

// PLAN-6/TK-38, SPEC-5/R-17, R-12, R-22 (SRC-149#L63, SRC-151#L39, SRC-151#L42): shell chung dưới 768px (bố cục 375).
test.describe('shell chung 1.4 ở 375', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
  });
  const searchResults = (page: Page) =>
    page.route('**/api/mail/search?**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [{ id: 'm1', threadId: 'T1', internalDate: Date.now(), subject: 'Kiem tra thu den', snippet: 'Thu thu', from: 'Hoa' }], nextCursor: null }) }),
    );
  const bar = (page: Page) => page.locator('header.session-bar');
  const icon = (page: Page) => bar(page).getByRole('button', { name: 'Tìm kiếm' });
  // Mọi nút, liên kết, ô nhập của thanh trên nằm trong 56px (dưới 768) hay 60px (từ 768) đầu trang: không có hàng thứ hai (SRC-158#L64).
  const oneRow = async (page: Page) => {
    const barHeight = page.viewportSize()!.width >= 768 ? 60 : 56;
    const box = (await bar(page).boundingBox())!;
    expect(box.height).toBe(barHeight);
    for (const el of await bar(page).locator('a, button, input').all()) {
      const rect = (await el.boundingBox())!;
      expect(rect.y).toBeGreaterThanOrEqual(box.y);
      expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + barHeight);
    }
  };

  test('SPEC-5/AC-135 thanh trên một hàng 56px (logo, icon tìm, nút tài khoản), không dải gradient; icon tìm mở thanh tìm phủ 56px rộng hết khung nhìn, ô nhập có tiêu điểm; Enter tìm rồi thanh tìm đóng', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await searchResults(page);
    await openInbox(page);
    await oneRow(page);
    await expect(bar(page).getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(bar(page).getByRole('navigation')).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
    await expect(bar(page).getByRole('searchbox')).toHaveCount(0);
    await expect(bar(page).getByRole('link', { name: 'InApps' })).toBeVisible();
    await expect(icon(page)).toBeVisible();
    await expect(bar(page).locator('[data-session-part="menu"]')).toBeVisible();
    // Không dải gradient: vùng nội dung bắt đầu ngay dưới thanh trên 56px và không nút nào tràn ra ngoài thanh.
    const geometry = await bar(page).evaluate((el) => {
      const header = el.getBoundingClientRect();
      return { content: getComputedStyle(el, '::after').content, shellTop: document.querySelector('.app-shell')!.getBoundingClientRect().top - header.top, headerHeight: header.height };
    });
    expect(geometry.content).toBe('none');
    expect(geometry.headerHeight).toBe(56);
    expect(geometry.shellTop).toBe(geometry.headerHeight);
    for (const el of await bar(page).locator('a, button').all()) {
      const rect = (await el.boundingBox())!;
      expect(rect.y + rect.height).toBeLessThanOrEqual(geometry.headerHeight);
    }

    await icon(page).click();
    const overlay = bar(page).locator('.search-overlay');
    const [barBox, overlayBox] = [(await bar(page).boundingBox())!, (await overlay.boundingBox())!];
    expect(overlayBox.height).toBe(56);
    expect(overlayBox.x).toBe(0);
    expect(overlayBox.width).toBe(page.viewportSize()!.width);
    expect(overlayBox.y).toBe(barBox.y);
    await expect(overlay.getByRole('searchbox', { name: 'Tìm thư' })).toBeFocused();
    await expect(overlay.getByRole('button', { name: 'Đóng' })).toBeVisible();
    await oneRow(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-135-search') });
    await page.keyboard.type('kiem tra');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Kết quả cho "kiem tra"' })).toBeVisible();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await oneRow(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-135') });
  });

  test('SPEC-5/AC-144 nút đóng và Esc (ô rỗng) đóng thanh tìm; gõ "kiem" rồi Enter thì đóng, vùng nội dung hiện "Kết quả cho "kiem"", ô trên cùng không hiện từ khóa; thanh trên luôn một hàng', async ({ page }) => {
    await searchResults(page);
    await openInbox(page);
    const overlay = bar(page).locator('.search-overlay');
    await icon(page).click();
    await expect(overlay).toBeVisible();
    await overlay.getByRole('button', { name: 'Đóng' }).click();
    await expect(overlay).toHaveCount(0);
    await oneRow(page);
    await icon(page).click();
    await expect(overlay.getByRole('searchbox')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(icon(page)).toBeFocused();
    await oneRow(page);
    await icon(page).click();
    await page.keyboard.type('kiem');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Kết quả cho "kiem"' })).toBeVisible();
    await expect(overlay).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await oneRow(page);
  });

  test('SPEC-5/AC-136 máy sáng, Theo hệ thống: thanh trên không có nút sáng/tối; chọn "Tối" ở nhóm "Giao diện" của menu tài khoản thì nền trang #141515 và menu đánh dấu "Tối"', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openInbox(page);
    await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
    expect(await pageBg(page)).toBe(PAGE_LIGHT);
    await choose(page, 'Giao diện', /Tối/);
    expect(await pageBg(page)).toBe(PAGE_DARK);
    await openMenu(page);
    await expect(page.getByRole('menuitemradio', { name: /Tối/ })).toHaveAttribute('aria-checked', 'true');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-136') });
  });

  test('SPEC-5/AC-02 (phần shell, TK-38) /inbox: không sidebar, ngăn kéo hay ☰; thanh dưới cố định cao 60px ở đáy khung nhìn có Hộp thư (đang mở, viên thuốc nền #fbeadf sau icon), Lịch, Drive với icon và nhãn 11px; nút nổi 56px bo 20; vùng nội dung chừa đệm đáy', async ({ page }) => {
    await openInbox(page);
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    const nav = page.locator('.app-bottom-nav');
    const box = (await nav.boundingBox())!;
    expect(box.height).toBe(60);
    expect(box.y + box.height).toBe(page.viewportSize()!.height);
    expect(box.width).toBe(page.viewportSize()!.width);
    const links = nav.getByRole('link');
    await expect(links).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(links.nth(0)).toHaveAttribute('aria-current', 'page');
    expect(await links.nth(0).locator('.app-nav-label').evaluate((el) => getComputedStyle(el).fontSize)).toBe('11px');
    await expect(links.nth(0).locator('svg')).toBeVisible();
    expect(await links.nth(0).locator('.app-nav-icon').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(251, 234, 223)');
    const fabBox = (await page.locator('.floating-action').boundingBox())!;
    expect([fabBox.width, fabBox.height, box.y - (fabBox.y + fabBox.height)]).toEqual([56, 56, 16]);
    expect(await page.locator('.floating-action').evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('20px');
    expect(await page.locator('.app-shell-content').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))).toBe(60 + 16 + 56 + 16); // /inbox có nút nổi Soạn thư 56px: SPEC-5/R-22, ASM-12, PLAN-6/RZ-25
    await page.keyboard.press('Tab');
    await links.nth(1).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/calendar$/);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-02') });
  });

  // PLAN-6/TK-38 (SPEC-5/R-22, RZ-25): hàng chọn view (và thanh dung lượng Drive) giữ chiều cao tự nhiên ở trang ngắn; phần thừa của khung dồn cho vùng nội dung, không chia cho các hàng tự động.
  const topRowHeights = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.app-shell > .view-row, .app-shell > .drive-view-usage')].map((el) => el.getBoundingClientRect().height));
  const withPadding = (page: Page, padding: string) => page.locator('.app-shell-content').evaluate((el, value) => { (el as HTMLElement).style.paddingBottom = value; }, padding);
  const naturalAtAnyPadding = async (page: Page, rows: number) => {
    const heights = await topRowHeights(page);
    expect(heights).toHaveLength(rows);
    for (const height of heights) expect.soft(height).toBeLessThanOrEqual(56); // hàng chọn view: đệm 8+8, chữ, viền 1px = khoảng 54
    for (const padding of ['0px', '300px']) {
      await withPadding(page, padding);
      expect(await topRowHeights(page)).toEqual(heights);
    }
  };

  test('SPEC-5/AC-02 (TK-38, gốc lưới) trang ngắn ở 375: hàng chọn view của Hộp thư rỗng, Drive và quản trị giữ chiều cao tự nhiên (không phình), không đổi khi đệm đáy đổi', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [], nextCursor: null }) });
    await mockAppsApi(page);
    await page.route('**/api/drive/items?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], breadcrumb: [], nextPageToken: null }) }));
    await page.goto('/inbox');
    await expect(page.locator('.view-row')).toBeVisible();
    await naturalAtAnyPadding(page, 1);
    await page.goto('/drive');
    await expect(page.locator('.drive-view-usage')).toBeVisible();
    await naturalAtAnyPadding(page, 2);
    await mockAdmin(page, { displayName: 'Cường' });
    await page.goto('/admin/accounts');
    await expect(page.locator('.view-row')).toBeVisible();
    // Admin không có nút nổi: đệm đáy chỉ 56+16.
    expect(await page.locator('.app-shell-content').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))).toBe(60 + 16);
    await naturalAtAnyPadding(page, 1);
  });

  test('SPEC-5/AC-140 (phần shell, TK-38) 767 là bố cục 375 (thanh dưới, không ☰, không sidebar); 768 là bố cục có sidebar (☰, sidebar 220px, bộ chuyển ứng dụng, nút sáng/tối, không thanh dưới); 768 và 1039 một cột danh sách rộng 548 và 819 không khung đọc cố định; 1040 ba cột 220, 380, 440', async ({ page }) => {
    await openInbox(page);
    await page.setViewportSize({ width: 767, height: 700 });
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await oneRow(page);
    await page.setViewportSize({ width: 768, height: 700 });
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '☰' })).toBeVisible();
    expect((await page.getByRole('navigation', { name: 'Các danh sách thư' }).boundingBox())!.width).toBe(220);
    await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toBeVisible();
    await oneRow(page);
    // SPEC-5/AC-140, AC-141, ASM-16: 768 và 1039 một cột (danh sách), 1040 ba cột 220 / 380 / 440.
    const widths = async () => ({
      list: (await page.locator('.mail-list-pane').boundingBox())!.width,
      reader: await page.locator('.mail-reader-pane').isVisible(),
      readerWidth: (await page.locator('.mail-reader-pane').boundingBox())?.width ?? 0,
    });
    expect(await widths()).toEqual({ list: 548, reader: false, readerWidth: 0 });
    await page.setViewportSize({ width: 1039, height: 700 });
    expect(await widths()).toEqual({ list: 819, reader: false, readerWidth: 0 });
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    await page.setViewportSize({ width: 1040, height: 700 });
    expect(await widths()).toEqual({ list: 380, reader: true, readerWidth: 440 });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-140-1040') });
  });
});

// PLAN-6/TK-35, SPEC-5/R-17, R-22 (SRC-149#L61, SRC-149#L63, SRC-151#L45, SRC-151#L48): Lịch và Drive trong shell 1.4.
const noScrollX = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const switcher = (page: Page) => page.locator('header.session-bar').getByRole('navigation', { name: 'Ứng dụng' });

test.describe('Lịch và Drive trong shell 1.4 ở 1280', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
  });

  test('SPEC-5/AC-49 Lịch: sidebar chỉ nút "Tạo sự kiện", thanh trên không ô tìm, mục Lịch nền #fbeadf; Drive: New, My Drive, Recent, Starred, Trash, thanh dung lượng cuối, ô tìm Drive nhận phím /; AC-53 Lịch không ô tìm', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.goto('/inbox');
    await switcher(page).getByRole('link', { name: 'Lịch' }).click();
    await expect(page).toHaveURL(/\/calendar/);
    const calendar = page.getByRole('navigation', { name: 'Lịch' });
    await expect(calendar.getByRole('button')).toHaveText(['Tạo sự kiện']);
    await expect(calendar.getByRole('link')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    expect(await bg(switcher(page).getByRole('link', { name: 'Lịch' }))).toBe('rgb(251, 234, 223)');
    expect((await calendar.boundingBox())!.width).toBe(220);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49-calendar') });
    await switcher(page).getByRole('link', { name: 'Drive' }).click();
    const drive = page.getByRole('navigation', { name: 'Drive' });
    await expect(drive.getByRole('button', { name: 'New' })).toBeVisible();
    await expect(drive.getByRole('link')).toHaveText(['My Drive', 'Recent', 'Starred', 'Trash']);
    const usage = drive.getByRole('progressbar');
    await expect(usage).toBeVisible();
    expect((await usage.boundingBox())!.y).toBeGreaterThan((await drive.getByRole('link', { name: 'Trash' }).boundingBox())!.y);
    const box = page.locator('header.session-bar').getByRole('searchbox');
    await expect(box).toBeVisible();
    await page.getByText('Báo cáo').first().waitFor();
    await page.keyboard.press('/');
    await expect(box).toBeFocused();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49') });
  });

  test('SPEC-5/AC-54 sidebar đã ẩn bằng ☰ vẫn ẩn khi đổi sang Lịch rồi Drive (cả thanh dung lượng), ☰ aria-expanded false; tải lại thì sidebar hiện và ☰ aria-expanded true', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.goto('/inbox');
    const toggle = page.getByRole('button', { name: '☰' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await switcher(page).getByRole('link', { name: 'Lịch' }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await expect(page.getByRole('navigation', { name: 'Lịch' })).toHaveCount(0);
    await switcher(page).getByRole('link', { name: 'Drive' }).click();
    await expect(page).toHaveURL(/\/drive/);
    await expect(page.getByRole('navigation', { name: 'Drive' })).toHaveCount(0);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await switcher(page).getByRole('link', { name: 'Lịch' }).click();
    await expect(page.getByRole('navigation', { name: 'Lịch' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-54') });
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Lịch' })).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});

test.describe('Lịch và Drive trong shell 1.4 ở 375', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
  });

  test('SPEC-5/AC-53 /calendar ở 375: thanh trên không có ô tìm và không có icon tìm', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.goto('/calendar');
    await expect(page.getByRole('button', { name: 'Hôm nay' })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await expect(page.locator('header.session-bar').getByRole('button', { name: 'Tìm kiếm' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-53') });
  });

  test('SPEC-5/AC-56 tên 80 ký tự, /drive: thanh trên một hàng 56px (logo, icon tìm Drive, nút tài khoản cắt một dòng), không ☰; bấm icon tìm thì thanh tìm phủ rộng hết khung nhìn với ô "Tìm trong Drive"; không cuộn ngang', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'N'.repeat(80), role: 'alias', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/drive');
    const header = page.locator('header.session-bar');
    await expect(header.getByRole('button', { name: 'Tìm kiếm' })).toBeVisible();
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    const box = (await header.boundingBox())!;
    expect(box.height).toBe(56);
    for (const el of await header.locator('a, button, input').all()) {
      const rect = (await el.boundingBox())!;
      expect(rect.y).toBeGreaterThanOrEqual(box.y);
      expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + 56);
    }
    expect(await header.locator('[data-session-part="name"]').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await noScrollX(page);
    await header.getByRole('button', { name: 'Tìm kiếm' }).click();
    const search = page.getByRole('searchbox', { name: 'Tìm trong Drive' });
    await expect(search).toBeFocused();
    const rect = (await search.boundingBox())!;
    expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + 56);
    expect(rect.width).toBeGreaterThanOrEqual(375 - 2 * 16 - 60);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-56-drive') });
  });
});

// SPEC-5/AC-155: ngưỡng 768 áp cho cả Lịch và Drive (SRC-152#L21); chạy một lần ở w375 vì tự đặt bề rộng.
test.describe('ngưỡng 768 của Lịch và Drive', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
  });

  // Given của AC-155: sự kiện ở cả 7 ngày của tuần đang xem, 20 tệp trong Drive.
  const mockWeekAndTwentyFiles = async (page: Page) => {
    await page.route('**/api/calendar/events?**', (route) => {
      const from = Date.parse(new URL(route.request().url()).searchParams.get('from')!);
      const events = Array.from({ length: 7 }, (_, day) => {
        const start = new Date(from + day * 86_400_000 + 12 * 3_600_000).toISOString();
        const end = new Date(from + day * 86_400_000 + 13 * 3_600_000).toISOString();
        return { id: `evt_${day}`, title: `Sự kiện ngày ${day + 1}`, start, end, allDay: false, hasMeet: false, fromSpam: false, isOrganizer: true };
      });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ timeZone: 'Asia/Ho_Chi_Minh', events }) });
    });
    await page.route('**/api/drive/items?**', (route) => {
      const items = Array.from({ length: 20 }, (_, i) => ({ id: `fil_${i}`, name: `tep-${i + 1}.pdf`, kind: 'file', size: 1024 * (i + 1), modifiedAt: '2026-11-05T10:00:00+07:00', starred: false, shared: false }));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items, breadcrumb: [{ id: 'fld_root', name: 'My Drive' }], nextPageToken: null }) });
    });
  };

  for (const [path, fab, sidebar, scroller] of [['/calendar', 'Tạo sự kiện', 'Lịch', '.cal-grid'], ['/drive', 'New', 'Drive', '.drive-list']] as const) {
    test(`SPEC-5/AC-155 ${path}: 767 là bố cục 375 (thanh dưới 60px, nút ${fab} nổi, không ☰, không sidebar); 768 là bố cục 1280 (☰, sidebar 220px, không thanh dưới); không cuộn ngang`, async ({ page }) => {
      await mockApi(page);
      await mockAppsApi(page);
      await mockWeekAndTwentyFiles(page);
      await page.goto(path);
      await page.setViewportSize({ width: 767, height: 700 });
      await expect(page.locator('.app-bottom-nav')).toBeVisible();
      expect((await page.locator('.app-bottom-nav').boundingBox())!.height).toBe(60);
      await expect(page.getByRole('button', { name: fab })).toHaveClass(/floating-action/);
      await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
      await expect(page.locator('.app-shell-menu')).toHaveCount(0);
      await noScrollX(page);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-155-${sidebar}-767`) });
      await page.setViewportSize({ width: 768, height: 700 });
      await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
      await expect(page.getByRole('button', { name: '☰' })).toBeVisible();
      expect((await page.locator('.app-shell-menu').boundingBox())!.width).toBe(220);
      await expect(page.locator('.floating-action')).toHaveCount(0);
      // ASM-16: ở 768 lưới tuần / bảng Drive rộng hơn vùng nội dung 548px thì cuộn ngang bên trong chính nó.
      const inner = page.locator(scroller);
      await expect(inner).toBeVisible();
      await expect(page.getByText(path === '/calendar' ? 'Sự kiện ngày 7' : 'tep-20.pdf').first()).toBeAttached();
      // Nội dung thật vừa 526px nên chưa tràn; ép phần tử bên trong rộng 900px (> 548px) để kiểm cơ chế: tràn thì cuộn trong chính phần tử, trang không cuộn.
      await page.addStyleTag({ content: `${path === '/calendar' ? '.cal-grid .fc' : '.drive-table'} { min-width: 900px; }` });
      const { scrollWidth, clientWidth, overflowX } = await inner.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: getComputedStyle(el).overflowX }));
      expect(clientWidth).toBeLessThanOrEqual(548);
      expect(scrollWidth).toBeGreaterThanOrEqual(900);
      expect(overflowX).toBe('auto');
      await noScrollX(page);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-155-${sidebar}-768`) });
    });
  }
});
