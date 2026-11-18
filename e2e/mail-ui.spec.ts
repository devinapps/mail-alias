import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockApi, thread, type MockThread } from './support/mock-api';

// PLAN-6/TK-03: khung ứng dụng mail theo hai bề rộng (SPEC-5/R-01). Ảnh chụp đặt tên theo AC cho ui-review.
// Tên ảnh kèm bề rộng của trang (w375, w1280) để ui-review đối chiếu từng AC ở từng bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const views = ['Inbox', 'Sent', 'Spam', 'Trash', 'Imported'];

// PLAN-6/TK-21, SPEC-5/R-17: khung ba cột; Drive và Lịch trả dữ liệu từ fixture của contract.
const fixtureBody = (name: string) => (JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as { body: unknown }).body;
const fulfillFixture = (name: string) => (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureBody(name)) });
const mockAppsApi = async (page: Page) => {
  await page.route('**/api/drive/usage', fulfillFixture('drive-usage.response'));
  await page.route('**/api/drive/items?**', fulfillFixture('drive-list.response'));
  await page.route(/\/api\/calendar\//, fulfillFixture('calendar-events.response'));
};
const toggle = (page: Page) => page.getByRole('button', { name: '☰' });
const rail = (page: Page) => page.getByRole('navigation', { name: 'Ứng dụng' });
const mailMenu = (page: Page) => page.getByRole('navigation', { name: 'Các danh sách thư' });
const noScrollX = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
const ACCENT_SOFT = ['rgb(255, 244, 237)', 'rgb(154, 52, 18)'];
// Logo tải từ inapps.net: chờ ảnh tải xong trước khi chụp.
const logoLoaded = (page: Page) => expect.poll(() => page.locator('header img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
const colors = (locator: Locator) => locator.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color]);
// PLAN-6/TK-22 (SRC-73): kiểu chung của nút tạo, cột nội dung, khung danh sách và tiêu đề ở ba ứng dụng.
const style = (locator: Locator, props: string[]) => locator.evaluate((element, names) => names.map((name) => getComputedStyle(element).getPropertyValue(name)), props);
const CREATE = ['background-color', 'color', 'border-top-left-radius', 'height', 'font-weight', 'font-size'];
const CARD = ['background-color', 'border-top-width', 'border-top-color', 'border-top-left-radius'];
const TITLE = ['font-size', 'font-weight', 'color'];
const createLooks = async (button: Locator) => {
  await expect(button.locator('svg.lucide-plus')).toHaveCount(1);
  expect(await button.evaluate((el) => el.firstElementChild?.matches('svg.lucide-plus'))).toBe(true);
  return style(button, CREATE);
};

test.describe('khung ứng dụng mail', () => {
  test('SPEC-5/AC-01 ở 1280: cột menu có nút Soạn thư rồi năm view đúng thứ tự, Inbox đang chọn; ô tìm ở thanh trên; không có thanh dưới', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const menu = mailMenu(page);
    await expect(menu.getByRole('link')).toHaveText(['Soạn thư', ...views]);
    await expect(menu.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('header.session-bar').getByRole('searchbox', { name: 'Tìm thư' })).toBeVisible();
    for (const element of await page.locator('nav, a').all()) expect(await element.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-01') });
  });

  test('SPEC-5/AC-02 ở 375: không có thanh dưới, nút Soạn thư nổi hay cột menu; ☰ mở ngăn kéo có Soạn thư rồi năm view, Inbox đang chọn', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
    await expect(mailMenu(page)).toHaveCount(0);
    await expect(rail(page)).toBeHidden();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-02') });
    await toggle(page).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link')).toHaveText(['Soạn thư', ...views]);
    await expect(drawer.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-02-drawer') });
  });

  test('SPEC-5/AC-19 phiên admin mở /mail: chuyển về /admin, không có cột menu, ngăn kéo thư hay nút Soạn thư', async ({ page }) => {
    await mockApi(page, { role: 'admin' });
    await page.goto('/mail');
    // SPEC-5/AC-19 chuyển về /admin; SPEC-6/R-12 cho /admin chuyển tiếp tới /admin/accounts.
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-19') });
    // SPEC-6/R-01: khung quản trị có nút ☰ của menu quản trị; bấm nó không mở ngăn kéo thư.
    await page.getByRole('button', { name: '☰' }).click();
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
  });

  test('SPEC-5/AC-48 ở 1280: cột icon 72px (ba mục icon 24px, nhãn dưới, tên khi di chuột, Hộp thư nền #fff4ed chữ #9a3412), cột menu 256px, nội dung Inbox, một thanh trên', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    // SRC-75: không hiện tiêu đề "Hộp thư" hay "Inbox" phía trên danh sách; tiêu đề chỉ còn cho trình đọc màn hình.
    await expect(page.getByRole('heading', { level: 1, name: 'Hộp thư' })).toBeAttached();
    for (const heading of [page.getByRole('heading', { level: 1, name: 'Hộp thư' }), page.getByRole('heading', { level: 2, name: 'Inbox' })]) {
      expect((await heading.boundingBox())!.height).toBeLessThanOrEqual(1);
    }
    const railBox = (await rail(page).boundingBox())!;
    expect(railBox.x).toBe(0);
    expect(railBox.width).toBe(72);
    const apps = rail(page).getByRole('link');
    await expect(apps).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    for (const [index, name] of ['Hộp thư', 'Lịch', 'Drive'].entries()) {
      const app = apps.nth(index);
      await expect(app).toHaveAttribute('title', name);
      const icon = (await app.locator('svg').boundingBox())!;
      expect(icon.width).toBe(24);
      expect((await app.locator('.app-nav-label').boundingBox())!.y).toBeGreaterThan(icon.y + icon.height - 1);
    }
    expect(await colors(apps.first())).toEqual(ACCENT_SOFT);
    const menuBox = (await mailMenu(page).boundingBox())!;
    expect(menuBox.x).toBe(72);
    expect(menuBox.width).toBe(256);
    expect(await colors(mailMenu(page).getByRole('link', { name: 'Inbox' }))).toEqual(ACCENT_SOFT);
    expect((await page.getByRole('listitem').first().boundingBox())!.x).toBeGreaterThanOrEqual(72 + 256);
    const header = page.locator('header');
    await expect(header).toHaveCount(1);
    for (const part of [toggle(page), header.getByRole('link', { name: 'InApps' }), header.getByRole('searchbox', { name: 'Tìm thư' }), header.locator('[data-session-part="menu"]')]) await expect(part).toBeVisible();
    // PLAN-6/TK-22 (SRC-73): ô tìm bắt đầu thẳng mép trái cột nội dung (72 + 256) và giữ vị trí khi thu gọn cột menu.
    const search = header.getByRole('searchbox', { name: 'Tìm thư' });
    expect((await search.boundingBox())!.x).toBe(72 + 256);
    expect((await page.locator('.app-shell-content').boundingBox())!.x).toBe(72 + 256);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(247, 247, 247)']);
    expect(await style(page.locator('ul.thread-list-rows'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(229, 229, 229)', '8px']);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-48') });
    await toggle(page).click();
    await expect(mailMenu(page)).toHaveCount(0);
    expect((await search.boundingBox())!.x).toBe(72 + 256);
  });

  test('SPEC-5/AC-49 ở 1280: Lịch có cột menu chỉ "Tạo sự kiện", không ô tìm; Drive có New, bốn view, thanh dung lượng cuối cột, ô tìm Drive nhận phím /', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    const mailCreate = await createLooks(mailMenu(page).getByRole('link', { name: 'Soạn thư' }));
    expect(mailCreate.slice(0, 3)).toEqual(['rgb(63, 64, 64)', 'rgb(255, 255, 255)', '9999px']);
    await rail(page).getByRole('link', { name: 'Lịch' }).click();
    const calendarMenu = page.getByRole('navigation', { name: 'Lịch' });
    await expect(calendarMenu.getByRole('button')).toHaveText(['Tạo sự kiện']);
    expect(await createLooks(calendarMenu.getByRole('button', { name: 'Tạo sự kiện' }))).toEqual(mailCreate);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(247, 247, 247)']);
    expect(await style(page.locator('.cal-grid'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(229, 229, 229)', '8px']);
    // SRC-75: Hộp thư không còn tiêu đề hiện; Lịch và Drive cùng kiểu tiêu đề.
    const calendarTitle = await style(page.locator('.cal-title'), TITLE);
    await expect(calendarMenu.getByRole('link')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49-calendar') });
    await rail(page).getByRole('link', { name: 'Drive' }).click();
    const driveMenu = page.getByRole('navigation', { name: 'Drive' });
    await expect(driveMenu.getByRole('button', { name: 'New' })).toBeVisible();
    expect(await createLooks(driveMenu.getByRole('button', { name: 'New' }))).toEqual(mailCreate);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(247, 247, 247)']);
    await expect(driveMenu.getByRole('link')).toHaveText(['My Drive', 'Recent', 'Starred', 'Trash']);
    const usage = driveMenu.getByRole('progressbar');
    await expect(usage).toBeVisible();
    expect((await usage.boundingBox())!.y).toBeGreaterThan((await driveMenu.getByRole('link', { name: 'Trash' }).boundingBox())!.y);
    const box = page.locator('header.session-bar').getByRole('searchbox');
    await expect(box).toBeVisible();
    await page.getByText('Báo cáo').first().waitFor();
    await page.keyboard.press('/');
    await expect(box).toBeFocused();
    expect((await box.boundingBox())!.x).toBe(72 + 256);
    expect(await style(page.locator('.drive-list'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(229, 229, 229)', '8px']);
    expect(await style(page.locator('.drive-breadcrumb li').last(), TITLE)).toEqual(calendarTitle);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49') });
  });

  test('SPEC-5/AC-50 ở 1280: bấm ☰ thì cột menu ẩn, cột icon và nội dung còn, nội dung rộng ra; bấm lần nữa thì hiện lại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const row = page.getByRole('listitem').first();
    const before = (await row.boundingBox())!.width;
    await toggle(page).click();
    await expect(mailMenu(page)).toHaveCount(0);
    await expect(rail(page)).toBeVisible();
    await expect(row).toBeVisible();
    expect((await row.boundingBox())!.width).toBeGreaterThan(before);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-50') });
    await toggle(page).click();
    await expect(mailMenu(page)).toBeVisible();
  });

  test('SPEC-5/AC-54 ở 1280: cột menu đã ẩn vẫn ẩn sau khi đổi view và đổi ứng dụng (cả thanh dung lượng); ☰ aria-expanded="false"; tải lại thì hiện lại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.goto('/inbox');
    await toggle(page).click();
    await expect(mailMenu(page)).toHaveCount(0);
    // Đổi view Sent: mở lại cột menu không được, nên đổi qua địa chỉ trong trang (không tải lại).
    await page.evaluate(() => {
      window.history.pushState({}, '', '/mail/sent');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page.getByRole('heading', { level: 2, name: 'Sent' })).toBeVisible();
    await expect(mailMenu(page)).toHaveCount(0);
    await rail(page).getByRole('link', { name: 'Drive' }).click();
    await expect(page).toHaveURL(/\/drive/);
    await expect(page.getByRole('navigation', { name: 'Drive' })).toHaveCount(0);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-54') });
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Drive' })).toBeVisible();
  });

  test('SPEC-5/AC-51 ở 375: không có cột icon, cột menu, thanh dưới hay nút Soạn thư nổi; thanh trên có ☰, logo, ô "Tìm thư"; danh sách hết bề rộng, không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await expect(rail(page)).toBeHidden();
    await expect(mailMenu(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
    const header = page.locator('header.session-bar');
    for (const part of [toggle(page), header.getByRole('link', { name: 'InApps' }), header.getByRole('searchbox', { name: 'Tìm thư' })]) await expect(part).toBeVisible();
    expect((await page.locator('.mail-content').boundingBox())!.width).toBeGreaterThanOrEqual(375 - 2 * 16 - 1);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-51') });
  });

  test('SPEC-5/AC-52 ở 375: ☰ mở ngăn kéo có ba ứng dụng và menu Hộp thư; bấm "Sent" thì ngăn kéo đóng và hiện Sent', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await toggle(page).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('navigation', { name: 'Ứng dụng' }).getByRole('link')).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(drawer.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link')).toHaveText(['Soạn thư', ...views]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-52') });
    await drawer.getByRole('link', { name: 'Sent' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Sent' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-52-sent') });
  });

  test('SPEC-5/AC-55 ở 375: ngăn kéo nhận tiêu điểm, aria-expanded="true"; Escape, lớp phủ, "Soạn thư", icon Lịch đều đóng và trả tiêu điểm về ☰', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.goto('/inbox');
    const drawer = page.getByRole('dialog');
    const openDrawer = async () => {
      await toggle(page).click();
      await expect(drawer).toBeVisible();
      expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    };
    await openDrawer();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-55') });
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await openDrawer();
    await page.getByTestId('app-shell-overlay').click({ position: { x: 360, y: 400 } });
    await expect(drawer).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await openDrawer();
    await drawer.getByRole('link', { name: 'Soạn thư' }).click();
    await expect(page).toHaveURL(/\/mail\/compose/);
    await expect(drawer).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await openDrawer();
    await drawer.getByRole('link', { name: 'Lịch' }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await expect(drawer).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
  });

  test('SPEC-5/AC-56 ở 375, tên 80 ký tự: ☰, logo, nút tài khoản (cắt một dòng) ở hàng đầu; ô tìm ở hàng hai rộng hết khung nhìn ở /inbox và /drive; không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'N'.repeat(80), role: 'alias', mustChangePassword: false, resetNotices: [] }) }),
    );
    for (const [path, name] of [['/inbox', 'SPEC-5-AC-56'], ['/drive', 'SPEC-5-AC-56-drive']]) {
      await page.goto(path);
      const header = page.locator('header.session-bar');
      const box = header.getByRole('searchbox');
      await expect(box).toBeVisible();
      const middle = async (locator: Locator) => {
        const rect = (await locator.boundingBox())!;
        return rect.y + rect.height / 2;
      };
      const account = header.locator('[data-session-part="menu"]');
      const row = await middle(account);
      expect(Math.abs((await middle(toggle(page))) - row)).toBeLessThanOrEqual(4);
      expect(Math.abs((await middle(header.getByRole('link', { name: 'InApps' }))) - row)).toBeLessThanOrEqual(4);
      const accountBox = (await account.boundingBox())!;
      expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(375);
      const search = (await box.boundingBox())!;
      expect(search.y).toBeGreaterThanOrEqual(accountBox.y + accountBox.height);
      expect(search.width).toBeGreaterThanOrEqual(375 - 2 * 16 - 1);
      expect(await header.locator('[data-session-part="name"]').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await noScrollX(page);
      await logoLoaded(page);
      await page.screenshot({ path: shot(page, name) });
    }
  });

  test('SPEC-5/AC-53 /calendar ở 1280 và 375: thanh trên không có ô tìm kiếm', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.goto('/calendar');
    await expect(toggle(page)).toBeVisible();
    await expect(page.locator('header.session-bar').getByRole('link', { name: 'InApps' })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-53') });
  });
});

