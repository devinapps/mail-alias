import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { account, mockAdmin } from './support/admin-mock';
import { checkAxe } from './support/axe';
import { mockApi } from './support/mock-api';

// PLAN-7/TK-11, TK-36: khung quản trị 5.0.0 trong shell 1.5 (SPEC-6/R-01, R-12, R-26). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const MENU_EN = ['Accounts', 'Hubs', 'Alias upgrades', 'Employee to alias', 'Announcements', 'Reconciliation', 'Audit log'];
const HINT = 'Tài khoản admin không có hộp thư, lịch hay Drive.';
const HINT_EN = "Admin accounts don't have mail, calendar or Drive.";
const NEW_PAGES = ['/admin/upgrades', '/admin/conversions', '/admin/announcements', '/admin/reconciliation'];
const wide = (page: Page) => page.viewportSize()!.width >= 768;
// Bốn mục của bộ chuyển ứng dụng (từ 768px) hay của thanh dưới (dưới 768px).
const appItems = (page: Page) => page.locator(wide(page) ? '.app-shell-switcher .app-nav-item' : '.app-bottom-nav .app-nav-item');
const note = (page: Page) => page.locator('.app-nav-note');
const sidebar = (page: Page) => page.locator('.app-shell-menu');
const viewRow = (page: Page) => page.locator('.view-row');
const prefs = (page: Page, value: { lang?: string; theme?: string }) => page.addInitScript((saved) => localStorage.setItem('mailalias.prefs', JSON.stringify(saved)), value);
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const box = async (locator: Locator) => (await locator.boundingBox())!;
// 51 tài khoản: trang 1 có 50, trang 2 có 1.
const manyAccounts = {
  accounts: (url: URL) => (url.searchParams.get('page') === '2' ? { items: [account(51)], total: 51 } : { items: Array.from({ length: 50 }, (_, index) => account(index + 1)), total: 51 }),
};
// Đếm lời gọi API có tiền tố cho trước.
const countCalls = (page: Page, prefix: string) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith(prefix)) calls.push(request.url());
  });
  return calls;
};
// Cuộn trang tới cuối (cho tới khi vị trí cuộn không tăng thêm).
const scrollToEnd = (page: Page) =>
  page.evaluate(async () => {
    let last = -1;
    while (window.scrollY !== last) {
      last = window.scrollY;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  });
// Phép thử hit-test ở giữa phần tử: trúng chính nó.
const hitsItself = (locator: Locator) =>
  locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit === element || element.contains(hit);
  });
// Mục mờ là aria-disabled nên Playwright không coi là bấm được; bấm thẳng (chuột thật, giữa mục) để kiểm trang không đổi.
// Logo tải từ inapps.net không có bề rộng cố định: khi tải xong, bộ chuyển ứng dụng bên phải nó dịch ngang. Bấm ép (force) không chờ phần tử đứng yên nên
// nếu logo về giữa lúc tính toạ độ và lúc bấm, cú bấm rơi vào logo (đổi trang) thay vì mục. Chờ logo tải xong (thành công hay lỗi) trước khi bấm hay chạm.
const logoSettled = (item: Locator) =>
  item
    .page()
    .locator('.session-bar-brand img')
    .evaluate((img: HTMLImageElement) => (img.complete ? true : new Promise((resolve) => (img.addEventListener('load', resolve, { once: true }), img.addEventListener('error', resolve, { once: true })))));
const press = async (item: Locator) => {
  await logoSettled(item);
  await item.click({ force: true });
};