// PLAN-6/TK-04: các trạng thái của danh sách thư (SPEC-5/R-02, R-08).
const many = (count: number): MockThread[] => Array.from({ length: count }, (_, i) => thread(i + 1));

test.describe('danh sách thư', () => {
  test('SPEC-5/AC-04 đang tải hiện 5 dòng skeleton, khi API trả lời hiện 3 dòng thư', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { threads: async () => (await gate, { threads: many(3), nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-04') });
    release();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-04-loaded') });
  });

  test('SPEC-5/AC-05 Inbox rỗng: câu giải thích riêng của Inbox, không có nút trong vùng danh sách ngoài "Làm mới"', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [], nextCursor: null }) });
    await page.goto('/inbox');
    const empty = page.getByText('Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây.');
    await expect(empty).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await expect(page.locator('.thread-list button')).toHaveText(['Làm mới']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-05') });
  });

  test('SPEC-5/AC-06 lần tải đầu lỗi: banner lỗi có nút Thử lại, 0 dòng thư; AC-07 bấm Thử lại thì có 3 dòng', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { threads: async () => (++calls === 1 ? 503 : (await gate, { threads: many(3), nextCursor: null })) });
    await page.goto('/inbox');
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-06') });
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-07-loading') });
    release();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-07') });
  });

  test('SPEC-5/AC-12 21 hội thoại: 20 dòng và Load more ở cuối; AC-08 Load more lỗi giữ 20 dòng và banner thay chỗ nút; AC-09 Thử lại ra 21 dòng', async ({ page }) => {
    let more = 0;
    await mockApi(page, {
      threads: (url) =>
        url.searchParams.get('cursor') === null
          ? { threads: many(20), nextCursor: 'c1' }
          : ++more === 1
            ? 503
            : { threads: [thread(21)], nextCursor: null },
    });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(20);
    const loadMore = page.getByRole('button', { name: 'Load more' });
    await expect(loadMore).toBeVisible();
    const lastRow = (await page.getByRole('listitem').last().boundingBox())!;
    expect((await loadMore.boundingBox())!.y).toBeGreaterThan(lastRow.y);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-12'), fullPage: true });

    await loadMore.click();
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-08'), fullPage: true });

    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(21);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-09'), fullPage: true });
  });

  test('SPEC-5/AC-12 bấm Load more: hiện 21 dòng và nút Load more biến mất', async ({ page }) => {
    await mockApi(page, { threads: (url) => (url.searchParams.get('cursor') === null ? { threads: many(20), nextCursor: 'c1' } : { threads: [thread(21)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(20);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(21);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-12-after'), fullPage: true });
  });

  test('SPEC-5/AC-10 đổi view: bấm Sent thì có 5 dòng skeleton rồi dữ liệu của Sent, mục Sent đang chọn', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, {
      threads: async (url) =>
        url.searchParams.get('view') === 'sent'
          ? (await gate, { threads: [thread(7, { subject: 'Thư đã gửi 7' })], nextCursor: null })
          : { threads: many(2), nextCursor: null },
    });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(2);
    // SPEC-5/R-17: ở 375 menu Hộp thư nằm trong ngăn kéo mở bằng ☰.
    if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: '☰' }).click();
    await page.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link', { name: 'Sent' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-10-loading') });
    release();
    await expect(page.getByText('Thư đã gửi 7')).toBeVisible();
    // Ở 375 ngăn kéo đã đóng khi chọn Sent; mở lại để thấy mục đang chọn.
    if (page.viewportSize()!.width < 768) await page.getByRole('button', { name: '☰' }).click();
    await expect(page.getByRole('link', { name: 'Sent' })).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-10') });
  });
});