test.describe('khung quản trị 5.0.0', () => {
  test('SPEC-6/AC-01 admin "Cường" ở 1280 mở /admin: /admin/accounts, ☰ bên trái logo, "Quản trị" là mục mở, avatar C nền #bd5230 chữ #ffffff, nút sáng/tối, sidebar 220px bảy mục, không cột icon 72px, không ô tìm; admin "đào" avatar Đ', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page, { displayName: 'Cường' });
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toBeVisible();
    await expect(appItems(page).filter({ hasText: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    const avatar = page.locator('header.session-bar .avatar');
    await expect(avatar).toHaveText('C');
    expect(await avatar.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
    const [toggle, brand, theme, account_] = [await box(page.getByRole('button', { name: '☰' })), await box(page.locator('a.session-bar-brand')), await box(page.getByRole('button', { name: 'Chế độ sáng/tối' })), await box(page.locator('[data-session-part="menu"]'))];
    expect(toggle.x + toggle.width).toBeLessThanOrEqual(brand.x);
    expect(theme.x + theme.width).toBeLessThanOrEqual(account_.x);
    expect((await box(page.locator('.app-shell-switcher'))).x + (await box(page.locator('.app-shell-switcher'))).width).toBeLessThanOrEqual(theme.x);
    expect((await box(sidebar(page))).width).toBe(220);
    await expect(sidebar(page).locator('a')).toHaveText(MENU);
    await expect(page.locator('.app-shell-rail')).toHaveCount(0);
    await expect(page.locator('input[type="search"], [role="search"], [role="searchbox"]')).toHaveCount(0);
    await expect(page.locator('a.admin-card')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-01') });
    await checkAxe(page, 'SPEC-6-AC-01');
    const other = await page.context().newPage();
    await mockAdmin(other, { displayName: 'đào' });
    await other.goto('/admin/accounts');
    await expect(other.locator('header.session-bar .avatar')).toHaveText('Đ');
  });

  test('SPEC-6/AC-02 admin "Cường" ở 375: không sidebar, ngăn kéo, ☰, nút nổi; thanh trên 56px avatar C nền #bd5230 không nút sáng/tối; hàng chọn view bảy mục; thanh dưới 60px bốn mục; bấm "Hub" thì /admin/hubs', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page, { displayName: 'Cường' });
    await page.goto('/admin/accounts');
    await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(sidebar(page)).toBeHidden();
    await expect(page.locator('.floating-action')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
    expect((await box(page.locator('header.session-bar'))).height).toBe(56);
    const avatar = page.locator('header.session-bar .avatar');
    await expect(avatar).toHaveText('C');
    expect(await avatar.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
    await expect(viewRow(page).locator('a')).toHaveText(MENU);
    await expect(viewRow(page).getByRole('link', { name: 'Tài khoản', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(appItems(page)).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    await expect(appItems(page).filter({ hasText: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    expect((await box(page.locator('.app-bottom-nav'))).height).toBe(60);
    expect(await appItems(page).filter({ hasText: 'Quản trị' }).locator('.app-nav-icon').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(251, 234, 223)');
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-02') });
    await checkAxe(page, 'SPEC-6-AC-02');
    await viewRow(page).getByRole('link', { name: 'Hub', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/hubs$/);
    await expect(viewRow(page).getByRole('link', { name: 'Hub', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(viewRow(page).getByRole('link', { name: 'Tài khoản', exact: true })).not.toHaveAttribute('aria-current', 'page');
  });

  test('SPEC-6/AC-158 thanh trên cao 60px ở 1280 và 56px ở 375, nền surface, không dải brand-gradient 2px bên dưới; mục hiện tại nền #fbeadf chữ #8a3b1c', async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const bar = page.locator('header.session-bar');
    await expect(bar).toBeVisible();
    expect((await box(bar)).height).toBe(testInfo.project.name.endsWith('w1280') ? 60 : 56);
    const look = await bar.evaluate((element) => {
      const style = getComputedStyle(element);
      const after = getComputedStyle(element, '::after');
      return { background: style.backgroundColor, image: style.backgroundImage, after: after.content, afterHeight: after.height, afterImage: after.backgroundImage };
    });
    const surface = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--surface)';
      document.body.append(probe);
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    });
    expect(look.background).toBe(surface);
    expect(look.image).toBe('none');
    expect(look.afterImage).toBe('none');
    const current = wide(page) ? sidebar(page).locator('a[aria-current="page"]') : viewRow(page).locator('a[aria-current="page"]');
    await expect(current).toHaveText(['Tài khoản']);
    expect(await current.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color, getComputedStyle(element).boxShadow])).toEqual(['rgb(251, 234, 223)', 'rgb(138, 59, 28)', 'none']);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-158') });
  });

  test('SPEC-6/AC-40 ở /admin/hubs "Hub" là trang hiện tại, "Tài khoản" không: ở 1280 sidebar bảy mục nằm trong khung nhìn, ở 375 hàng chọn view bảy mục và "Hub" nằm trong khung nhìn; không cuộn ngang', async ({ page }) => {
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
    const menu = wide(page) ? sidebar(page) : viewRow(page);
    await expect(menu.locator('a')).toHaveText(MENU);
    await expect(menu.locator('a[aria-current="page"]')).toHaveText(['Hub']);
    const { width, height } = page.viewportSize()!;
    if (wide(page)) for (const link of await menu.locator('a').all()) expect((await box(link)).y + (await box(link)).height).toBeLessThanOrEqual(height);
    const hub = await box(menu.getByRole('link', { name: 'Hub', exact: true }));
    expect(hub.x).toBeGreaterThanOrEqual(0);
    expect(hub.x + hub.width).toBeLessThanOrEqual(width);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-40') });
    await checkAxe(page, 'SPEC-6-AC-40');
  });

  test('SPEC-6/AC-57 admin ở /admin/hubs bấm mục "Quản trị" của bộ chuyển ứng dụng: /admin/accounts mở, "Quản trị" là mục mở, sidebar là bảy mục quản trị', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
    await appItems(page).filter({ hasText: 'Quản trị' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(appItems(page).filter({ hasText: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    await expect(sidebar(page).locator('a')).toHaveText(MENU);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-57') });
    await checkAxe(page, 'SPEC-6-AC-57');
  });

  test('SPEC-6/AC-58 phiên alias ở /inbox: bộ chuyển ứng dụng (1280) và thanh dưới (375) không có "Quản trị"', async ({ page }) => {
    await mockApi(page);
    await page.goto('/inbox');
    await expect(appItems(page)).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(page.getByText('Quản trị', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-58') });
    await checkAxe(page, 'SPEC-6-AC-58');
  });

  test('SPEC-6/AC-23 phiên alias mở /admin: về /inbox, không có menu quản trị và bộ chuyển ứng dụng không có "Quản trị"', async ({ page }) => {
    await mockApi(page);
    const calls = countCalls(page, '/api/admin');
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(appItems(page)).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(page.getByRole('link', { name: 'Tài khoản', exact: true })).toHaveCount(0);
    await expect(page.getByText('Quản trị', { exact: true })).toHaveCount(0);
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-23') });
    await checkAxe(page, 'SPEC-6-AC-23');
  });

  test('SPEC-6/AC-59 phiên alias mở bốn trang quản trị mới: mỗi lần về /inbox, 0 lời gọi API quản trị, không có nút của các trang đó', async ({ page }) => {
    await mockApi(page);
    const calls = countCalls(page, '/api/admin');
    for (const path of NEW_PAGES) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/inbox$/);
      for (const name of ['Tạo admin', 'Kiểm delegation', 'Xem trước', 'Gửi', 'Chạy đối soát']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-59') });
    await checkAxe(page, 'SPEC-6-AC-59');
  });

  test('SPEC-6/AC-114 chưa đăng nhập mở /admin/upgrades: trang đăng nhập, 0 lời gọi API quản trị; đăng nhập bằng admin thì /admin/upgrades mở', async ({ page }) => {
    await mockAdmin(page);
    let signedIn = false;
    await page.route('**/api/auth/session', (route) =>
      signedIn
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] }) })
        : route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"UNAUTHENTICATED"}' }),
    );
    await page.route('**/api/auth/login', (route) => {
      signedIn = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'admin', displayName: 'Quản trị', mustChangePassword: false, resetNotices: [] }) });
    });
    const calls = countCalls(page, '/api/admin');
    await page.goto('/admin/upgrades');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Địa chỉ email')).toBeVisible();
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-114') });
    await checkAxe(page, 'SPEC-6-AC-114');
    await page.getByLabel('Địa chỉ email').fill('qt@example.test');
    await page.getByLabel('Mật khẩu').fill('Mat-khau-1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/admin\/upgrades$/);
    await expect(page.getByRole('heading', { name: 'Nâng cấp alias' })).toBeVisible();
  });

  test('SPEC-6/AC-115 phiên alias mở /admin/reconciliation: về /inbox, 0 lời gọi API đối soát', async ({ page }) => {
    await mockApi(page);
    const calls = countCalls(page, '/api/admin/reconciliation');
    await page.goto('/admin/reconciliation');
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(appItems(page)).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-115') });
    await checkAxe(page, 'SPEC-6-AC-115');
  });

  test('SPEC-6/AC-127 admin ở /admin/accounts rộng 1280: bốn mục, ba mục đầu mờ; rê chuột hiện chú thích; bấm không đổi trang; Tab tới Lịch cũng hiện chú thích', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const items = appItems(page);
    await expect(items).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    for (const index of [0, 1, 2]) {
      await expect(items.nth(index)).toHaveAttribute('aria-disabled', 'true');
      expect(Number(await items.nth(index).evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);
    }
    expect(Number(await items.nth(3).evaluate((element) => getComputedStyle(element).opacity))).toBe(1);
    const hint = page.getByRole('tooltip');
    await expect(hint).toBeHidden();
    await items.nth(0).hover();
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(HINT);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-127') });
    await checkAxe(page, 'SPEC-6-AC-127');
    await press(items.nth(0));
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await page.mouse.move(900, 400);
    await items.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(items.nth(1)).toBeFocused();
    await expect(hint).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-127-focus') });
    await checkAxe(page, 'SPEC-6-AC-127-focus');
  });

  test('SPEC-6/AC-128 admin ở /admin/accounts rộng 375: thanh dưới bốn mục; bấm Thư, Lịch, Drive, Drive lại: không đổi trang, đúng một dòng 14px ngay trên thanh dưới, nội dung không dịch chuyển; không ☰', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const items = appItems(page);
    await expect(items).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    await expect(items.nth(3)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    const heading = page.getByRole('heading', { name: 'Tài khoản', exact: true });
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    const before = await box(heading);
    for (const index of [0, 1, 2, 2]) {
      await press(items.nth(index));
      await expect(page).toHaveURL(/\/admin\/accounts$/);
      await expect(note(page).locator('visible=true')).toHaveCount(1);
      await expect(note(page)).toHaveText(HINT);
      const [line, bar] = [await box(note(page)), await box(page.locator('.app-bottom-nav'))];
      expect(await note(page).evaluate((element) => getComputedStyle(element).fontSize)).toBe('14px');
      expect(Math.abs(line.y + line.height - bar.y)).toBeLessThanOrEqual(1);
      expect(line.x).toBeGreaterThanOrEqual(0);
      expect(line.x + line.width).toBeLessThanOrEqual(375);
      // Một dòng chữ: chiều cao không quá hai lần cỡ chữ và chữ không tràn ra ngoài dòng.
      expect(await note(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      expect(await box(heading)).toEqual(before);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-128') });
    await checkAxe(page, 'SPEC-6-AC-128');
  });

  test('SPEC-6/AC-136 admin ở /admin/hubs rộng 1280: ☰ ẩn rồi hiện sidebar và giữ khi đổi trang; tải lại và qua ngưỡng 768 xuống rồi lên thì sidebar hiện', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    const toggle = page.getByRole('button', { name: '☰' });
    await expect(sidebar(page)).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const wideContent = (await box(page.locator('.app-shell-content'))).width;
    await toggle.click();
    await expect(sidebar(page)).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await box(page.locator('.app-shell-content'))).width).toBeGreaterThan(wideContent);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-136') });
    await appItems(page).filter({ hasText: 'Quản trị' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(sidebar(page)).toBeHidden();
    await toggle.click();
    await expect(sidebar(page)).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(sidebar(page)).toBeHidden();
    await page.reload();
    await expect(sidebar(page)).toBeVisible();
    await toggle.click();
    await expect(sidebar(page)).toBeHidden();
    await page.setViewportSize({ width: 700, height: 720 });
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(sidebar(page)).toBeVisible();
    await checkAxe(page, 'SPEC-6-AC-136');
  });

  test('SPEC-6/AC-137 admin ở 375 mở /admin/audit: hàng chọn view bảy mục, "Nhật ký audit" trong khung nhìn; Tab qua bảy mục, Enter ở "Thông báo" mở /admin/announcements; không danh sách thả', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/audit');
    await expect(page.getByRole('heading', { name: 'Nhật ký audit', exact: true })).toBeVisible();
    const row = viewRow(page);
    await expect(row.locator('a')).toHaveText(MENU);
    const audit = await box(row.getByRole('link', { name: 'Nhật ký audit', exact: true }));
    expect(audit.x).toBeGreaterThanOrEqual(0);
    expect(audit.x + audit.width).toBeLessThanOrEqual(375);
    expect(await row.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-137') });
    await checkAxe(page, 'SPEC-6-AC-137');
    await row.locator('a').first().focus();
    const order: string[] = [];
    for (let index = 0; index < 7; index++) {
      order.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
      await page.keyboard.press('Tab');
    }
    expect(order).toEqual(MENU);
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await row.getByRole('link', { name: 'Thông báo', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/admin\/announcements$/);
    await expect(row.locator('a[aria-current="page"]')).toHaveText(['Thông báo']);
    await noHorizontalScroll(page);
  });

  for (const [lang, labels, title] of [
    ['vi', MENU, 'Chuyển nhân viên thành alias'],
    ['en', MENU_EN, 'Employee to alias'],
  ] as const) {
    test(`SPEC-6/AC-138 admin ở 375 mở /admin/conversions (${lang}): hàng chọn view bảy nhãn, mỗi nhãn một dòng không cắt, "${title}" là trang hiện tại trong khung nhìn, tiêu đề dưới hàng`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'w375');
      await prefs(page, { lang });
      await mockAdmin(page);
      await page.goto('/admin/conversions');
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      const row = viewRow(page);
      await expect(row.locator('a')).toHaveText([...labels]);
      const heights = await Promise.all((await row.locator('a').all()).map(async (link) => (await box(link)).height));
      expect(new Set(heights).size).toBe(1);
      for (const link of await row.locator('a').all()) expect(await link.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      const current = row.locator('a[aria-current="page"]');
      await expect(current).toHaveText([title]);
      const currentBox = await box(current);
      expect(currentBox.x).toBeGreaterThanOrEqual(0);
      expect(currentBox.x + currentBox.width).toBeLessThanOrEqual(375);
      expect((await box(page.getByRole('heading', { name: title, exact: true }))).y).toBeGreaterThanOrEqual((await box(row)).y + (await box(row)).height);
      await noHorizontalScroll(page);
      await page.screenshot({ path: shot(page, `SPEC-6-AC-138-${lang}`) });
      await checkAxe(page, `SPEC-6-AC-138-${lang}`);
    });
  }

  test('SPEC-6/AC-139 admin ở /admin/accounts rộng 375: bấm Thư rồi vùng nội dung, Lịch rồi Esc, Drive rồi Quản trị đều tắt dòng; bấm Quản trị chỉ tắt dòng, 0 lời gọi API danh sách', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const items = appItems(page);
    await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toBeVisible();
    await press(items.nth(0));
    await expect(note(page)).toHaveText(HINT);
    await expect(note(page)).toBeVisible();
    // Dòng không tự tắt khi chờ.
    await page.waitForTimeout(1500);
    await expect(note(page)).toBeVisible();
    await page.getByRole('heading', { name: 'Tài khoản', exact: true }).click();
    await expect(note(page)).toBeHidden();
    await press(items.nth(1));
    await expect(note(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(note(page)).toBeHidden();
    await press(items.nth(2));
    await expect(note(page)).toBeVisible();
    const calls = countCalls(page, '/api/admin/accounts');
    await items.nth(3).click();
    await expect(note(page)).toBeHidden();
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await page.waitForTimeout(300);
    expect(calls).toEqual([]);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-139') });
    await checkAxe(page, 'SPEC-6-AC-139');
  });

  test('SPEC-6/AC-140 admin tiếng Anh: ở 375 Tab tới Lịch hiện đúng một dòng, Tab tới Quản trị thì tắt; ở 1280 rê chuột lên Thư hiện cùng câu; ba mục mờ nhận focus', async ({ page }, testInfo) => {
    await prefs(page, { lang: 'en' });
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const items = appItems(page);
    await expect(items).toHaveText(['Mail', 'Calendar', 'Drive', 'Admin']);
    if (wide(page)) {
      await logoSettled(items.nth(0));
      await items.nth(0).hover();
      await expect(note(page)).toBeVisible();
      await expect(note(page)).toHaveText(HINT_EN);
      return;
    }
    await items.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(items.nth(1)).toBeFocused();
    await expect(note(page).locator('visible=true')).toHaveCount(1);
    await expect(note(page)).toHaveText(HINT_EN);
    expect(await note(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.keyboard.press('Tab');
    await expect(items.nth(2)).toBeFocused();
    await expect(note(page).locator('visible=true')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(items.nth(3)).toBeFocused();
    await expect(note(page)).toBeHidden();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-140') });
    await checkAxe(page, 'SPEC-6-AC-140');
  });

  test('SPEC-6/AC-141 admin ở /admin/hubs rộng 375 bấm "Quản trị" ở thanh dưới: /admin/accounts mở, "Quản trị" vẫn là mục mở, "Tài khoản" là trang hiện tại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page);
    await page.goto('/admin/hubs');
    await expect(page.getByRole('heading', { name: 'Hub', exact: true })).toBeVisible();
    await appItems(page).filter({ hasText: 'Quản trị' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(appItems(page).filter({ hasText: 'Quản trị' })).toHaveAttribute('aria-current', 'page');
    await expect(viewRow(page).locator('a[aria-current="page"]')).toHaveText(['Tài khoản']);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-141') });
    await checkAxe(page, 'SPEC-6-AC-141');
  });

  test('SPEC-6/AC-142 admin ở 375 với 51 tài khoản cuộn tới cuối: "Trang sau" nằm trên thanh dưới 60px, cách mép trên thanh dưới ít nhất 16px và bấm được', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page, manyAccounts);
    await page.goto('/admin/accounts');
    await expect(page.getByText('Trang 1 (51 tài khoản)')).toBeVisible();
    await scrollToEnd(page);
    const next = page.getByRole('button', { name: 'Trang sau' });
    const [button, bar] = [await box(next), await box(page.locator('.app-bottom-nav'))];
    expect(bar.height).toBe(60);
    expect(button.y + button.height).toBeLessThanOrEqual(bar.y - 16);
    expect(page.viewportSize()!.height - (button.y + button.height)).toBeGreaterThanOrEqual(72);
    expect(await hitsItself(next)).toBe(true);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-142') });
    await checkAxe(page, 'SPEC-6-AC-142');
    await next.click();
    await expect(page.getByText('Trang 2 (51 tài khoản)')).toBeVisible();
  });

  test('SPEC-6/AC-147 admin ở 375, chế độ Sáng: thanh trên 56px chỉ logo và nút menu tài khoản, không nút sáng/tối; chọn "Tối" ở nhóm "Giao diện" thì giao diện tối ngay', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await page.emulateMedia({ colorScheme: 'light' });
    await prefs(page, { theme: 'light' });
    await mockAdmin(page);
    await page.goto('/admin/accounts');
    const bar = page.locator('header.session-bar');
    expect((await box(bar)).height).toBe(56);
    await expect(bar.locator('a, button')).toHaveCount(2);
    await expect(bar.locator('a.session-bar-brand')).toBeVisible();
    await expect(bar.locator('[data-session-part="menu"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
    await bar.locator('[data-session-part="menu"]').click();
    const group = page.getByRole('group', { name: 'Giao diện' });
    await expect(group.getByRole('menuitemradio')).toHaveText(['✓Sáng', 'Tối', 'Theo hệ thống']);
    await group.getByRole('menuitemradio', { name: /Tối/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    // Chọn xong menu đóng; mở lại thì "Tối" có dấu chọn.
    await bar.locator('[data-session-part="menu"]').click();
    await expect(group.getByRole('menuitemradio', { name: /Tối/ })).toContainText('✓');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-147') });
    await checkAxe(page, 'SPEC-6-AC-147');
  });

  test('SPEC-6/AC-148 admin ở 375, 51 tài khoản: bấm Thư hiện dòng 14px ngay trên thanh dưới; cuộn tới cuối thì "Trang sau" nằm hẳn trên dòng, cách ít nhất 16px, không bị che; bấm "Trang sau" lần đầu chỉ tắt dòng, lần sau sang trang 2', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAdmin(page, manyAccounts);
    await page.goto('/admin/accounts');
    await expect(page.getByText('Trang 1 (51 tài khoản)')).toBeVisible();
    await press(appItems(page).nth(0));
    await expect(note(page)).toHaveText(HINT);
    await expect(note(page)).toBeVisible();
    expect(await note(page).evaluate((element) => getComputedStyle(element).fontSize)).toBe('14px');
    const [line, bar] = [await box(note(page)), await box(page.locator('.app-bottom-nav'))];
    expect(Math.abs(line.y + line.height - bar.y)).toBeLessThanOrEqual(1);
    await scrollToEnd(page);
    const next = page.getByRole('button', { name: 'Trang sau' });
    const button = await box(next);
    const lineNow = await box(note(page));
    expect(button.y + button.height).toBeLessThanOrEqual(lineNow.y - 16);
    expect(await hitsItself(next)).toBe(true);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-148') });
    await checkAxe(page, 'SPEC-6-AC-148');
    const calls = countCalls(page, '/api/admin/accounts');
    await next.click();
    await expect(note(page)).toBeHidden();
    await expect(page.getByText('Trang 1 (51 tài khoản)')).toBeVisible();
    await page.waitForTimeout(300);
    expect(calls).toEqual([]);
    await next.click();
    await expect(page.getByText('Trang 2 (51 tài khoản)')).toBeVisible();
  });

  for (const [width, height] of [
    [820, 1180],
    [1366, 1024],
  ] as const) {
    test.describe(`cảm ứng ${width}`, () => {
      test.use({ hasTouch: true, viewport: { width, height } });

      test(`SPEC-6/AC-149 admin ở /admin/accounts, màn hình cảm ứng ${width}: chạm Thư hiện dòng dưới mục, không đổi trang; chạm vùng nội dung tắt dòng và không kích hoạt nút bên dưới; dòng đủ tương phản 4.5:1`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'w1280');
        await mockAdmin(page);
        await page.goto('/admin/accounts');
        const items = appItems(page);
        await expect(items).toHaveText(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
        await logoSettled(items.nth(0));
        await items.nth(0).tap({ force: true });
        await expect(note(page)).toBeVisible();
        await expect(note(page)).toHaveText(HINT);
        await expect(page).toHaveURL(/\/admin\/accounts$/);
        const [item, line] = [await box(items.nth(0)), await box(note(page))];
        expect(line.y).toBeGreaterThanOrEqual(item.y + item.height - 1);
        await page.screenshot({ path: shot(page, 'SPEC-6-AC-149') });
        // Kiểm tương phản bỏ qua ba mục mờ và áp cho dòng chú thích.
        const results = await new AxeBuilder({ page }).withRules(['color-contrast']).exclude('.app-nav-item-disabled').analyze();
        expect(results.violations).toEqual([]);
        // Tỷ lệ chữ và nền của chính dòng (nền của dòng là màu đặc nên không cần trộn).
        const ratio = await note(page).evaluate((element) => {
          const channels = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
          const luminance = (color: string) => {
            const [r, g, b] = channels(color).map((value) => ((value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const style = getComputedStyle(element);
          const [light, dark] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
          return (light! + 0.05) / (dark! + 0.05);
        });
        expect(ratio).toBeGreaterThanOrEqual(4.5);
        await checkAxe(page, 'SPEC-6-AC-149');
        // Chạm vào nút chính "Tạo alias" khi dòng đang hiện chỉ tắt dòng, không mở hộp thoại.
        await page.getByRole('button', { name: 'Tạo alias' }).tap();
        await expect(note(page)).toBeHidden();
        await expect(page.getByRole('dialog')).toHaveCount(0);
      });
    });
  }
});