// PLAN-6/TK-05: dòng thư cắt một dòng, ba tên người gửi rồi "+N" (SPEC-5/R-03).
test.describe('dòng thư', () => {
  test('SPEC-5/AC-11 tiêu đề 200 ký tự và snippet 300 ký tự mỗi cái đúng một dòng và bị cắt; AC-17 3 người không có +N, 4 người hiện +1', async ({ page }) => {
    await mockApi(page, {
      threads: () => ({
        threads: [
          thread(1, {
            subject: 'T'.repeat(200),
            snippet: 'S'.repeat(300),
            senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }],
            moreSenders: 2,
          }),
          thread(2, { senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 0 }),
          thread(3, { senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 1 }),
        ],
        nextCursor: null,
      }),
    });
    await page.goto('/inbox');
    const rows = page.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    for (const testId of ['subject', 'snippet']) {
      const cell = rows.nth(0).getByTestId(testId);
      const { height, lineHeight, clipped } = await cell.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
        clipped: element.scrollWidth > element.clientWidth,
      }));
      expect(height, `${testId} một dòng`).toBeLessThanOrEqual(lineHeight + 1);
      void clipped;
    }
    // SRC-60#L23 (PLAN-6/TK-18): tiêu đề và snippet chung một dòng `.thread-row-line`; chính dòng đó bị cắt bằng ellipsis.
    const line = rows.nth(0).locator('.thread-row-line');
    const shared = await line.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      clipped: element.scrollWidth > element.clientWidth,
    }));
    expect(shared.height, 'tiêu đề và snippet một dòng').toBeLessThanOrEqual(shared.lineHeight + 1);
    expect(shared.clipped, 'dòng tiêu đề và snippet bị cắt').toBe(true);
    await expect(rows.nth(0).getByTestId('senders')).toHaveText('An, Bình, Chi +2');
    await expect(rows.nth(1).getByTestId('senders')).toHaveText('An, Bình, Chi');
    await expect(rows.nth(2).getByTestId('senders')).toHaveText('An, Bình, Chi +1');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-11') });
  });
});

// PLAN-6/TK-06: màn hình hội thoại dùng cùng trạng thái tải và lỗi (SPEC-5/R-07).
test.describe('màn hình hội thoại', () => {
  const message = (id: string, expanded: boolean) => ({
    id,
    sent: false,
    internalDate: Date.now() - 3_600_000,
    sender: { name: `Người ${id}`, address: `${id}@example.test` },
    snippet: `Đoạn trích ${id}`,
    expanded,
    ...(expanded && { to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Báo giá tháng 10', content: `Nội dung ${id}`, attachments: [] }),
  });

  test('SPEC-5/AC-16 hội thoại: skeleton khi tải, banner lỗi có Thử lại, rồi 3 thẻ thư', async ({ page }) => {
    await mockApi(page);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    await page.route('**/api/mail/threads/T1?**', async (route) => {
      const call = ++calls;
      if (call === 1) await gate;
      if (call === 2) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [message('m1', false), message('m2', false), message('m3', true)] }) });
    });
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));

    await page.goto('/mail/thread/T1?view=inbox');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16-loading') });
    release();
    await expect(page.getByRole('article')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16') });

    await page.reload();
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16-error') });
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('article')).toHaveCount(3);
  });
  // PLAN-6/TK-12, SPEC-5/R-13 (0.5.0).
  test('SPEC-5/AC-35 thư đang mở có ba nút Reply, Reply all, Forward dưới nội dung, Reply nền #3f4040 chữ #ffffff, nằm trong khung nhìn', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/mail/threads/T1?**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [message('m1', false), message('m3', true)] }) }),
    );
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    await page.goto('/mail/thread/T1?view=inbox');
    const card = page.getByRole('article').nth(1);
    const content = card.getByTestId('content');
    await expect(content).toBeVisible();
    const contentBox = (await content.boundingBox())!;
    const viewport = page.viewportSize()!;
    for (const name of ['Reply', 'Reply all', 'Forward']) {
      const button = card.getByRole('button', { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(contentBox.y + contentBox.height - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await expect(card.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
    expect(await card.getByRole('button', { name: 'Reply', exact: true }).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(63, 64, 64)', 'rgb(255, 255, 255)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-35'), fullPage: true });
  });
});

// PLAN-6/TK-13, SPEC-5/R-14 (0.6.0): thẻ tệp đính kèm có nút Tải về.
test.describe('đính kèm', () => {
  const NAME = 'Dặn dò trước khi khám.pdf';
  const setup = async (page: import('@playwright/test').Page) => {
    await mockApi(page);
    const open = {
      id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'HR', address: 'hr@example.test' }, snippet: 'Dặn dò', expanded: true,
      to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Khám sức khỏe', content: 'Xem tệp đính kèm',
      attachments: [{ id: 'a1', name: NAME, size: 267_776, mimeType: 'application/pdf' }, { id: 'a2', name: 'anh.png', size: 12_288, mimeType: 'image/png' }],
    };
    await page.route('**/api/mail/threads/T1?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [open] }) }));
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/mail/messages/m1/attachments/a1/link', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: '/api/files/tok-a1' }) }));
    await page.route('**/api/files/tok-a1', (route) =>
      route.fulfill({ status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(NAME)}` }, body: '%PDF-1.4 test' }),
    );
    await page.goto('/mail/thread/T1?view=inbox');
  };

  test('SPEC-5/AC-37 tiêu đề "Đính kèm (2)" và hai thẻ: PDF có biểu tượng, tên, "261,5 KB", nút Tải về; thẻ không vượt khung nhìn', async ({ page }) => {
    await setup(page);
    await expect(page.getByText('Đính kèm (2)')).toBeVisible();
    const cards = page.getByTestId('attachment-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText(NAME);
    await expect(cards.nth(0)).toContainText('261,5 KB');
    await expect(cards.nth(0).locator('[data-kind="pdf"]')).toBeVisible();
    await expect(cards.nth(1).locator('[data-kind="image"]')).toBeVisible();
    const viewport = page.viewportSize()!;
    for (const index of [0, 1]) {
      const box = (await cards.nth(index).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await expect(cards.nth(index).getByRole('button', { name: 'Tải về' })).toBeVisible();
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-37'), fullPage: true });
  });

  // PLAN-6/TK-14, SPEC-5/R-15, R-16 (0.7.0).
  test('SPEC-5/AC-40 thanh trên có hai nút icon "Mark unread", "Chuyển vào Trash", icon cao 18px, title là tên', async ({ page }) => {
    await setup(page);
    for (const name of ['Mark unread', 'Chuyển vào Trash']) {
      const button = page.locator('.conversation-toolbar').getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('title', name);
      await expect(button).toHaveText('');
      const icon = (await button.locator('svg').boundingBox())!;
      expect(Math.round(icon.height)).toBe(18);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-40') });
  });

  test('SPEC-5/AC-42 đường kẻ #e5e5e5 tách nội dung với đính kèm, cách nhau không dưới 24px; thẻ tệp và Reply cách nhau không dưới 16px; nút cách nhau 8px', async ({ page }) => {
    await setup(page);
    const footer = page.locator('.message-card-footer');
    expect(await footer.evaluate((el) => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).borderTopColor])).toEqual(['1px', 'rgb(229, 229, 229)']);
    const content = (await page.getByTestId('content').boundingBox())!;
    const title = (await page.getByText('Đính kèm (2)').boundingBox())!;
    expect(title.y - (content.y + content.height)).toBeGreaterThanOrEqual(24);
    const grid = (await page.locator('.attachments-grid').boundingBox())!;
    const reply = (await page.getByRole('button', { name: 'Reply', exact: true }).boundingBox())!;
    expect(reply.y - (grid.y + grid.height)).toBeGreaterThanOrEqual(16);
    const replyAll = (await page.getByRole('button', { name: 'Reply all' }).boundingBox())!;
    if (Math.abs(replyAll.y - reply.y) < 1) expect(Math.round(replyAll.x - (reply.x + reply.width))).toBe(8);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-42'), fullPage: true });
  });

  test('SPEC-5/AC-38 bấm "Tải về" thì trình duyệt tải tệp "Dặn dò trước khi khám.pdf"', async ({ page }) => {
    await setup(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('attachment-card').nth(0).getByRole('button', { name: 'Tải về' }).click()]);
    expect(download.suggestedFilename()).toBe(NAME);
  });
});

// PLAN-6/TK-11, SPEC-5/R-12 (0.5.0): ô "Tìm thư" nhập tại chỗ.
test.describe('ô tìm thư', () => {
  test('SPEC-5/AC-31 gõ "kiem tra" vào ô Tìm thư rồi Enter: kết quả có tiêu đề, không có form thứ hai, ô giữ từ khóa', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.route('**/api/mail/search?**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [{ id: 'm1', threadId: 'T1', internalDate: Date.now(), subject: 'Kiem tra thu den', snippet: 'Thu thu', from: 'Hoa' }], nextCursor: null }) }),
    );
    await page.goto('/inbox');
    const box = page.getByRole('searchbox', { name: 'Tìm thư' });
    await box.click();
    await box.fill('kiem tra');
    await expect(page).toHaveURL(/\/inbox$/);
    await box.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Kết quả cho "kiem tra"' })).toBeVisible();
    await expect(page.getByText('Kiem tra thu den')).toBeVisible();
    await expect(page.getByLabel('Từ khóa tìm')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(1);
    await expect(box).toHaveValue('kiem tra');
    const viewport = page.viewportSize()!;
    const boxRect = (await box.boundingBox())!;
    expect(boxRect.x + boxRect.width).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-31') });
  });
});

// PLAN-6/TK-07: không cuộn ngang ở cả hai bề rộng trên mọi view (SPEC-5/R-06).
test.describe('không cuộn ngang', () => {
  const paths: Record<string, string> = { Inbox: '/inbox', Sent: '/mail/sent', Spam: '/mail/spam', Trash: '/mail/trash', Imported: '/mail/imported' };

  for (const [name, path] of Object.entries(paths)) {
    test(`SPEC-5/AC-15 view ${name} có dòng tiêu đề 200 ký tự: chiều rộng cuộn của trang không lớn hơn chiều rộng khung nhìn`, async ({ page }) => {
      const long = thread(1, {
        subject: 'T'.repeat(200),
        snippet: 'S'.repeat(300),
        senders: [{ name: 'N'.repeat(80), isSelf: false }],
        recipients: ['d'.repeat(60) + '@example.test'],
      });
      await mockApi(page, { threads: () => ({ threads: [long, thread(2)], nextCursor: null }) });
      await page.goto(path);
      await expect(page.getByRole('listitem')).toHaveCount(2);
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-15-${name}`) });
    });
  }
});

// PLAN-6/TK-05: 768px là bề rộng hẹp nhất có sidebar 220px (SPEC-5/R-01) cũng không được cuộn ngang (SPEC-5/R-06).
test('SPEC-5/AC-15 ở 768px: dòng thư có tiêu đề 200 ký tự không làm trang cuộn ngang và tiêu đề vẫn đọc được', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'w1280');
  await page.setViewportSize({ width: 768, height: 700 });
  await mockApi(page, { threads: () => ({ threads: [thread(1, { subject: 'T'.repeat(200), snippet: 'S'.repeat(300) }), thread(2)], nextCursor: null }) });
  await page.goto('/inbox');
  await expect(page.getByRole('listitem')).toHaveCount(2);
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect((await page.getByTestId('subject').first().boundingBox())!.width).toBeGreaterThanOrEqual(120);
  await page.screenshot({ path: shot(page, 'SPEC-5-AC-15-w768-Inbox') });
});

// PLAN-6/TK-08: thanh phiên ở đầu mọi màn hình sau đăng nhập (SPEC-5/R-09).
test.describe('thanh phiên', () => {
  const bar = (page: Page) => page.locator('header.session-bar');
  const noHorizontalScroll = async (page: Page) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  };

  // SPEC-5/R-09 (1.0.0): Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất nằm trong menu tài khoản.
  const menuButton = (page: Page) => bar(page).locator('[data-session-part="menu"]');
  const openMenu = async (page: Page) => {
    await menuButton(page).click();
    await expect(page.getByRole('menu')).toBeVisible();
  };

  test('SPEC-5/AC-20 ở 1280 hàng trên cùng: logo InApps rồi ☰ bên trái, nút menu "Nguyen An ▾" bên phải, không có Lịch sử bảo mật hay Đăng xuất trên thanh; nền trắng, viền dưới #e5e5e5', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const header = bar(page);
    await expect(header.getByRole('link', { name: 'InApps' })).toBeVisible();
    await expect(menuButton(page)).toHaveText('Nguyen An▾');
    await expect(header.getByRole('link', { name: 'Lịch sử bảo mật' })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Đăng xuất' })).toHaveCount(0);
    const box = (await header.boundingBox())!;
    expect(box.y).toBe(0);
    expect(box.height).toBeLessThanOrEqual(72);
    const brand = (await header.getByRole('link', { name: 'InApps' }).boundingBox())!;
    const menu = (await menuButton(page).boundingBox())!;
    // SRC-73#L22: nút ☰ ngay bên phải logo.
    const toggleBox = (await header.getByRole('button', { name: '☰' }).boundingBox())!;
    expect(brand.x).toBeLessThan(toggleBox.x);
    expect(toggleBox.x).toBeLessThan(menu.x);
    // SRC-74: cột menu đang hiện thì ☰ ở mép phải cột menu (ngay trước ô tìm ở 328px); thu gọn thì ☰ sát logo.
    expect(toggleBox.x + toggleBox.width).toBeGreaterThan(300);
    expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(328);
    await header.getByRole('button', { name: '☰' }).click();
    const collapsed = (await header.getByRole('button', { name: '☰' }).boundingBox())!;
    expect(collapsed.x - (brand.x + brand.width)).toBeLessThanOrEqual(16);
    await header.getByRole('button', { name: '☰' }).click();
    const style = await header.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, border: getComputedStyle(element).borderBottomColor }));
    expect(style).toEqual({ background: 'rgb(255, 255, 255)', border: 'rgb(229, 229, 229)' });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-20') });
  });

  // PLAN-6/TK-15, SPEC-5/R-09 (0.8.0).
  test('SPEC-5/AC-44 alias ở /mail/sent bấm logo InApps thì về /inbox; ảnh logo trỏ tới inapps.net', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail/sent');
    const logo = bar(page).getByRole('link', { name: 'InApps' });
    await expect(logo.locator('img')).toHaveAttribute('src', 'https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg');
    await logo.click();
    await expect(page).toHaveURL(/\/inbox$/);
  });

  test('SPEC-5/AC-21 ở 375 và 1280: tên hiển thị 80 ký tự bị cắt một dòng, ▾ trong thanh, menu mở có ba mục trong khung nhìn, trang không cuộn ngang', async ({ page }) => {
    await mockApi(page);
    // Route đăng ký sau thắng route đăng ký trước, nên đăng ký lại phiên với tên dài sau mockApi.
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'N'.repeat(80), role: 'alias', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/inbox');
    const name = bar(page).locator('[data-session-part="name"]');
    await expect(name).toBeVisible();
    const { clipped, height, lineHeight } = await name.evaluate((element) => ({ clipped: element.scrollWidth > element.clientWidth, height: element.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(element).lineHeight) }));
    expect(clipped).toBe(true);
    expect(height).toBeLessThanOrEqual(lineHeight + 1);
    const viewport = page.viewportSize()!;
    const trigger = (await menuButton(page).boundingBox())!;
    expect(trigger.x + trigger.width).toBeLessThanOrEqual(viewport.width);
    await openMenu(page);
    for (const item of await page.getByRole('menuitem').all()) {
      const box = (await item.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-21') });
  });

  test('SPEC-5/AC-22 phiên admin mở /admin: cùng thanh phiên với nút "Quản trị ▾", menu ba mục đúng thứ tự', async ({ page }) => {
    await mockApi(page, { role: 'admin' });
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/admin');
    const header = bar(page);
    await expect(menuButton(page)).toHaveText('Quản trị▾');
    await openMenu(page);
    await expect(page.getByRole('menuitem')).toHaveText(['Đổi mật khẩu', 'Lịch sử bảo mật', 'Đăng xuất']);
    await expect(header).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-22') });
  });

  test('SPEC-5/AC-23 đăng xuất lỗi 500: ở lại trang, menu đóng, thông báo ngay dưới thanh phiên, mở lại menu thì Đăng xuất bấm được', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/inbox');
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Không đăng xuất được. Hãy thử lại.' });
    await expect(alert).toBeVisible();
    const headerBox = (await bar(page).boundingBox())!;
    const alertBox = (await alert.boundingBox())!;
    expect(alertBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Đăng xuất' })).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-23') });
  });

  // PLAN-6/TK-16, SPEC-5/R-09 (1.0.0).
  test('SPEC-5/AC-45 menu: Đăng xuất chữ #b91c1c có đường kẻ #e5e5e5 phía trên; Đổi mật khẩu tới /change-password và menu đóng', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await openMenu(page);
    const logout = page.getByRole('menuitem', { name: 'Đăng xuất' });
    expect(await logout.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor, getComputedStyle(el).borderTopWidth])).toEqual(['rgb(185, 28, 28)', 'rgb(229, 229, 229)', '1px']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-45') });
    await page.getByRole('menuitem', { name: 'Đổi mật khẩu' }).click();
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('SPEC-5/AC-46 bàn phím: Tab tới nút menu, Enter mở; Esc đóng; bấm ra ngoài đóng', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await menuButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await openMenu(page);
    await page.mouse.click(5, 300);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

// PLAN-6/TK-10: giao diện màn soạn thư (SPEC-5/R-10).
test.describe('màn soạn thư', () => {
  const css = (locator: ReturnType<Page['locator']>, props: string[]) =>
    locator.evaluate((element, names) => Object.fromEntries(names.map((name) => [name, getComputedStyle(element).getPropertyValue(name)])), props);
  const open = async (page: Page) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Tiêu đề')).toBeVisible();
  };
  const fields = ['To', 'Cc', 'Bcc', 'Tiêu đề', 'Nội dung'];

  test('SPEC-5/AC-24 ở 1280: thẻ trắng viền #e5e5e5 bo 12px, nhãn trên ô, ô rộng bằng form, viền #e5e5e5 bo 8px, cao từ 40px, Nội dung từ 240px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const card = page.locator('section.compose-card');
    expect(await css(card, ['background-color', 'border-top-color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(255, 255, 255)', 'border-top-color': 'rgb(229, 229, 229)', 'border-top-left-radius': '12px' });
    const form = (await card.locator('form').boundingBox())!;
    for (const name of fields) {
      const field = page.getByLabel(name, { exact: true });
      const label = page.locator('label', { hasText: new RegExp(`^${name}$`) });
      const [f, l] = [(await field.boundingBox())!, (await label.boundingBox())!];
      expect(l.y + l.height).toBeLessThanOrEqual(f.y);
      expect(f.width).toBeGreaterThanOrEqual(form.width - 1);
      expect(f.height).toBeGreaterThanOrEqual(name === 'Nội dung' ? 240 : 40);
      expect(await css(field, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(229, 229, 229)', 'border-top-left-radius': '8px' });
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-24') });
  });

  test('SPEC-5/AC-25 ở 1280: bấm vào ô Tiêu đề thì viền thành #b8380f', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const subject = page.getByLabel('Tiêu đề');
    await subject.click();
    // Viền đổi có hiệu ứng 150ms (SRC-39#L53) nên đợi tới màu cuối.
    await expect.poll(() => css(subject, ['border-top-color'])).toEqual({ 'border-top-color': 'rgb(184, 56, 15)' });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-25') });
  });

  test('SPEC-5/AC-26 ở 1280: khối đính kèm viền #e5e5e5 bo 8px; nút Send nền #3f4040 chữ #ffffff bo 8px cao từ 40px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const uploads = page.locator('section.compose-card fieldset').last();
    expect(await css(uploads, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(229, 229, 229)', 'border-top-left-radius': '8px' });
    const send = page.getByRole('button', { name: 'Send' });
    expect(await css(send, ['background-color', 'color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(63, 64, 64)', color: 'rgb(255, 255, 255)', 'border-top-left-radius': '8px' });
    expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-26') });
  });

  test('SPEC-5/AC-27 ở 375: các ô rộng bằng form, không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await open(page);
    const form = (await page.locator('section.compose-card form').boundingBox())!;
    for (const name of fields) expect((await page.getByLabel(name, { exact: true }).boundingBox())!.width).toBeGreaterThanOrEqual(form.width - 1);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-27') });
  });
});

// PLAN-6/TK-26: nút Làm mới của danh sách thư (SPEC-5/R-19).
test.describe('làm mới danh sách thư', () => {
  test('SPEC-5/AC-80 bấm "Làm mới": dòng cũ còn, không skeleton; xong thì thư mới ở đầu', async ({ page }) => {
    let calls = 0;
    await mockApi(page, { threads: () => (++calls === 1 ? { threads: many(3), nextCursor: null } : { threads: many(4), nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Làm mới' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(4);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-80') });
  });

  test('SPEC-5/AC-99 English: nút "Refresh" ở đầu danh sách, trong khung nhìn, trang không cuộn ngang', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'system' })));
    await mockApi(page, { threads: () => ({ threads: many(3), nextCursor: null }) });
    await page.goto('/inbox');
    const refresh = page.getByRole('button', { name: 'Refresh' });
    await expect(refresh).toBeInViewport();
    const [buttonBox, firstRow, search] = await Promise.all([refresh.boundingBox(), page.getByRole('listitem').first().boundingBox(), page.getByRole('searchbox').boundingBox()]);
    expect(buttonBox!.y).toBeLessThan(firstRow!.y);
    expect(buttonBox!.y).toBeGreaterThan(search!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-99') });
  });
});

// PLAN-9/TK-37: thẻ lời mời hai cột ở đầu thư (SPEC-8/R-25 1.0.0, mockup SRC-95).
test.describe('thẻ lời mời', () => {
  const setup = async (page: Page) => {
    await mockApi(page);
    const open = {
      id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'Đình Hoà Nguyễn', address: 'hoa.nguyen@inapps.net' }, snippet: 'Test attach file', expanded: true,
      to: ['an@example.test'], date: 'Wed, 18 Nov 2026 06:19:42 +0000', subject: 'Invitation: Test attach file', content: 'Test attach file\nJoin with Google Meet',
      attachments: [{ id: '0.2', name: 'invite.ics', size: 1870, mimeType: 'text/calendar' }],
    };
    const invitation = {
      title: 'Test attach file', start: '2026-11-19T14:30:00+07:00', end: '2026-11-19T15:30:00+07:00', allDay: false,
      location: 'Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf', organizer: 'hoa.nguyen@inapps.net', organizerIsAlias: false, cancelled: false, messageId: 'm1',
      event: { id: 'evt1', isOrganizer: false, isGuest: true, myResponse: 'needsAction', meet: { code: 'iik-cozj-jmf', joinUrl: 'https://meet.google.com/iik-cozj-jmf' } },
      attachments: [{ title: 'InApps_Leadership_Operating_Sheet_Q3.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', url: 'https://drive.google.com/open?id=1' }],
    };
    await page.route('**/api/mail/threads/T1?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', invitation, messages: [open] }) }));
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    await page.goto('/mail/thread/T1?view=inbox');
    return page.getByRole('region', { name: 'Đây là lời mời họp' });
  };
  const sideBelowMain = async (card: Locator) => {
    const main = (await card.getByTestId('invitation-main').boundingBox())!;
    const side = (await card.getByTestId('invitation-side').boundingBox())!;
    return side.y >= main.y + main.height - 1;
  };

  test('SPEC-8/AC-105 ở 375: cột phải nằm dưới cột trái, không phần nào vượt khung nhìn', async ({ page }, testInfo) => {
    test.skip(page.viewportSize()!.width !== 375, 'chỉ ở 375');
    const card = await setup(page);
    await expect(card.getByRole('link', { name: 'Tham gia Google Meet' })).toBeVisible();
    expect(await sideBelowMain(card)).toBe(true);
    const box = (await card.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-105'), fullPage: true });
    void testInfo;
  });

  test('SPEC-8/AC-115 ở 639 cột phải nằm dưới; ở 640 hai cột cạnh nhau', async ({ page }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'đổi bề rộng trong test');
    await page.setViewportSize({ width: 639, height: 900 });
    const card = await setup(page);
    await expect(card.getByTestId('invitation-side')).toBeVisible();
    expect(await sideBelowMain(card)).toBe(true);
    await page.setViewportSize({ width: 640, height: 900 });
    expect(await sideBelowMain(card)).toBe(false);
    await page.screenshot({ path: `test-results/ui/SPEC-8-AC-115-w640.png`, fullPage: true });
  });
});
