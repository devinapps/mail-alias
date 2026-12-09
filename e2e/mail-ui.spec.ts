import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockAdmin } from './support/admin-mock';
import { mailboxRow, mockApi, mockMailbox, thread, type MockThread } from './support/mock-api';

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
// PLAN-6/TK-33: hội thoại giả cho các test mở thư (API-61, API-63).
const mockConversation = async (page: Page, id: string, subject: string, content = 'Nội dung thư') => {
  const message = {
    id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'Người gửi', address: 'sender@example.test' }, snippet: 'Đoạn trích', expanded: true,
    to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject, content, attachments: [],
  };
  await page.route(`**/api/mail/threads/${id}?**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: id, messages: [message] }) }));
  await page.route(`**/api/mail/threads/${id}/read`, (route) => route.fulfill({ status: 204 }));
};
// Màn soạn thư đọc chữ ký (API-100): giả chữ ký rỗng để màn soạn thư không bị đẩy về đăng nhập.
const mockSignature = (page: Page) => page.route('**/api/mail/signature', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ html: '', autoInsert: false, logo: null }) }));
const toggle = (page: Page) => page.getByRole('button', { name: '☰' });
const rail = (page: Page) => page.getByRole('navigation', { name: 'Ứng dụng' });
const mailMenu = (page: Page) => page.getByRole('navigation', { name: 'Các danh sách thư' });
// Dưới 768px hàng chọn view là điều hướng tên "Hộp thư" (PLAN-6/TK-33).
const viewRow = (page: Page) => page.getByRole('navigation', { name: 'Hộp thư', exact: true });
const noScrollX = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};
// SPEC-5/R-04 (SRC-158): bóng thẻ thư tính ra ở Sáng và Tối.
const SHADOW_CARD = 'rgba(80, 50, 20, 0.08) 0px 2px 10px 0px';
const SHADOW_CARD_DARK = 'rgba(0, 0, 0, 0.35) 0px 2px 10px 0px';
const ACCENT_SOFT = ['rgb(251, 234, 223)', 'rgb(138, 59, 28)'];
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
    // AC-01 5.2.0: sidebar 220px, danh sách 380px (đo ở 1280) không kéo được, rồi khung đọc.
    await expect(page.getByRole('listitem')).toHaveCount(1);
    expect((await menu.boundingBox())!.width).toBe(220);
    const list = (await page.locator('.mail-list-pane').boundingBox())!;
    expect(list.x).toBe(220);
    expect(list.width).toBe(380);
    await page.mouse.move(list.x + list.width, 300);
    await page.mouse.down();
    await page.mouse.move(list.x + list.width + 120, 300);
    await page.mouse.up();
    expect((await page.locator('.mail-list-pane').boundingBox())!.width).toBe(list.width);
    expect((await page.locator('.mail-reader-pane').boundingBox())!.x).toBeGreaterThanOrEqual(list.x + list.width - 1);
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-01') });
  });

  test('SPEC-5/AC-01 và SPEC-5/AC-02 mở /mail: chuyển về /inbox, Inbox đang chọn (sidebar ở 1280, hàng chọn view ở 375)', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail');
    await expect(page).toHaveURL(/\/inbox$/);
    const menu = page.viewportSize()!.width < 768 ? viewRow(page) : mailMenu(page);
    await expect(menu.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
  });

  // AC-02, AC-51, AC-52, AC-55 viết lại theo AC 4.0.0: bản cũ khẳng định ngăn kéo ☰ ở 375; AC 4.0.0 bỏ ngăn kéo, thêm thanh dưới, nút Soạn thư nổi và hàng chọn view.
  test('SPEC-5/AC-02 ở 375: không sidebar, ngăn kéo hay ☰; thanh dưới 60px ba mục Thư (đang mở), Lịch, Drive nhãn 11px; Soạn thư tròn nổi mở màn soạn thư; năm view ở hàng chọn view với Inbox đang chọn', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await expect(toggle(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const nav = page.locator('.app-bottom-nav');
    const navBox = (await nav.boundingBox())!;
    expect(navBox.height).toBe(60);
    expect(navBox.y + navBox.height).toBe(page.viewportSize()!.height);
    await expect(nav.getByRole('link')).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    await expect(nav.getByRole('link').first()).toHaveAttribute('aria-current', 'page');
    expect(await nav.locator('.app-nav-label').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('11px');
    const row = viewRow(page);
    await expect(row.getByRole('link')).toHaveText(views);
    await expect(row.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    expect((await row.boundingBox())!.y).toBeGreaterThanOrEqual((await page.locator('header.session-bar').boundingBox())!.height);
    const compose = page.getByRole('link', { name: 'Soạn thư' });
    const fabBox = (await compose.boundingBox())!;
    expect([fabBox.width, fabBox.height]).toEqual([56, 56]);
    expect(await compose.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('20px');
    expect(fabBox.y + fabBox.height).toBe(navBox.y - 16);
    expect(fabBox.x + fabBox.width).toBe(375 - 16);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-02') });
    await compose.click();
    await expect(page).toHaveURL(/\/mail\/compose$/);
  });

  test('SPEC-5/AC-19 phiên admin mở /mail: chuyển về /admin, không có sidebar, hàng chọn view của Hộp thư hay nút Soạn thư', async ({ page }) => {
    await mockAdmin(page);
    await page.goto('/mail');
    // SPEC-5/AC-19 chuyển về /admin; SPEC-6/R-12 cho /admin chuyển tiếp tới /admin/accounts.
    await expect(page).toHaveURL(/\/admin\/accounts$/);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-19') });
    // SPEC-6/R-01: khung quản trị có nút ☰ của menu quản trị từ 768px; bấm nó không mở ngăn kéo thư. Ở 375 không có ☰ và hàng chọn view của Hộp thư không có (thanh dưới của admin do PLAN-7/TK-36).
    if (page.viewportSize()!.width < 768) {
      await expect(toggle(page)).toHaveCount(0);
      // SPEC-5/AC-19 Then ở 375: /admin có thanh dưới 60px của admin với mục Quản trị, không có nút Soạn thư nổi.
      const bar = page.locator('.app-bottom-nav');
      await expect(bar).toBeVisible();
      expect((await bar.boundingBox())!.height).toBe(60);
      await expect(bar.getByRole('link', { name: 'Quản trị' })).toBeVisible();
      await expect(page.locator('.floating-action')).toHaveCount(0);
      return;
    }
    await page.getByRole('button', { name: '☰' }).click();
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
  });

  test('SPEC-5/AC-48 ở 1280: một thanh trên 60px (☰, logo, bộ chuyển ứng dụng, ô tìm, nút sáng/tối, nút tài khoản có avatar, tên, ▾), sidebar 220px #fbf7f2 có Soạn thư và năm view có ô icon 28px bo 9, danh sách 380px, khung đọc bên phải, không cột icon 72px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    // SRC-75: không hiện tiêu đề "Hộp thư" hay "Inbox" phía trên danh sách; tiêu đề chỉ còn cho trình đọc màn hình.
    await expect(page.getByRole('heading', { level: 1, name: 'Hộp thư' })).toBeAttached();
    for (const heading of [page.getByRole('heading', { level: 1, name: 'Hộp thư' }), page.getByRole('heading', { level: 2, name: 'Inbox' })]) {
      expect((await heading.boundingBox())!.height).toBeLessThanOrEqual(1);
    }
    const header = page.locator('header');
    await expect(header).toHaveCount(1);
    const headerBox = (await header.boundingBox())!;
    expect([headerBox.y, headerBox.height]).toEqual([0, 60]);
    expect(await header.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderBottomColor])).toEqual(['rgb(255, 255, 255)', 'rgb(234, 223, 211)']);
    const apps = rail(page).getByRole('link');
    await expect(apps).toHaveText(['Hộp thư', 'Lịch', 'Drive']);
    expect(await colors(apps.first())).toEqual(ACCENT_SOFT);
    const account = header.locator('[data-session-part="menu"]');
    for (const part of [toggle(page), header.getByRole('link', { name: 'InApps' }), header.getByRole('searchbox', { name: 'Tìm thư' }), header.getByRole('button', { name: 'Chế độ sáng/tối' }), account]) await expect(part).toBeVisible();
    await expect(account.locator('.avatar')).toHaveText('N');
    await expect(account.locator('[data-session-part="name"]')).toHaveText('Nguyen An');
    expect(await account.textContent()).toContain('▾');
    // Sidebar 220px nền trang #fbf7f2 ngay dưới thanh trên, không cột icon 72px.
    const menu = mailMenu(page);
    const menuBox = (await menu.boundingBox())!;
    expect([menuBox.x, menuBox.width]).toEqual([0, 220]);
    expect((await menu.evaluate((el) => getComputedStyle(el).backgroundColor))).toBe('rgb(251, 247, 242)');
    await expect(menu.getByRole('link')).toHaveText(['Soạn thư', ...views]);
    expect(await colors(menu.getByRole('link', { name: 'Inbox' }))).toEqual(ACCENT_SOFT);
    expect(await menu.getByRole('link', { name: 'Inbox' }).evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
    // Danh sách 380px rồi khung đọc ở bên phải.
    const list = (await page.locator('.mail-list-pane').boundingBox())!;
    expect(list.x).toBe(220);
    expect(list.width).toBe(380);
    expect((await page.locator('.mail-reader-pane').boundingBox())!.x).toBeGreaterThanOrEqual(list.x + list.width - 1);
    expect((await page.getByRole('listitem').first().boundingBox())!.x).toBeGreaterThanOrEqual(list.x);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(251, 247, 242)']);
    expect(await style(page.locator('ul.thread-list-rows'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(234, 223, 211)', '16px']);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-48') });
    // Mỗi view có ô icon (cha của svg) 28px bo 9: Inbox nền #fbeadf chữ #8a3b1c, bốn view còn lại nền #f1ebe3 chữ #5f564d.
    for (const view of views) {
      const chip = menu.getByRole('link', { name: view }).locator('svg').locator('xpath=..');
      expect(await chip.evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height, getComputedStyle(el).borderTopLeftRadius])).toEqual([28, 28, '9px']);
      expect(await colors(chip)).toEqual(view === 'Inbox' ? ['rgb(251, 234, 223)', 'rgb(138, 59, 28)'] : ['rgb(241, 235, 227)', 'rgb(95, 86, 77)']);
    }
  });

  test('SPEC-5/AC-49 ở 1280: Lịch có cột menu chỉ "Tạo sự kiện", không ô tìm; Drive có New, bốn view, thanh dung lượng cuối cột, ô tìm Drive nhận phím /', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    const mailCreate = await createLooks(mailMenu(page).getByRole('link', { name: 'Soạn thư' }));
    expect(mailCreate.slice(0, 3)).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)', '999px']);
    await rail(page).getByRole('link', { name: 'Lịch' }).click();
    await expect.poll(() => colors(rail(page).getByRole('link', { name: 'Lịch' }))).toEqual(ACCENT_SOFT);
    const calendarMenu = page.getByRole('navigation', { name: 'Lịch' });
    await expect(calendarMenu.getByRole('button')).toHaveText(['Tạo sự kiện']);
    expect(await createLooks(calendarMenu.getByRole('button', { name: 'Tạo sự kiện' }))).toEqual(mailCreate);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(251, 247, 242)']);
    expect(await style(page.locator('.cal-grid'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(234, 223, 211)', '16px']);
    // SRC-75: Hộp thư không còn tiêu đề hiện; Lịch và Drive cùng kiểu tiêu đề.
    const calendarTitle = await style(page.locator('.cal-title'), TITLE);
    await expect(calendarMenu.getByRole('link')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49-calendar') });
    await rail(page).getByRole('link', { name: 'Drive' }).click();
    const driveMenu = page.getByRole('navigation', { name: 'Drive' });
    await expect(driveMenu.getByRole('button', { name: 'New' })).toBeVisible();
    expect(await createLooks(driveMenu.getByRole('button', { name: 'New' }))).toEqual(mailCreate);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(251, 247, 242)']);
    await expect(driveMenu.getByRole('link')).toHaveText(['My Drive', 'Recent', 'Starred', 'Trash']);
    const usage = driveMenu.getByRole('progressbar');
    await expect(usage).toBeVisible();
    expect((await usage.boundingBox())!.y).toBeGreaterThan((await driveMenu.getByRole('link', { name: 'Trash' }).boundingBox())!.y);
    const box = page.locator('header.session-bar').getByRole('searchbox');
    await expect(box).toBeVisible();
    await page.getByText('Báo cáo').first().waitFor();
    await page.keyboard.press('/');
    await expect(box).toBeFocused();
    expect(await style(page.locator('.drive-list'), CARD)).toEqual(['rgb(255, 255, 255)', '1px', 'rgb(234, 223, 211)', '16px']);
    expect(await style(page.locator('.drive-breadcrumb li').last(), TITLE)).toEqual(calendarTitle);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-49') });
  });

  test('SPEC-5/AC-50 ở 1280: bấm ☰ thì sidebar ẩn, thanh trên và nội dung còn, nội dung rộng ra (cột danh sách giữ bề rộng, khung đọc rộng thêm); bấm lần nữa thì hiện lại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const row = page.getByRole('listitem').first();
    const reader = page.locator('.mail-reader-pane');
    const before = [(await row.boundingBox())!.width, (await reader.boundingBox())!.width];
    await toggle(page).click();
    await expect(mailMenu(page)).toHaveCount(0);
    await expect(rail(page)).toBeVisible();
    await expect(row).toBeVisible();
    expect((await row.boundingBox())!.width).toBe(before[0]);
    expect((await reader.boundingBox())!.width).toBeGreaterThan(before[1]!);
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

  test('SPEC-5/AC-51 ở 375: không sidebar, ngăn kéo hay ☰; thanh trên một hàng 56px có logo, icon tìm, nút tài khoản; thanh dưới và Soạn thư nổi hiện; danh sách chiếm hết bề rộng, không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await expect(toggle(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const header = page.locator('header.session-bar');
    expect((await header.boundingBox())!.height).toBe(56);
    for (const part of [header.getByRole('link', { name: 'InApps' }), header.getByRole('button', { name: 'Tìm kiếm' }), header.locator('[data-session-part="menu"]')]) await expect(part).toBeVisible();
    await expect(header.getByRole('searchbox')).toHaveCount(0);
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    const pane = (await page.locator('.mail-list-pane').boundingBox())!;
    expect([pane.x, pane.width]).toEqual([0, 375]);
    expect((await page.locator('ul.thread-list-rows').boundingBox())!.width).toBeGreaterThanOrEqual(375 - 2 * 16 - 1);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-51') });
  });

  test('SPEC-5/AC-52 ở 375: bấm "Sent" ở hàng chọn view thì hiện Sent với Sent đang chọn; không ngăn kéo hay ☰', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: (url) => ({ threads: [thread(1, { subject: url.searchParams.get('view') === 'sent' ? 'Thư đã gửi' : 'Thư đến' })], nextCursor: null }) });
    await page.goto('/inbox');
    await viewRow(page).getByRole('link', { name: 'Sent' }).click();
    await expect(page).toHaveURL(/\/mail\/sent$/);
    await expect(page.getByText('Thư đã gửi')).toBeVisible();
    await expect(viewRow(page).getByRole('link', { name: 'Sent' })).toHaveAttribute('aria-current', 'page');
    await expect(toggle(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-52') });
  });

  test('SPEC-5/AC-55 ở 375: Tab tới thanh dưới, Lịch rồi Thư, Soạn thư nổi mở màn soạn thư; mở thư rồi bấm quay lại thì về danh sách và tiêu điểm trả về dòng thư vừa mở', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1, { threadId: 'T1', subject: 'Báo giá tháng 10' }), thread(2)], nextCursor: null }) });
    await mockAppsApi(page);
    await mockConversation(page, 'T1', 'Báo giá tháng 10');
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await expect(toggle(page)).toHaveCount(0);
    const nav = page.locator('.app-bottom-nav');
    for (let tabs = 0; tabs < 60 && !(await page.evaluate(() => document.activeElement?.closest('.app-bottom-nav') != null)); tabs++) await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'Hộp thư' })).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Hộp thư' })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'Lịch' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/calendar$/);
    await nav.getByRole('link', { name: 'Hộp thư' }).click();
    await expect(page).toHaveURL(/\/inbox$/);
    await page.getByRole('link', { name: 'Soạn thư' }).click();
    await expect(page).toHaveURL(/\/mail\/compose$/);
    await page.goBack();
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await page.getByRole('listitem').first().click();
    await expect(page).toHaveURL(/\/mail\/thread\/T1/);
    await expect(page.locator('.conversation-bar')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-55') });
    await page.locator('.conversation-bar').getByRole('button', { name: 'Quay lại' }).click();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole('listitem').first()).toBeFocused();
  });

  test('SPEC-5/AC-56 ở 375, tên 80 ký tự: thanh trên một hàng 56px có logo, icon tìm, nút tài khoản (tên cắt một dòng), không ☰; bấm icon tìm thì thanh tìm phủ thanh trên rộng hết khung nhìn; không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockAppsApi(page);
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'N'.repeat(80), role: 'alias', mustChangePassword: false, resetNotices: [] }) }),
    );
    for (const [path, name] of [['/inbox', 'SPEC-5-AC-56'], ['/drive', 'SPEC-5-AC-56-drive']]) {
      await page.goto(path);
      const header = page.locator('header.session-bar');
      const account = header.locator('[data-session-part="menu"]');
      await expect(account).toBeVisible();
      const headerBox = (await header.boundingBox())!;
      expect(headerBox.height).toBe(56);
      await expect(toggle(page)).toHaveCount(0);
      const middle = async (locator: Locator) => {
        const rect = (await locator.boundingBox())!;
        return rect.y + rect.height / 2;
      };
      const row = await middle(account);
      expect(Math.abs((await middle(header.getByRole('link', { name: 'InApps' }))) - row)).toBeLessThanOrEqual(4);
      const opener = header.getByRole('button', { name: 'Tìm kiếm' });
      expect(Math.abs((await middle(opener)) - row)).toBeLessThanOrEqual(4);
      const accountBox = (await account.boundingBox())!;
      expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(375);
      expect(accountBox.y + accountBox.height).toBeLessThanOrEqual(headerBox.height);
      expect(await header.locator('[data-session-part="name"]').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await noScrollX(page);
      await logoLoaded(page);
      await opener.click();
      const overlay = (await page.locator('.search-overlay').boundingBox())!;
      expect([overlay.x, overlay.y, overlay.width, overlay.height]).toEqual([0, 0, 375, 56]);
      await expect(page.locator('.search-overlay input')).toBeFocused();
      await noScrollX(page);
      await page.screenshot({ path: shot(page, name) });
    }
  });

  test('SPEC-5/AC-53 /calendar ở 1280 và 375: thanh trên không có ô tìm kiếm', async ({ page }) => {
    await mockApi(page);
    await mockAppsApi(page);
    await page.goto('/calendar');
    // 4.0.0: ☰ chỉ có ở từ 768px (dưới 768px không sidebar).
    if (page.viewportSize()!.width >= 768) await expect(toggle(page)).toBeVisible();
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
    await expect(page.locator('.thread-list-empty svg')).toBeVisible(); // hình minh họa (SRC-158#L68)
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
    // Sidebar (1280) và hàng chọn view (375) cùng là điều hướng "Các danh sách thư".
    await (page.viewportSize()!.width < 768 ? viewRow(page) : mailMenu(page)).getByRole('link', { name: 'Sent' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-10-loading') });
    release();
    await expect(page.getByText('Thư đã gửi 7')).toBeVisible();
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
    // PLAN-6/TK-39, SPEC-5/R-23: skeleton ba khối trong khung đọc (trước đây năm).
    await expect(page.locator('.conversation [data-skeleton-row]')).toHaveCount(3);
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
  test('SPEC-5/AC-35 thư đang mở có ba nút Reply, Reply all, Forward dưới nội dung, Reply nền #bd5230 chữ #ffffff, nằm trong khung nhìn', async ({ page }) => {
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
    expect(await card.getByRole('button', { name: 'Reply', exact: true }).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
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
      // SPEC-5/AC-37 (5.2.0): viền #eadfd3 bo góc 16px.
      expect(await cards.nth(index).evaluate((el) => { const c = getComputedStyle(el); return [c.borderTopColor, c.borderTopLeftRadius]; })).toEqual(['rgb(234, 223, 211)', '16px']);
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

  test('SPEC-5/AC-42 đường kẻ #eadfd3 tách nội dung với đính kèm, cách nhau không dưới 24px; thẻ tệp và Reply cách nhau không dưới 16px; nút cách nhau 8px', async ({ page }) => {
    await setup(page);
    const footer = page.locator('.message-card-footer');
    expect(await footer.evaluate((el) => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).borderTopColor])).toEqual(['1px', 'rgb(234, 223, 211)']);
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

  test('SPEC-5/AC-38 bấm "Tải về" thì trình duyệt tải tệp "Dặn dò trước khi khám.pdf"', async ({ page }, testInfo) => {
    await setup(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('attachment-card').nth(0).getByRole('button', { name: 'Tải về' }).click()]);
    // WebKit tự đổi tên tệp gợi ý: bản Linux (CI) thay dấu cách bằng "_", bản macOS trả dạng NFD. Chỉ ở WebKit so tên sau khi chuẩn hóa NFC và coi "_" như dấu cách; Chromium và Firefox so đúng từng ký tự.
    if (testInfo.project.name.startsWith('webkit')) {
      expect(download.suggestedFilename().normalize('NFC').replace(/_/g, ' ')).toBe(NAME.normalize('NFC'));
    } else {
      expect(download.suggestedFilename()).toBe(NAME);
    }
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
    const narrow = page.viewportSize()!.width < 768;
    // Ở 375 bấm icon tìm ở thanh trên để mở thanh tìm rồi bấm vào ô.
    if (narrow) await page.getByRole('button', { name: 'Tìm kiếm' }).click();
    const box = page.getByRole('searchbox', { name: 'Tìm thư' });
    await box.click();
    await box.fill('kiem tra');
    await expect(page).toHaveURL(/\/inbox$/);
    await box.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Kết quả cho "kiem tra"' })).toBeVisible();
    await expect(page.getByText('Kiem tra thu den')).toBeVisible();
    await expect(page.getByLabel('Từ khóa tìm')).toHaveCount(0);
    if (narrow) {
      // ASM-07: thanh tìm đã đóng sau Enter; mở lại thì ô trống (mặc định bảo thủ, chờ owner xác nhận), từ khóa chỉ ở tiêu đề kết quả.
      await expect(page.getByRole('searchbox')).toHaveCount(0);
      await page.getByRole('button', { name: 'Tìm kiếm' }).click();
      await expect(page.getByRole('searchbox', { name: 'Tìm thư' })).toHaveValue('');
    } else {
      await expect(page.getByRole('searchbox')).toHaveCount(1);
      await expect(box).toHaveValue('kiem tra');
    }
    const viewport = page.viewportSize()!;
    const boxRect = (await page.getByRole('searchbox', { name: 'Tìm thư' }).boundingBox())!;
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

  test('SPEC-5/AC-20 ở 1280 thanh trên duy nhất: ☰ rồi logo InApps bên trái, nút tài khoản "avatar N, Nguyen An, ▾" bên phải, không có Lịch sử bảo mật hay Đăng xuất trên thanh; cao 60px, nền trắng, viền dưới #eadfd3', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const header = bar(page);
    await expect(header.getByRole('link', { name: 'InApps' })).toBeVisible();
    // 4.0.0: nút tài khoản gồm avatar chữ cái đầu, tên hiển thị và "▾" (AC-134).
    await expect(menuButton(page).locator('.avatar')).toHaveText('N');
    await expect(menuButton(page).locator('[data-session-part="name"]')).toHaveText('Nguyen An');
    await expect(menuButton(page)).toHaveText('NNguyen An▾');
    expect(await menuButton(page).locator('.avatar').evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
    await expect(header.getByRole('link', { name: 'Lịch sử bảo mật' })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Đăng xuất' })).toHaveCount(0);
    const box = (await header.boundingBox())!;
    expect([box.y, box.height]).toEqual([0, 60]);
    const brand = (await header.getByRole('link', { name: 'InApps' }).boundingBox())!;
    const menu = (await menuButton(page).boundingBox())!;
    // SRC-150#L18: nút ☰ đứng đầu thanh, bên trái logo.
    const toggleBox = (await header.getByRole('button', { name: '☰' }).boundingBox())!;
    expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(brand.x);
    expect(brand.x).toBeLessThan(menu.x);
    const style = await header.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, border: getComputedStyle(element).borderBottomColor }));
    expect(style).toEqual({ background: 'rgb(255, 255, 255)', border: 'rgb(234, 223, 211)' });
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

  test('SPEC-5/AC-22 phiên admin mở /admin: nút tài khoản có avatar là chữ cái đầu tên admin ("C" cho "Cường", "Q" cho "Quản trị"), tên và ▾; menu ba mục đúng thứ tự', async ({ page }) => {
    await mockAdmin(page);
    for (const [displayName, letter] of [['Cường', 'C'], ['Quản trị', 'Q']]) {
      await page.route('**/api/auth/session', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName, role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
      );
      await page.goto('/admin');
      const header = bar(page);
      await expect(menuButton(page).locator('.avatar')).toHaveText(letter);
      await expect(menuButton(page).locator('[data-session-part="name"]')).toHaveText(displayName);
      expect(await menuButton(page).textContent()).toContain('▾');
      await openMenu(page);
      await expect(page.getByRole('menuitem')).toHaveText(['Đổi mật khẩu', 'Lịch sử bảo mật', 'Đăng xuất']);
      await expect(header).toBeVisible();
      await noHorizontalScroll(page);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-22-${letter}`) });
      await page.keyboard.press('Escape');
    }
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
  test('SPEC-5/AC-45 menu: Đăng xuất chữ #b4483b có đường kẻ #eadfd3 phía trên; Đổi mật khẩu tới /change-password và menu đóng', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await openMenu(page);
    const logout = page.getByRole('menuitem', { name: 'Đăng xuất' });
    expect(await logout.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor, getComputedStyle(el).borderTopWidth])).toEqual(['rgb(180, 72, 59)', 'rgb(234, 223, 211)', '1px']);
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
    await mockSignature(page);
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Tiêu đề')).toBeVisible();
  };
  const fields = ['To', 'Cc', 'Bcc', 'Tiêu đề', 'Nội dung'];

  test('SPEC-5/AC-24 ở 1280: thẻ trắng viền #eadfd3 bo 16px, nhãn trên ô, ô rộng bằng form, viền #eadfd3 bo 10px, cao 42px, Nội dung từ 240px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const card = page.locator('section.compose-card');
    expect(await css(card, ['background-color', 'border-top-color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(255, 255, 255)', 'border-top-color': 'rgb(234, 223, 211)', 'border-top-left-radius': '16px' });
    const form = (await card.locator('form').boundingBox())!;
    for (const name of fields) {
      const field = page.getByLabel(name, { exact: true });
      const label = page.locator('label', { hasText: new RegExp(`^${name}$`) });
      const [f, l] = [(await field.boundingBox())!, (await label.boundingBox())!];
      expect(l.y + l.height).toBeLessThanOrEqual(f.y);
      expect(f.width).toBeGreaterThanOrEqual(form.width - 1);
      if (name === 'Nội dung') expect(f.height).toBeGreaterThanOrEqual(240);
      else expect(f.height).toBe(42);
      expect(await css(field, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(234, 223, 211)', 'border-top-left-radius': '10px' });
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-24') });
  });

  test('SPEC-5/AC-25 ở 1280: bấm vào ô Tiêu đề thì viền thành #bd5230 kèm vòng focus 0 0 0 4px rgb(226 83 31 / 28%)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const subject = page.getByLabel('Tiêu đề');
    await subject.click();
    // Viền đổi có hiệu ứng 150ms (SRC-39#L53) nên đợi tới màu cuối.
    await expect.poll(() => css(subject, ['border-top-color', 'box-shadow'])).toEqual({ 'border-top-color': 'rgb(189, 82, 48)', 'box-shadow': 'rgba(226, 83, 31, 0.28) 0px 0px 0px 4px' });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-25') });
  });

  test('SPEC-5/AC-26 ở 1280: khối đính kèm viền #eadfd3 bo 16px; nút Send pill nền #bd5230 chữ #ffffff bo 999 cao 38px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const uploads = page.locator('section.compose-card fieldset').last();
    expect(await css(uploads, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(234, 223, 211)', 'border-top-left-radius': '16px' });
    const send = page.getByRole('button', { name: 'Send' });
    expect(await css(send, ['background-color', 'color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(189, 82, 48)', color: 'rgb(255, 255, 255)', 'border-top-left-radius': '999px' });
    expect((await send.boundingBox())!.height).toBe(38);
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
    // 375: ô tìm là icon trên thanh trên nên nút nằm dưới thanh trên; 1280: dưới ô tìm.
    const above = page.viewportSize()!.width < 768 ? page.locator('header.session-bar') : page.getByRole('searchbox');
    const [buttonBox, firstRow, aboveBox] = await Promise.all([refresh.boundingBox(), page.getByRole('listitem').first().boundingBox(), above.boundingBox()]);
    expect(buttonBox!.y).toBeLessThan(firstRow!.y);
    expect(buttonBox!.y).toBeGreaterThan(aboveBox!.y);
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

// PLAN-6/TK-33, SPEC-5/R-01, R-17, R-22 (AC 4.0.0, SRC-149#L62, SRC-149#L63, SRC-150#L21, SRC-151#L18, SRC-152#L21, SRC-152#L24): Hộp thư ba cột từ 768px, một cột dưới 768px.
test.describe('Hộp thư ba cột và một cột', () => {
  const only = (testInfo: { project: { name: string } }, project: 'w1280' | 'w375') => test.skip(testInfo.project.name !== project);
  const openThread = async (page: Page, subject = 'Báo giá tháng 10') => {
    await mockApi(page, { threads: () => ({ threads: [thread(1, { threadId: 'T1', subject }), thread(2)], nextCursor: null }) });
    await mockConversation(page, 'T1', subject);
    await page.goto('/mail/thread/T1?view=inbox');
  };
  const rect = async (locator: Locator) => (await locator.boundingBox())!;

  test('SPEC-5/AC-40 ở 375: thanh thao tác riêng ngay dưới thanh trên (quay lại bên trái, hai nút icon bên phải, tên dài cắt một dòng ở giữa); ở 1280 hai nút icon ở đầu khung đọc', async ({ page }, testInfo) => {
    const subject = 'T'.repeat(200);
    await openThread(page, subject);
    const bar = page.locator('.conversation-bar');
    await expect(bar).toBeVisible();
    const buttons = bar.getByRole('button', { name: /^(Mark unread|Chuyển vào Trash)$/ });
    await expect(buttons).toHaveCount(2);
    if (testInfo.project.name === 'w375') {
      const header = await rect(page.locator('header.session-bar'));
      const box = await rect(bar);
      expect(header.height).toBe(56);
      expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
      expect(box.y).toBeLessThanOrEqual(header.y + header.height + 2);
      expect(box.height).toBe(56);
      expect(box.width).toBe(375);
      const back = await rect(bar.getByRole('button', { name: 'Quay lại' }));
      const title = bar.locator('.conversation-subject');
      const [unread, trash] = [await rect(buttons.nth(0)), await rect(buttons.nth(1))];
      expect(back.x).toBeLessThan((await rect(title)).x);
      expect((await rect(title)).x + (await rect(title)).width).toBeLessThanOrEqual(unread.x);
      expect(unread.x + unread.width).toBeLessThanOrEqual(trash.x);
      expect(trash.x + trash.width).toBeLessThanOrEqual(375);
      expect((await rect(title)).height).toBeLessThanOrEqual(parseFloat(await title.evaluate((el) => getComputedStyle(el).lineHeight)) + 1);
      expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    } else {
      const reader = await rect(page.locator('.mail-reader-pane'));
      await expect(bar.getByRole('button', { name: 'Quay lại' })).toBeHidden();
      expect((await rect(buttons.nth(0))).y).toBeLessThanOrEqual(reader.y + 24);
      expect((await rect(buttons.nth(0))).x).toBeGreaterThanOrEqual(reader.x);
    }
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-40-bar') });
  });

  test('SPEC-5/AC-125 ở 375: cuộn hết 21 hội thoại, Load more nằm trên thanh dưới ít nhất 16px, không chồng nút Soạn thư nổi, bấm được và hiện 21 dòng', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    await mockApi(page, { threads: (url) => (url.searchParams.get('cursor') === null ? { threads: many(20), nextCursor: 'c1' } : { threads: [thread(21)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(20);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const more = page.getByRole('button', { name: 'Load more' });
    const [moreBox, navBox, fabBox] = [await rect(more), await rect(page.locator('.app-bottom-nav')), await rect(page.getByRole('link', { name: 'Soạn thư' }))];
    expect(navBox.y - (moreBox.y + moreBox.height)).toBeGreaterThanOrEqual(16);
    const overlap = moreBox.x < fabBox.x + fabBox.width && fabBox.x < moreBox.x + moreBox.width && moreBox.y < fabBox.y + fabBox.height && fabBox.y < moreBox.y + moreBox.height;
    expect(overlap).toBe(false);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-125') });
    await more.click();
    await expect(page.getByRole('listitem')).toHaveCount(21);
  });

  test('SPEC-5/AC-126 đã chọn English: bộ chuyển ứng dụng (1280) và thanh dưới (375) có Mail, Calendar, Drive; nút sáng/tối "Light/dark mode"; nút nổi ở 375 tên "Compose"', async ({ page }, testInfo) => {
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'system' })));
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    if (testInfo.project.name === 'w375') {
      await expect(page.locator('.app-bottom-nav').getByRole('link')).toHaveText(['Mail', 'Calendar', 'Drive']);
      await expect(page.getByRole('link', { name: 'Compose' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Compose' })).toHaveClass(/floating-action/);
    } else {
      await expect(page.locator('.app-shell-switcher').getByRole('link')).toHaveText(['Mail', 'Calendar', 'Drive']);
      await expect(page.locator('header.session-bar').getByRole('button', { name: 'Light/dark mode' })).toBeVisible();
      await expect(page.locator('.app-shell-menu').getByRole('link', { name: 'Compose' })).toBeVisible();
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-126') });
  });

  test('SPEC-5/AC-130 ở 375: thanh dưới 60px và Soạn thư nổi hiện ở /mail, ẩn khi mở thư (hàng chọn view cũng ẩn) và ở /mail/compose, hiện ở /change-password và /security-history; phiên mật khẩu tạm không có cả hai', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    const nav = page.locator('.app-bottom-nav');
    const compose = page.getByRole('link', { name: 'Soạn thư' });
    await mockApi(page, { threads: () => ({ threads: [thread(1, { threadId: 'T1', subject: 'Báo giá tháng 10' })], nextCursor: null }) });
    await mockConversation(page, 'T1', 'Báo giá tháng 10');
    await mockSignature(page);
    await page.route('**/api/me/security-history?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await page.goto('/mail');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    await expect(nav).toBeVisible();
    await expect(compose).toBeVisible();
    await expect(viewRow(page)).toBeVisible();
    await page.getByRole('listitem').first().click();
    await expect(page.locator('.conversation-bar')).toBeVisible();
    await expect(nav).toHaveCount(0);
    await expect(compose).toHaveCount(0);
    await expect(viewRow(page)).toHaveCount(0);
    await page.locator('.conversation-bar').getByRole('button', { name: 'Quay lại' }).click();
    await expect(nav).toBeVisible();
    await expect(compose).toBeVisible();
    await expect(viewRow(page)).toBeVisible();
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Tiêu đề')).toBeVisible();
    await expect(nav).toHaveCount(0);
    await expect(compose).toHaveCount(0);
    for (const path of ['/change-password', '/security-history']) {
      await page.goto(path);
      await expect(nav).toBeVisible();
      expect((await nav.boundingBox())!.height).toBe(60);
      await expect(nav.getByRole('link', { name: 'Hộp thư' })).toHaveAttribute('aria-current', 'page');
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(compose).toBeVisible();
    }
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: true, resetNotices: [] }) }),
    );
    await page.goto('/change-password');
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    await expect(nav).toHaveCount(0);
    await expect(compose).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-130') });
  });

  test('SPEC-5/AC-140 ở 767 là bố cục 375 (thanh dưới, hàng chọn view, Soạn thư nổi, không ☰, không sidebar, không khung đọc); ở 768 là bố cục 1280 (☰, sidebar 220px, một cột danh sách 548px, không khung đọc cố định, không thanh dưới), ở 1039 danh sách 819px, ở 1040 ba cột 220px, 380px, khung đọc 440px; không cuộn ngang', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, { threads: () => ({ threads: many(3), nextCursor: null }) });
    await page.setViewportSize({ width: 767, height: 700 });
    await page.goto('/mail');
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveClass(/floating-action/);
    await expect(toggle(page)).toHaveCount(0);
    await expect(viewRow(page).getByRole('link')).toHaveText(views);
    expect((await rect(viewRow(page))).width).toBe(767);
    await expect(page.locator('.mail-reader-pane')).toBeHidden();
    await noScrollX(page);
    await page.screenshot({ path: 'test-results/ui/SPEC-5-AC-140-w767.png' });
    await page.setViewportSize({ width: 768, height: 700 });
    await expect(toggle(page)).toBeVisible();
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    expect((await rect(mailMenu(page))).width).toBe(220);
    await expect(mailMenu(page).getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    expect((await rect(page.locator('.mail-list-pane'))).width).toBe(548);
    await expect(page.locator('.mail-reader-pane')).toBeHidden();
    await noScrollX(page);
    await page.screenshot({ path: 'test-results/ui/SPEC-5-AC-140-w768.png' });
    await page.setViewportSize({ width: 1039, height: 700 });
    await expect(toggle(page)).toBeVisible();
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    expect((await rect(mailMenu(page))).width).toBe(220);
    expect((await rect(page.locator('.mail-list-pane'))).width).toBe(819);
    await expect(page.locator('.mail-reader-pane')).toBeHidden();
    await noScrollX(page);
    await page.setViewportSize({ width: 1040, height: 700 });
    expect((await rect(mailMenu(page))).width).toBe(220);
    expect((await rect(page.locator('.mail-list-pane'))).width).toBe(380);
    expect((await rect(page.locator('.mail-reader-pane'))).width).toBe(440);
    await noScrollX(page);
  });

  test('SPEC-5/AC-141 cột danh sách 380px ở 1280, 1100 và 1040; ẩn sidebar bằng ☰ ở 1280 không đổi bề rộng; ở 1039 và 768 danh sách rộng bằng vùng nội dung (819px, 548px)', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, { threads: () => ({ threads: many(3), nextCursor: null }) });
    await page.goto('/mail');
    await expect(page.getByRole('listitem')).toHaveCount(3);
    const list = page.locator('.mail-list-pane');
    for (const [width, expected] of [[1280, 380], [1100, 380], [1040, 380]] as const) {
      await page.setViewportSize({ width, height: 700 });
      await expect.poll(async () => Math.round((await rect(list)).width)).toBe(expected);
    }
    await page.setViewportSize({ width: 1280, height: 700 });
    await expect.poll(async () => Math.round((await rect(list)).width)).toBe(380);
    await toggle(page).click();
    await expect(mailMenu(page)).toHaveCount(0);
    expect(Math.round((await rect(list)).width)).toBe(380);
    await toggle(page).click();
    await expect(mailMenu(page)).toBeVisible();
    for (const [width, expected] of [[1039, 819], [768, 548]] as const) {
      await page.setViewportSize({ width, height: 700 });
      await expect.poll(async () => Math.round((await rect(list)).width)).toBe(expected);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-141') });
  });

  test('SPEC-5/AC-146 ẩn sidebar thì không có "Soạn thư", bấm ☰ thì hiện lại; ở 700 là bố cục 375 với Soạn thư nổi; về 1280 sidebar hiện', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(1);
    const compose = page.getByRole('link', { name: 'Soạn thư' });
    await toggle(page).click();
    await expect(compose).toHaveCount(0);
    await toggle(page).click();
    await expect(compose).toBeVisible();
    await toggle(page).click();
    await expect(compose).toHaveCount(0);
    await page.setViewportSize({ width: 700, height: 700 });
    await expect(compose).toHaveClass(/floating-action/);
    await expect(toggle(page)).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 700 });
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(mailMenu(page).getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-146') });
  });

  test('SPEC-5/AC-148 ở 1280 /mail/compose: thanh trên và sidebar 220px của Hộp thư; form ở vùng nội dung bên phải sidebar, không cột danh sách hay khung đọc riêng', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await mockSignature(page);
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Tiêu đề')).toBeVisible();
    await expect(page.locator('header.session-bar')).toBeVisible();
    expect((await rect(mailMenu(page))).width).toBe(220);
    await expect(page.locator('.mail-list-pane, .mail-reader-pane')).toHaveCount(0);
    expect((await rect(page.locator('section.compose-card'))).x).toBeGreaterThanOrEqual(220);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-148') });
  });

  test('SPEC-5/AC-167 ở 768 khung đọc 548px thay danh sách, ở 1040 khung đọc 440px cạnh danh sách: hiện thư có bảng rộng 600px (cuộn ngang trong thân thư), Reply, Reply all, Forward nằm trọn trong khung đọc, đính kèm không vượt khung, trang không cuộn ngang; ở 768 Quay lại về danh sách', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1, { threadId: 'T1', subject: 'Bảng rộng' })], nextCursor: null }) });
    const message = {
      id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'Người gửi', address: 'sender@example.test' }, snippet: 'Bảng', expanded: true,
      to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Bảng rộng', // DOMPurify bỏ thuộc tính width, nên bảng rộng ≥ 600px dựng bằng một ô chứa dòng <pre> dài không xuống dòng.
      content: `<table><tr><td><pre>${'0123456789'.repeat(10)}</pre></td></tr></table>`, contentType: 'html',
      attachments: [{ id: 'a1', name: `${'tep-dinh-kem-'.repeat(8)}.pdf`, size: 267_776, mimeType: 'application/pdf' }],
    };
    await page.route('**/api/mail/threads/T1?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [message] }) }));
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    for (const [width, readerWidth] of [[768, 548], [1040, 440]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/mail');
      await page.getByRole('listitem').first().click();
      const reader = page.locator('.mail-reader-pane');
      await expect(page.getByTestId('content')).toBeVisible();
      const readerBox = await rect(reader);
      expect(readerBox.width).toBe(readerWidth);
      if (width === 768) await expect(page.locator('.mail-list-pane')).toBeHidden();
      else expect((await rect(page.locator('.mail-list-pane'))).width).toBe(380);
      expect(await page.getByTestId('content').evaluate((el, right) => [el.scrollWidth > el.clientWidth, el.getBoundingClientRect().right <= right], readerBox.x + readerBox.width)).toEqual([true, true]);
      expect((await rect(page.locator('table'))).width).toBeGreaterThanOrEqual(600);
      const buttons = [await rect(page.getByRole('button', { name: 'Reply', exact: true })), await rect(page.getByRole('button', { name: 'Reply all' })), await rect(page.getByRole('button', { name: 'Forward' }))];
      for (const box of buttons) {
        expect(box.x).toBeGreaterThanOrEqual(readerBox.x);
        expect(box.x + box.width).toBeLessThanOrEqual(readerBox.x + readerBox.width);
      }
      const card = await rect(page.getByTestId('attachment-card').first());
      expect(card.x + card.width).toBeLessThanOrEqual(readerBox.x + readerBox.width);
      await noScrollX(page);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-167-w${width}`) });
      if (width === 768) {
        await reader.getByRole('button', { name: 'Quay lại' }).click();
        await expect(page.locator('.mail-list-pane')).toBeVisible();
      }
    }
  });
});

// PLAN-6/TK-39, SPEC-5/R-01, R-15, R-23 (ASM-11, ASM-15): khung đọc bốn trạng thái, view trong URL, thao tác từ khung đọc. API giả có trạng thái (mockMailbox) đúng hành vi thật:
// API-61 dựng hội thoại theo ?view= của request. AC-152 (nửa không ?view), AC-157, AC-162, AC-163 chờ change SPEC-3 (xem báo cáo), nên chưa có test e2e.
test.describe('khung đọc ở Hộp thư (PLAN-6/TK-39)', () => {
  const only = (testInfo: { project: { name: string } }, project: 'w1280' | 'w375') => test.skip(testInfo.project.name !== project);
  const row = mailboxRow;
  const inbox3 = () => ({ inbox: [row('T1', 'Thư T1', true), row('T2', 'Thư T2', true), row('T3', 'Thư T3', true)], sent: [row('S1', 'Thư đã gửi S1')] });
  const readerPane = (page: Page) => page.locator('.mail-reader-pane');
  const listPane = (page: Page) => page.locator('.mail-list-pane');
  const selected = (page: Page) => page.locator('li.thread-row[data-selected="true"]');
  const rowOf = (page: Page, subject: string) => listPane(page).locator('li.thread-row').filter({ hasText: subject });
  const bar = (page: Page) => page.locator('.conversation-bar');
  const rect = async (locator: Locator) => (await locator.boundingBox())!;
  const inboxCurrent = (page: Page) => expect(page.getByRole('link', { name: 'Inbox', exact: true }).first()).toHaveAttribute('aria-current', 'page');
  const url = (page: Page) => new URL(page.url());
  const EMPTY = 'Chọn một thư để đọc';

  test('SPEC-5/AC-28 bấm chữ người gửi, snippet hay thời gian của dòng: hội thoại mở (ở 1280 trong khung đọc, ở 375 phủ toàn màn hình)', async ({ page }, testInfo) => {
    await mockMailbox(page, { inbox: [row('T1', 'Re: Kiem tra thu den', true)] });
    for (const part of ['senders', 'snippet', 'time']) {
      await page.goto('/inbox');
      const line = rowOf(page, 'Re: Kiem tra thu den');
      const wide = testInfo.project.name.endsWith('w1280');
      // SPEC-5 5.3.0/AC-28 (SRC-161#L18): ở 1280 dòng tiêu đề kèm snippet hẹp hơn tiêu đề nên snippet bị cắt hết; bấm chuột thật vào phần nhìn thấy của dòng (phần đầu tiêu đề). Ở 375 bấm vào chính snippet.
      if (part === 'snippet' && wide) await line.locator('.thread-row-line').click({ position: { x: 8, y: 10 } });
      else {
        const target = line.getByTestId(part);
        if (part === 'snippet') expect((await target.boundingBox())!.width, 'snippet có bề rộng').toBeGreaterThan(0);
        await target.click();
      }
      await expect(page.getByRole('article')).toHaveCount(1);
      expect(url(page).pathname).toBe('/mail/thread/T1');
      if (testInfo.project.name.endsWith('w1280')) {
        expect((await rect(readerPane(page).getByRole('article'))).x).toBeGreaterThan((await rect(listPane(page))).x);
        await expect(listPane(page).getByText('Re: Kiem tra thu den')).toBeVisible();
      } else {
        await expect(listPane(page)).toBeHidden();
        expect((await rect(page.locator('.conversation'))).width).toBe(375);
      }
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-28') });
  });

  test('SPEC-5/AC-119 mở /mail ở 1280: khung đọc "Chọn một thư để đọc", không dòng nào được chọn, cả 3 thư vẫn có chấm chưa đọc, URL không đổi', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, inbox3());
    await page.goto('/mail');
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Chưa đọc' })).toHaveCount(3);
    expect(url(page).pathname).toBe('/inbox');
    expect(box.calls.filter((call) => /\/threads\/[^?]+/.test(call))).toHaveLength(0);
    expect((await rect(readerPane(page))).x).toBeGreaterThan((await rect(listPane(page))).x);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-119') });
  });

  test('SPEC-5/AC-120 ở 1280: skeleton "Đang tải thư" khi chờ, banner nền #f9ebe8 "Không tải được thư." có Try again khi lỗi (danh sách vẫn hiện), bấm Try again thì hiện hội thoại', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, inbox3());
    box.detailDelay.T1 = 1500;
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).locator('[data-skeleton-row]')).toHaveCount(3);
    await expect(readerPane(page).getByRole('status')).toHaveText('Đang tải thư');
    await expect(rowOf(page, 'Thư T2')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-120-loading') });
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await page.goto('/inbox');
    box.detailDelay.T1 = 0;
    box.detailStatus.T1 = 503;
    await rowOf(page, 'Thư T1').click();
    const banner = readerPane(page).getByRole('alert');
    await expect(banner).toContainText('Không tải được thư.');
    expect(await banner.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(249, 235, 232)');
    await expect(rowOf(page, 'Thư T2')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-120-error') });
    delete box.detailStatus.T1;
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
  });

  test('SPEC-5/AC-121 ở 1280: Chuyển vào Trash ở khung đọc đưa khung đọc về "Chọn một thư để đọc", không thư nào tự được chọn hay tự thành đã đọc, URL là route danh sách', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, inbox3());
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    expect(url(page).pathname).toBe('/inbox');
    expect(url(page).search).toBe('');
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Chưa đọc' })).toHaveCount(2);
    expect(box.calls.filter((call) => /POST .*\/threads\/T[23]\//.test(call))).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-121') });
  });

  test('SPEC-5/AC-129 ở 1280: bấm T1 ở Inbox rồi T2 ở Sent: URL kèm ?view=<view đang xem>, cột danh sách giữ view và rộng 340-420px; link không có view hiện Inbox', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, { inbox: [row('T1', 'Thư T1')], sent: [row('T2', 'Thư T2 đã gửi')] });
    await page.goto('/mail');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    expect(url(page).pathname).toBe('/mail/thread/T1');
    expect(url(page).searchParams.get('view')).toBe('inbox');
    await inboxCurrent(page);
    let width = (await rect(listPane(page))).width;
    expect(width).toBeGreaterThanOrEqual(340);
    expect(width).toBeLessThanOrEqual(420);
    await page.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link', { name: 'Sent' }).click();
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    expect(url(page).pathname).toBe('/mail/thread/T2');
    expect(url(page).searchParams.get('view')).toBe('sent');
    await expect(page.getByRole('link', { name: 'Sent', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    width = (await rect(listPane(page))).width;
    expect(width).toBeGreaterThanOrEqual(340);
    expect(width).toBeLessThanOrEqual(420);
    await page.goto('/mail/thread/T1');
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await inboxCurrent(page);
    await expect(rowOf(page, 'Thư T1')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-129') });
  });

  test('SPEC-5/AC-138 ở 1280: link tới thư của alias khác, id không tồn tại, id sai định dạng: "This message is not available." không có Try again, danh sách vẫn Inbox', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, inbox3());
    for (const id of ['T-CUA-ALIAS-KHAC', 'KHONG-TON-TAI', '%40%40']) {
      await page.goto(`/mail/thread/${id}?view=inbox`);
      await expect(readerPane(page).getByText('This message is not available.')).toBeVisible();
      await expect(readerPane(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
      await expect(readerPane(page).getByText('Không tải được thư.')).toHaveCount(0);
      await expect(rowOf(page, 'Thư T1')).toBeVisible();
      await inboxCurrent(page);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-138') });
  });

  test('SPEC-5/AC-139 ở 1280: bấm dòng A (trả sau 3 giây) rồi dòng B (sau 1 giây): sau 4 giây khung đọc hiện B, kết quả của A bị bỏ, dòng B được chọn', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, inbox3());
    box.detailDelay.T1 = 3000;
    box.detailDelay.T2 = 1000;
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await page.waitForTimeout(500);
    await rowOf(page, 'Thư T2').click();
    await page.waitForTimeout(4000);
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await expect(readerPane(page).getByText('Nội dung Thư T2')).toBeVisible();
    await expect(readerPane(page).getByText('Nội dung Thư T1')).toHaveCount(0);
    await expect(selected(page)).toHaveCount(1);
    await expect(rowOf(page, 'Thư T2')).toHaveAttribute('data-selected', 'true');
    await expect(rowOf(page, 'Thư T1')).not.toHaveAttribute('data-selected', 'true');
  });

  test('SPEC-5/AC-150 ở 1280: bấm dòng ở Sent rồi F5: URL mang ?view=sent, cột danh sách vẫn ở Sent, dòng được chọn (nền #fff4ed, vạch trái 3px #b8380f) và khung đọc hiện hội thoại', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, { sent: [row('T2', 'Thư T2 đã gửi'), row('T9', 'Thư T9 đã gửi')], inbox: [row('T1', 'Thư T1')] });
    await page.goto('/mail/sent');
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    expect(url(page).pathname).toBe('/mail/thread/T2');
    expect(url(page).searchParams.get('view')).toBe('sent');
    await page.reload();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Sent', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    const chosen = rowOf(page, 'Thư T2 đã gửi');
    await expect(chosen).toHaveAttribute('data-selected', 'true');
    expect(await chosen.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])).toEqual(['rgb(251, 234, 223)', SHADOW_CARD]);
    await expect(selected(page)).toHaveCount(1);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-150') });
  });

  test('SPEC-5/AC-151 ở 1280: Mark unread ở khung đọc: URL về route danh sách, khung đọc trống, T1 chưa đọc; sau F5 vẫn chưa đọc và khung đọc vẫn trống', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, { inbox: [row('T1', 'Thư T1', true), row('T2', 'Thư T2')] });
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Mark unread' }).click();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    expect(url(page).pathname).toBe('/inbox');
    await expect(rowOf(page, 'Thư T1').getByRole('img', { name: 'Chưa đọc' })).toBeVisible();
    expect(await rowOf(page, 'Thư T1').getByTestId('subject').evaluate((el) => getComputedStyle(el).fontWeight)).toBe('700');
    await page.reload();
    await expect(rowOf(page, 'Thư T1').getByRole('img', { name: 'Chưa đọc' })).toBeVisible();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    expect(box.calls.filter((call) => call === 'POST /api/mail/threads/T1/read')).toHaveLength(1);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-151') });
  });

  test('SPEC-5/AC-153 ở 375: tên 80 ký tự, tiêu đề 200 ký tự: thanh trên 56px, thanh thao tác 56px thay hàng chọn view, nút 44x44px trong khung nhìn, cuộn thì cả hai dính (tổng 112px); quay lại về Sent', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    const subject = 'T'.repeat(200);
    const box = await mockMailbox(page, { sent: [row('T2', subject)] }, { displayName: 'N'.repeat(80) });
    box.longBody = true;
    await page.goto('/mail/thread/T2?view=sent');
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Hộp thư', exact: true })).toHaveCount(0);
    const header = await rect(page.locator('header.session-bar'));
    expect(header.height).toBe(56);
    const actions = bar(page);
    const box0 = await rect(actions);
    expect(box0.height).toBe(56);
    expect(box0.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(box0.y).toBeLessThanOrEqual(header.y + header.height + 2);
    const buttons = actions.getByRole('button');
    await expect(buttons).toHaveCount(3);
    for (const button of await buttons.all()) {
      const b = await rect(button);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(375);
    }
    expect(await actions.locator('.conversation-subject').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-153') });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    const stuckHeader = await rect(page.locator('header.session-bar'));
    const stuckBar = await rect(actions);
    expect(stuckHeader.y).toBe(0);
    expect(stuckHeader.height).toBe(56);
    expect(stuckBar.y).toBe(56);
    expect(stuckBar.y + stuckBar.height).toBe(112);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-153-scrolled') });
    await actions.getByRole('button', { name: 'Quay lại' }).click();
    expect(url(page).pathname).toBe('/mail/sent');
    await expect(page.getByRole('navigation', { name: 'Hộp thư', exact: true }).getByRole('link', { name: 'Sent', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('SPEC-5/AC-156 ở 1280: Chuyển vào Trash ở khung đọc của Sent: URL là route danh sách của Sent, khung đọc trống, không dòng nào được chọn', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, { sent: [row('T2', 'Thư T2 đã gửi'), row('T9', 'Thư T9 đã gửi')] });
    await page.goto('/mail/sent');
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    expect(url(page).pathname).toBe('/mail/sent');
    expect(url(page).search).toBe('');
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
  });

  test('SPEC-5/AC-158 ở 1280: Mark unread rồi Back, và Trash rồi Back: URL không phải route thư, khung đọc trống, T1 vẫn chưa đọc, không có lời gọi đánh dấu đã đọc sau Mark unread', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, { inbox: [row('T1', 'Thư T1', true)], sent: [row('T2', 'Thư T2 đã gửi')] });
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Mark unread' }).click();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    expect(url(page).pathname).toBe('/inbox');
    await page.goBack();
    expect(url(page).pathname).not.toContain('/mail/thread/');
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    await expect(rowOf(page, 'Thư T1').getByRole('img', { name: 'Chưa đọc' })).toBeVisible();
    expect(box.calls.filter((call) => call === 'POST /api/mail/threads/T1/read')).toHaveLength(1);
    await page.goto('/mail/sent');
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click();
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    await page.goBack();
    expect(url(page).pathname).not.toContain('/mail/thread/');
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
  });

  test('SPEC-5/AC-159 ở 375, Sent: Mark unread và Chuyển vào Trash về danh sách Sent (Sent đang chọn, thanh dưới, nút Soạn thư nổi, hàng chọn view hiện lại); Back không mở lại màn đọc', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    await mockMailbox(page, { sent: [row('T2', 'Thư T2 đã gửi'), row('T9', 'Thư T9 đã gửi')] });
    for (const action of ['Mark unread', 'Chuyển vào Trash']) {
      await page.goto('/mail/sent');
      await rowOf(page, 'Thư T2 đã gửi').click();
      await expect(page.getByRole('article')).toHaveCount(1);
      await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
      await bar(page).getByRole('button', { name: action }).click();
      await expect(listPane(page)).toBeVisible();
      expect(url(page).pathname).toBe('/mail/sent');
      await expect(page.getByRole('navigation', { name: 'Hộp thư', exact: true }).getByRole('link', { name: 'Sent', exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.app-bottom-nav')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
      if (action === 'Chuyển vào Trash') await expect(rowOf(page, 'Thư T2 đã gửi')).toHaveCount(0);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-159-${action === 'Mark unread' ? 'unread' : 'trash'}`) });
      await page.goBack();
      expect(url(page).pathname).not.toContain('/mail/thread/');
      await expect(page.getByRole('article')).toHaveCount(0);
    }
  });

  test('SPEC-5/AC-160 Trash từ khung đọc ở Sent: toast Undo hiện ngay ở danh sách Sent trong khung nhìn, Undo mở lại hội thoại (?view=sent) và toast mất; sau giây thứ 10 toast mất, hội thoại vẫn ở Trash', async ({ page }) => {
    test.slow();
    const box = await mockMailbox(page, { sent: [row('T2', 'Thư T2 đã gửi'), row('T9', 'Thư T9 đã gửi')] });
    await page.goto('/mail/sent');
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(page.getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click();
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    // Toast hiện trên màn danh sách của Sent: route thư đã được thay bằng route danh sách, khung đọc/màn đọc đã đóng.
    expect(url(page).pathname).toBe('/mail/sent');
    await expect(page.getByRole('article')).toHaveCount(0);
    await expect(rowOf(page, 'Thư T9 đã gửi')).toBeVisible();
    const viewport = page.viewportSize()!;
    const b = await rect(undo);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(viewport.height);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-160') });
    await undo.click();
    await expect(page.getByRole('article')).toHaveCount(1);
    expect(url(page).pathname).toBe('/mail/thread/T2');
    expect(url(page).searchParams.get('view')).toBe('sent');
    await expect(undo).toHaveCount(0);
    expect(box.lists.sent.map((r) => r.threadId)).toContain('T2');
    await page.goto('/mail/sent');
    await rowOf(page, 'Thư T2 đã gửi').click();
    await expect(page.getByRole('article')).toHaveCount(1);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click();
    await expect(undo).toBeVisible();
    await expect(undo).toHaveCount(0, { timeout: 12_000 });
    expect(box.lists.trash.map((r) => r.threadId)).toEqual(['T2']);
  });

  test('SPEC-5/AC-160 cuộn xuống rồi Trash từ khung đọc: toast Undo nằm trọn trong khung nhìn, không che nút Soạn thư nổi (375 và 1280)', async ({ page }) => {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.width, height: 500 });
    const box = await mockMailbox(page, { inbox: Array.from({ length: 20 }, (_, index) => row(`T${index + 1}`, `Thư số ${index + 1}`)) });
    box.longBody = true;
    await page.goto('/inbox');
    // Cuộn danh sách (trang và cột danh sách) tới cuối rồi mở thư cuối; cuộn tiếp trong thư đọc tới cuối rồi mới bấm Trash trên thanh thao tác.
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const pane = document.querySelector('.mail-list-pane');
      if (pane) pane.scrollTop = pane.scrollHeight;
    });
    await rowOf(page, 'Thư số 20').click();
    await expect(page.getByRole('article')).toContainText('Đoạn 60 của Thư số 20');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrollBefore = await page.evaluate(() => window.scrollY + (document.querySelector('.mail-list-pane')?.scrollTop ?? 0));
    expect(scrollBefore).toBeGreaterThan(0);
    await bar(page).getByRole('button', { name: 'Chuyển vào Trash' }).click({ noWaitAfter: true });
    const toast = page.getByRole('status').filter({ hasText: 'Undo' });
    await expect(toast).toBeVisible();
    // Toast phải trong khung nhìn ngay lúc hiện (kể cả khi cuộn trước đó còn giữ) và còn trong khung nhìn khi người dùng cuộn danh sách xuống trong 10 giây Undo.
    const fab = page.locator('.floating-action');
    const inView = async () => {
      const b = await rect(toast);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(size.width);
      expect(b.y + b.height).toBeLessThanOrEqual(500);
      if (await fab.isVisible()) {
        const f = await rect(fab);
        expect(b.y + b.height <= f.y || f.y + f.height <= b.y || b.x + b.width <= f.x || f.x + f.width <= b.x).toBe(true);
      }
    };
    await inView();
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const pane = document.querySelector('.mail-list-pane');
      if (pane) pane.scrollTop = pane.scrollHeight;
    });
    expect(await page.evaluate(() => window.scrollY + (document.querySelector('.mail-list-pane')?.scrollTop ?? 0))).toBeGreaterThan(0);
    await inView();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-160-cuon') });
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('article')).toHaveCount(1);
  });

  test('SPEC-5/AC-152 (có ?view=trash) link tới thư T3 của Trash: khung đọc hiện T3 với đúng hai nút Mark unread và Restore; ở 1280 cột danh sách ở Trash và dòng T3 được chọn', async ({ page }, testInfo) => {
    await mockMailbox(page, { inbox: [row('T1', 'Thư T1', true)], trash: [row('T3', 'Thư T3 ở Trash')] });
    await page.goto('/mail/thread/T3?view=trash');
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('article')).toContainText('Nội dung Thư T3 ở Trash');
    await expect(bar(page).locator('button[aria-label="Mark unread"], button[aria-label="Restore"]')).toHaveCount(2);
    await expect(bar(page).getByRole('button', { name: 'Mark unread' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: 'Restore' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: 'Chuyển vào Trash' })).toHaveCount(0);
    if (testInfo.project.name === 'w1280') {
      await expect(page.getByRole('link', { name: 'Trash', exact: true }).first()).toHaveAttribute('aria-current', 'page');
      await expect(selected(page)).toHaveCount(1);
      await expect(rowOf(page, 'Thư T3 ở Trash')).toHaveAttribute('data-selected', 'true');
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-152') });
  });

  test('SPEC-5/AC-161 ở 1280: link tới T1 với ?view=abc, ?view=search, ?view= rỗng, ?view=SENT: cột danh sách ở Inbox, khung đọc hiện T1, không lỗi', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, inbox3());
    for (const query of ['?view=abc', '?view=search', '?view=', '?view=SENT']) {
      await page.goto(`/mail/thread/T1${query}`);
      await expect(readerPane(page).getByRole('article')).toHaveCount(1);
      await inboxCurrent(page);
      await expect(rowOf(page, 'Thư T2')).toBeVisible();
      await expect(readerPane(page).getByRole('alert')).toHaveCount(0);
    }
  });

  test('SPEC-5/AC-164 bộ nút của thanh thao tác theo view ở 1280 và 375: tên đúng, vùng chạm 44x44px ở 375, tiêu đề 200 ký tự cắt, mọi nút trong khung nhìn, không nút nào ngoài bộ', async ({ page }, testInfo) => {
    const subject = 'T'.repeat(200);
    await mockMailbox(page, {
      inbox: [row('V1', subject)], sent: [row('V2', subject)], spam: [row('V3', subject)], trash: [row('V4', subject)], imported: [row('V5', subject)],
    });
    const expected: Record<string, string[]> = {
      inbox: ['Mark unread', 'Chuyển vào Trash'],
      sent: ['Mark unread', 'Chuyển vào Trash'],
      spam: ['Mark unread', 'Not spam', 'Chuyển vào Trash'],
      trash: ['Mark unread', 'Restore'],
      imported: ['Mark unread', 'Chuyển về Inbox'],
    };
    const ids: Record<string, string> = { inbox: 'V1', sent: 'V2', spam: 'V3', trash: 'V4', imported: 'V5' };
    const viewport = page.viewportSize()!;
    for (const [view, names] of Object.entries(expected)) {
      await page.goto(`/mail/thread/${ids[view]}?view=${view}`);
      await expect(page.getByRole('article')).toHaveCount(1);
      const buttons = bar(page).locator('button:not(.conversation-back)');
      await expect(buttons).toHaveCount(names.length);
      expect(await buttons.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(names);
      for (const button of await buttons.all()) {
        const b = await rect(button);
        if (testInfo.project.name === 'w375') {
          expect(b.width).toBeGreaterThanOrEqual(44);
          expect(b.height).toBeGreaterThanOrEqual(44);
        }
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(viewport.width);
      }
      if (testInfo.project.name === 'w375') expect(await bar(page).locator('.conversation-subject').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await noScrollX(page);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-164-${view}`) });
    }
  });

  test('SPEC-5/AC-165 ở 1280: link tới hội thoại thứ 35 của Sent: 20 dòng và Load more, không dòng nào được chọn, không tải trang thứ hai; sau Load more có 35 dòng và dòng đó được chọn (#fff4ed, vạch 3px #b8380f)', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const box = await mockMailbox(page, { sent: Array.from({ length: 35 }, (_, index) => row(`S${index + 1}`, `Thư gửi ${index + 1}`)) });
    await page.goto('/mail/thread/S35?view=sent');
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await expect(listPane(page).locator('li.thread-row')).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Load more' })).toBeVisible();
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
    expect(box.calls.filter((call) => call.startsWith('GET /api/mail/threads?') && call.includes('cursor='))).toHaveLength(0);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(listPane(page).locator('li.thread-row')).toHaveCount(35);
    const chosen = rowOf(page, 'Thư gửi 35');
    await expect(chosen).toHaveAttribute('data-selected', 'true');
    expect(await chosen.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])).toEqual(['rgb(251, 234, 223)', SHADOW_CARD]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-165') });
  });

  test('SPEC-5/AC-168 ở 1280: đang đọc ở Inbox bấm Sent ở sidebar: URL là /mail/sent, danh sách Sent với Sent đang chọn, khung đọc "Chọn một thư để đọc", không dòng nào được chọn', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockMailbox(page, inbox3());
    await page.goto('/inbox');
    await rowOf(page, 'Thư T1').click();
    await expect(readerPane(page).getByRole('article')).toHaveCount(1);
    await page.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link', { name: 'Sent' }).click();
    await expect(rowOf(page, 'Thư đã gửi S1')).toBeVisible();
    expect(url(page).pathname).toBe('/mail/sent');
    expect(url(page).search).toBe('');
    await expect(page.getByRole('link', { name: 'Sent', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    await expect(readerPane(page).getByRole('heading', { name: EMPTY })).toBeVisible();
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
  });
});

// PLAN-6/TK-34: dòng thư 40px ở 1280, hai dòng ở 375, vạch trái 3px và màu nhấn có giới hạn (SPEC-5/R-03, R-04, SRC-149#L42, SRC-149#L54, SRC-149#L67, SRC-151#L27, SRC-151#L30, SRC-152#L27).
test.describe('thẻ thư 76px (PLAN-6/TK-34)', () => {
  const only = (testInfo: { project: { name: string } }, project: 'w1280' | 'w375') => test.skip(testInfo.project.name !== project);
  const ACCENT = 'rgb(168, 70, 39)';
  const ACCENT_DARK = 'rgb(220, 184, 164)';
  const MUTED = 'rgb(107, 98, 90)';
  const inbox = (page: Page) => page.locator('.mail-list-pane li.thread-row, .thread-list li.thread-row');
  const rowOf = (page: Page, subject: string) => page.locator('li.thread-row').filter({ hasText: subject });
  const EMPTY = 'Chọn một thư để đọc';
  const FIVE_MIN_AGO = () => Date.now() - 5 * 60_000 - 1000;
  const person = (name: string, address?: string) => ({ name, isSelf: false, ...(address !== undefined && { address }) });
  const NAME30 = (letter: string) => letter.repeat(30);
  const widths = (page: Page, width: number) => page.setViewportSize({ width, height: 720 });
  // Đo từng phần của dòng thư (hộp, và có bị cắt hay không).
  const info = (row: Locator) =>
    row.evaluate((li) => {
      const pick = (selector: string) => {
        const el = li.querySelector(selector);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.x, right: b.right, y: b.y, width: b.width, height: b.height, clipped: el.scrollWidth > el.clientWidth, color: getComputedStyle(el).color, weight: getComputedStyle(el).fontWeight };
      };
      const li0 = li.getBoundingClientRect();
      return {
        x: li0.x,
        right: li0.right,
        height: li0.height,
        dot: pick('.thread-row-dot'),
        senders: pick('[data-testid="senders"]'),
        names: Array.from(li.querySelectorAll('.thread-row-name')).map((el) => ({ clipped: el.scrollWidth > el.clientWidth, x: el.getBoundingClientRect().x, right: el.getBoundingClientRect().right, width: el.getBoundingClientRect().width })),
        more: pick('.thread-row-more'),
        count: pick('.thread-row-count'),
        line: pick('.thread-row-line'),
        subject: pick('[data-testid="subject"]'),
        snippet: pick('[data-testid="snippet"]'),
        time: pick('[data-testid="time"]'),
        actions: pick('.thread-row-actions'),
        action: pick('.thread-row-action'),
        lineHeight: parseFloat(getComputedStyle(li).lineHeight),
      };
    });
  type Info = Awaited<ReturnType<typeof info>>;
  const notNull = <T,>(value: T | null): T => {
    expect(value).not.toBeNull();
    return value as T;
  };
  // Số ký tự đầu của tiêu đề còn hiện được trong vùng tiêu đề kèm snippet: đo bằng canvas với đúng font của dòng.
  const visibleChars = (row: Locator) =>
    row.evaluate((li) => {
      const line = li.querySelector('.thread-row-line') as HTMLElement;
      const subject = (li.querySelector('[data-testid="subject"]') as HTMLElement).textContent ?? '';
      const style = getComputedStyle(line);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = line.clientWidth;
      let count = 0;
      while (count < subject.length && ctx.measureText(subject.slice(0, count + 1) + '…').width <= room) count++;
      return count;
    });
  const noWrap = (state: Info) => {
    for (const part of [state.senders, state.line, state.time]) expect(notNull(part).height).toBeLessThanOrEqual(state.lineHeight + 1);
  };

  test('SPEC-5/AC-04 skeleton năm dòng cao bằng dòng thư: thẻ 76px ở 1280, ở 375 hai dòng chữ giả và cao bằng dòng thư hai dòng đo sau đó', async ({ page }, testInfo) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { threads: async () => (await gate, { threads: [1, 2, 3].map((i) => thread(i, { subject: 'Tiêu đề ngắn', snippet: 'Đoạn trích ngắn' })), nextCursor: null }) });
    await page.goto('/inbox');
    const skeleton = page.locator('[data-skeleton-row]');
    await expect(skeleton).toHaveCount(5);
    const heights = await skeleton.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    const bars = await skeleton.first().evaluate((el) => [getComputedStyle(el, '::before').content, getComputedStyle(el, '::after').content, getComputedStyle(el, '::after').display]);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-04-tk34') });
    release();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    const rowHeights = await inbox(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    if (testInfo.project.name.endsWith('w1280')) {
      expect(heights).toEqual([76, 76, 76, 76, 76]);
      expect(rowHeights).toEqual([76, 76, 76]);
    } else {
      expect(bars[0]).not.toBe('none');
      expect(bars[1]).not.toBe('none');
      expect(bars[2]).not.toBe('none');
      for (const height of heights) expect(height).toBe(rowHeights[0]);
      expect(rowHeights[0]).toBeGreaterThan(40);
    }
  });

  test('SPEC-5/AC-06 lần tải đầu lỗi (chế độ Sáng): banner nền #f9ebe8 chữ #8f2a1f có nút "Try again" phía trên danh sách và 0 dòng thư', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'light' })));
    await mockApi(page, { threads: () => 503 });
    await page.goto('/inbox');
    const banner = page.locator('.thread-list').getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    expect(await banner.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(249, 235, 232)', 'rgb(143, 42, 31)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-06-tk34') });
  });

  test('SPEC-5/AC-171 chế độ Tối ở 1280: banner lỗi tải đầu của Inbox nền #38221f chữ #e3aaa1 với "Try again"; ô Tiêu đề focus có viền #b9795a và vòng 0 0 0 4px rgb(185 121 90 / 40%)', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'dark' })));
    await mockApi(page, { threads: () => 503 });
    await page.goto('/inbox');
    const banner = page.locator('.thread-list').getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(await banner.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(56, 34, 31)', 'rgb(227, 170, 161)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-171-banner') });
  });

  test('SPEC-5/AC-171 chế độ Tối ở 1280, /mail/compose: ô Tiêu đề focus có viền #b9795a và vòng 0 0 0 4px rgb(185 121 90 / 40%)', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'dark' })));
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.route('**/api/mail/signature', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
    await page.goto('/mail/compose');
    const subject = page.getByLabel('Subject');
    await expect(subject).toBeVisible();
    await subject.click();
    await expect.poll(() => subject.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(185, 121, 90)');
    expect(await subject.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('rgba(185, 121, 90, 0.4) 0px 0px 0px 4px');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-171-focus') });
  });

  test('SPEC-5/AC-11 ở 1280: tiêu đề 200 ký tự và snippet 300 ký tự cùng một dòng chữ trong thẻ cao 76px, phần dài bị cắt bằng dấu ba chấm, không xuống hàng; ba tên người gửi rồi "+2"', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1, { subject: 'T'.repeat(200), snippet: 'S'.repeat(300), senders: [person('An'), person('Bình'), person('Chi')], moreSenders: 2, messageCount: 1 })], nextCursor: null }) });
    await page.goto('/inbox');
    const li = page.locator('li.thread-row');
    await expect(li).toHaveCount(1);
    const state = await info(li);
    expect(state.height).toBe(76);
    const line = notNull(state.line);
    expect(line.width).toBeGreaterThan(0);
    expect(line.clipped).toBe(true);
    expect(line.height).toBeLessThanOrEqual(state.lineHeight + 1);
    expect(await li.locator('.thread-row-line').evaluate((el) => [getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace])).toEqual(['ellipsis', 'nowrap']);
    expect(Math.abs(notNull(state.subject).y - notNull(state.snippet).y)).toBeLessThanOrEqual(1);
    await expect(li.getByTestId('senders')).toHaveText('An, Bình, Chi +2');
    noWrap(state);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-11-tk34') });
  });

  test('SPEC-5/AC-13 mọi view ở 375 và 1280, chế độ Sáng: màu nhấn #b8380f chỉ ở chấm và chữ đậm của thư chưa đọc; nút "Soạn thư", tên view không chọn và tiêu đề trang không dùng #b8380f; nút chính #3f4040', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'vi', theme: 'light' })));
    await mockApi(page, {
      threads: () => ({ threads: [thread(1, { subject: 'Thư chưa đọc', unread: true, snippet: 'Đoạn trích 1' }), thread(2, { subject: 'Thư đã đọc', unread: false, snippet: 'Đoạn trích 2' })], nextCursor: null }),
    });
    const wide = page.viewportSize()!.width >= 768;
    for (const view of ['inbox', 'sent', 'spam', 'trash', 'imported']) {
      await page.goto(view === 'inbox' ? '/inbox' : `/mail/${view}`);
      await expect(page.locator('li.thread-row')).toHaveCount(2);
      const unreadOnSent = view !== 'sent';
      const [unread, read] = [rowOf(page, 'Thư chưa đọc'), rowOf(page, 'Thư đã đọc')];
      const u = await info(unread);
      const r = await info(read);
      if (unreadOnSent) {
        expect(await unread.locator('.thread-row-dot').evaluate((el) => getComputedStyle(el).backgroundColor), `${view} chấm`).toBe(ACCENT);
        expect([notNull(u.senders).color, notNull(u.subject).color], `${view} chữ chưa đọc`).toEqual([ACCENT, ACCENT]);
        expect(Number(notNull(u.subject).weight)).toBeGreaterThanOrEqual(600);
      }
      // Thư đã đọc không có chấm và không dùng màu nhấn ở bất kỳ phần nào của dòng.
      expect(r.dot, `${view} đã đọc không chấm`).toBeNull();
      const painted = await read.evaluate((li, accent) => [li, ...Array.from(li.querySelectorAll('*'))].filter((el) => ['color', 'backgroundColor', 'borderTopColor'].some((prop) => (getComputedStyle(el) as unknown as Record<string, string>)[prop] === accent)).length, ACCENT);
      expect(painted, `${view} dòng đã đọc không dùng màu nhấn`).toBe(0);
      const compose = page.getByRole('link', { name: 'Soạn thư' });
      expect(await compose.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).not.toContain(ACCENT);
      if (wide) {
        const menu = mailMenu(page);
        for (const name of views.filter((name) => name.toLowerCase() !== view)) expect(await menu.getByRole('link', { name, exact: true }).evaluate((el) => getComputedStyle(el).color), name).not.toBe(ACCENT);
      } else {
        for (const name of views.filter((name) => name.toLowerCase() !== view)) expect(await viewRow(page).getByRole('link', { name, exact: true }).evaluate((el) => getComputedStyle(el).color), name).not.toBe(ACCENT);
      }
      expect(await page.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).color)).not.toBe(ACCENT);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-13-tk34') });
  });

  test('SPEC-5/AC-65 ở 1280, máy tối và chưa lưu lựa chọn: nền #191614, thẻ danh sách #232019, chữ #f1ebe4, sidebar #191614, mục chọn #33261f chữ #dcb8a4 không bóng, dòng chọn nền #33261f, chấm và chữ đậm chưa đọc #dcb8a4, "Soạn thư" #b9795a chữ #1c120d không bóng; mọi chữ trong danh sách tương phản từ 4.5', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockMailbox(page, { inbox: [mailboxRow('T1', 'Thư chưa đọc', true), mailboxRow('T2', 'Thư đã đọc', false)] });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(2);
    expect(await style(page.locator('.app-shell-content'), ['background-color'])).toEqual(['rgb(25, 22, 20)']);
    expect(await style(page.locator('body'), ['color'])).toEqual(['rgb(241, 235, 228)']);
    expect((await style(page.locator('ul.thread-list-rows'), ['background-color']))[0]).toBe('rgb(35, 32, 25)');
    expect(await mailMenu(page).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(25, 22, 20)');
    expect(await colors(mailMenu(page).getByRole('link', { name: 'Inbox' }))).toEqual(['rgb(51, 38, 31)', 'rgb(220, 184, 164)']);
    expect(await style(mailMenu(page).getByRole('link', { name: 'Inbox' }), ['box-shadow'])).toEqual(['none']);
    expect(await colors(page.getByRole('link', { name: 'Soạn thư' }))).toEqual(['rgb(185, 121, 90)', 'rgb(28, 18, 13)']);
    expect(await style(page.getByRole('link', { name: 'Soạn thư' }), ['box-shadow'])).toEqual(['none']);
    const unread = await info(rowOf(page, 'Thư chưa đọc'));
    expect([notNull(unread.senders).color, notNull(unread.subject).color]).toEqual([ACCENT_DARK, ACCENT_DARK]);
    expect(await rowOf(page, 'Thư chưa đọc').locator('.thread-row-dot').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(ACCENT_DARK);
    await rowOf(page, 'Thư đã đọc').click();
    await expect(page.getByRole('article')).toHaveCount(1);
    const chosen = rowOf(page, 'Thư đã đọc');
    await expect(chosen).toHaveAttribute('data-selected', 'true');
    expect(await chosen.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])).toEqual(['rgb(51, 38, 31)', SHADOW_CARD_DARK]);
    const lowest = await page.locator('.mail-list-pane').evaluate((pane) => {
      const parse = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]: number[]) => [r, g, b].map((v) => (v! / 255 <= 0.03928 ? v! / 255 / 12.92 : ((v! / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
      const backdrop = (el: Element): number[] => {
        for (let node: Element | null = el; node; node = node.parentElement) {
          const [r, g, b, a = 1] = parse(getComputedStyle(node).backgroundColor);
          if (a > 0.99) return [r!, g!, b!];
        }
        return [25, 22, 20];
      };
      let worst = 21;
      for (const el of Array.from(pane.querySelectorAll('*'))) {
        if (!Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.textContent!.trim() !== '')) continue;
        const fg = parse(getComputedStyle(el).color).slice(0, 3);
        const [l1, l2] = [lum(fg), lum(backdrop(el))].sort((a, b) => b - a);
        worst = Math.min(worst, (l1! + 0.05) / (l2! + 0.05));
      }
      return worst;
    });
    expect(lowest).toBeGreaterThanOrEqual(4.5);
    await logoLoaded(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-65-tk34') });
  });

  test('SPEC-5/AC-118 ở 1280, Sáng: mỗi dòng cao 40px; chỉ thư chưa đọc có chấm và chữ đậm #b8380f; dòng chọn (đã đọc) nền #fff4ed vạch trái 3px #b8380f; "Soạn thư" nền #3f4040; sau Mark unread không dòng nào được chọn và dòng vừa đặt chưa đọc có chấm và chữ đậm #b8380f', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockMailbox(page, { inbox: [mailboxRow('T1', 'Thư chưa đọc', true), mailboxRow('T2', 'Thư đã đọc', false)] });
    await page.goto('/mail');
    await expect(inbox(page)).toHaveCount(2);
    expect(await inbox(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))).toEqual([76, 76]);
    const unread = await info(rowOf(page, 'Thư chưa đọc'));
    expect(notNull(unread.dot).width).toBe(6);
    expect([notNull(unread.senders).color, notNull(unread.subject).color]).toEqual([ACCENT, ACCENT]);
    expect(Number(notNull(unread.subject).weight)).toBeGreaterThanOrEqual(600);
    const read = await info(rowOf(page, 'Thư đã đọc'));
    expect(read.dot).toBeNull();
    expect([notNull(read.senders).color, notNull(read.subject).color]).not.toContain(ACCENT);
    expect(await page.getByRole('link', { name: 'Soạn thư' }).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
    await rowOf(page, 'Thư đã đọc').click();
    await expect(page.getByRole('article')).toHaveCount(1);
    const chosen = rowOf(page, 'Thư đã đọc');
    expect(await chosen.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])).toEqual(['rgb(251, 234, 223)', SHADOW_CARD]);
    expect(notNull((await info(chosen)).dot ?? { width: 0 }).width).toBe(0);
    await page.locator('.conversation-bar').getByRole('button', { name: 'Mark unread' }).click();
    await expect(page.locator('.mail-reader-pane').getByRole('heading', { name: EMPTY })).toBeVisible();
    await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
    for (const el of await inbox(page).all()) expect(await el.evaluate((li) => [getComputedStyle(li).backgroundColor, getComputedStyle(li).boxShadow])).not.toEqual(['rgb(251, 234, 223)', SHADOW_CARD]);
    const nowUnread = await info(rowOf(page, 'Thư đã đọc'));
    expect(notNull(nowUnread.dot).width).toBe(6);
    expect([notNull(nowUnread.senders).color, notNull(nowUnread.subject).color]).toEqual([ACCENT, ACCENT]);
    expect(Number(notNull(nowUnread.subject).weight)).toBeGreaterThanOrEqual(600);
    for (const el of await inbox(page).all()) expect(await el.evaluate((li) => getComputedStyle(li).boxShadow)).toBe(SHADOW_CARD);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-118') });
  });

  test('SPEC-5/AC-128 Tối ở 1280: dòng chọn nền #3a2119 vạch 3px #f0754f, chấm và chữ đậm chưa đọc #f0754f, nút "Compose" nền #cf4416; ở 375 Sáng không có dòng chọn, thư chưa đọc vẫn có chấm và chữ đậm #b8380f', async ({ page }, testInfo) => {
    const dark = testInfo.project.name === 'w1280';
    await page.addInitScript((theme) => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme })), dark ? 'dark' : 'light');
    await mockMailbox(page, { inbox: [mailboxRow('T1', 'Thư chưa đọc', true), mailboxRow('T2', 'Thư đã đọc', false)] });
    await page.goto('/mail');
    await expect(inbox(page)).toHaveCount(2);
    const unread = await info(rowOf(page, 'Thư chưa đọc'));
    const accent = dark ? ACCENT_DARK : ACCENT;
    expect([notNull(unread.senders).color, notNull(unread.subject).color]).toEqual([accent, accent]);
    expect(Number(notNull(unread.subject).weight)).toBeGreaterThanOrEqual(600);
    expect(await rowOf(page, 'Thư chưa đọc').locator('.thread-row-dot').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(accent);
    if (dark) {
      expect(await page.getByRole('link', { name: 'Compose' }).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(185, 121, 90)');
      await rowOf(page, 'Thư đã đọc').click();
      await expect(page.getByRole('article')).toHaveCount(1);
      expect(await rowOf(page, 'Thư đã đọc').evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])).toEqual(['rgb(51, 38, 31)', SHADOW_CARD_DARK]);
    } else {
      await expect(page.locator('li.thread-row[data-selected]')).toHaveCount(0);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-128') });
  });

  // PLAN-6/TK-43, SPEC-5/R-03, AC-170: thẻ thư riêng, avatar năm tông theo địa chỉ, Tối giảm bão hòa.
  test('SPEC-5/AC-170 ở 1280: mỗi thư là thẻ riêng bo 16, viền #eadfd3, bóng nhẹ, cách nhau 6px; avatar tròn chữ #2a2420 nền một trong năm tông, cùng địa chỉ (hoa/thường) cùng tông; Tối có filter saturate(0.6)', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    const TONES = ['rgb(201, 138, 107)', 'rgb(141, 160, 179)', 'rgb(165, 150, 184)', 'rgb(201, 173, 122)', 'rgb(143, 174, 154)'];
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'light' })));
    await mockApi(page, {
      threads: () => ({
        threads: [
          thread(1, { subject: 'Thư Một', unread: true, senders: [person('Ánh', 'anh@example.test')] }),
          thread(2, { subject: 'Thư Hai', senders: [person('', '')] }),
          thread(3, { subject: 'Thư Ba', senders: [person('An', 'An@example.test')] }),
          thread(4, { subject: 'Thư Bốn', senders: [person('an', 'an@example.test')] }),
        ],
        nextCursor: null,
      }),
    });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(4);
    const cards = await inbox(page).evaluateAll((els) =>
      els.map((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const avatar = el.querySelector('.thread-row-avatar')!;
        const a = getComputedStyle(avatar);
        return { radius: style.borderTopLeftRadius, border: style.borderTopColor, width: style.borderTopWidth, shadow: style.boxShadow, top: rect.top, bottom: rect.bottom, bg: style.backgroundColor, letter: avatar.textContent, tone: a.backgroundColor, color: a.color, filter: a.filter, round: a.borderRadius, size: avatar.getBoundingClientRect().height };
      }),
    );
    for (const card of cards) {
      expect([card.radius, card.border, card.width, card.shadow, card.bg]).toEqual(['16px', 'rgb(234, 223, 211)', '1px', SHADOW_CARD, 'rgb(255, 255, 255)']);
      expect([card.color, card.filter, card.size]).toEqual(['rgb(42, 36, 32)', 'none', 44]);
      expect(TONES).toContain(card.tone);
    }
    for (let i = 1; i < cards.length; i += 1) expect(Math.round(cards[i]!.top - cards[i - 1]!.bottom)).toBe(6);
    expect([cards[0]!.letter, cards[1]!.letter]).toEqual(['Á', '?']);
    expect(cards[2]!.tone).toBe(cards[3]!.tone);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-170') });
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'dark' })));
    await page.reload();
    await expect(inbox(page)).toHaveCount(4);
    expect(await inbox(page).first().evaluate((el) => [getComputedStyle(el).boxShadow, getComputedStyle(el.querySelector('.thread-row-avatar')!).filter])).toEqual([SHADOW_CARD_DARK, 'saturate(0.6)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-170-dark') });
  });

  test('SPEC-5/AC-131 ở 1280: thẻ cao 76px, từ trái sang phải chấm, người gửi kèm số thư, tiêu đề kèm snippet, thời gian, nút icon; snippet bị cắt trước rồi tiêu đề; người gửi và thời gian không bị cắt; không xuống hàng', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    // SPEC-5 4.1.0: tiêu đề 20 ký tự (60 ký tự không vừa vùng tiêu đề khoảng 210px ở cột 420px; SRC-154#L18).
    const TITLE_20 = 'Báo giá tháng 10 xyz';
    expect(TITLE_20).toHaveLength(20);
    await mockApi(page, {
      threads: () => ({
        threads: [
          thread(1, { subject: TITLE_20, snippet: 'S'.repeat(300), senders: [person('An')], messageCount: 3, unread: true, internalDate: FIVE_MIN_AGO() }),
          thread(2, { subject: 'T'.repeat(200), snippet: 'S'.repeat(300), senders: [person('An')], messageCount: 1, internalDate: FIVE_MIN_AGO() }),
        ],
        nextCursor: null,
      }),
    });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(2);
    const first = await info(inbox(page).nth(0));
    const second = await info(inbox(page).nth(1));
    expect(first.height).toBe(76);
    expect(second.height).toBe(76);
    const order = [first.dot, first.senders, first.line, first.time, first.actions].map((part) => notNull(part).x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(notNull(first.count).x).toBeGreaterThanOrEqual(notNull(first.senders).x);
    expect(notNull(first.count).right).toBeLessThanOrEqual(notNull(first.senders).right + 1);
    expect(notNull(first.action).x).toBeGreaterThanOrEqual(notNull(first.time).right);
    expect(await inbox(page).nth(0).getByTestId('time').textContent()).toBe('5 phút trước');
    // SPEC-5 5.0.0 (AC-131): vùng tiêu đề kèm snippet hiện ít nhất một ký tự của tiêu đề (avatar 44px nên 20 ký tự không còn chắc hiện đủ); thời gian không bị cắt.
    expect(await inbox(page).nth(0).getByTestId('subject').textContent()).toBe(TITLE_20);
    expect(notNull(first.subject).x).toBeLessThan(notNull(first.line).right);
    expect(notNull(first.line).clipped).toBe(true);
    expect(notNull(first.time).clipped).toBe(false);
    expect(notNull(first.senders).clipped).toBe(false);
    // Tiêu đề 200 ký tự cũng bị cắt, snippet không còn hiện.
    expect(notNull(second.line).clipped).toBe(true);
    expect(notNull(second.snippet).x).toBeGreaterThanOrEqual(notNull(second.line).right);
    expect(notNull(second.time).clipped).toBe(false);
    expect(notNull(second.senders).clipped).toBe(false);
    noWrap(first);
    noWrap(second);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-131') });
  });

  test('SPEC-5/AC-132 ở 375: skeleton hai dòng chữ giả cao bằng dòng thư; dòng thư tự giãn đúng hai dòng chữ, phần dài bị cắt, ba tên người gửi rồi "+2"; trang không cuộn ngang', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, {
      threads: async () => (await gate, { threads: [thread(1, { subject: 'T'.repeat(200), snippet: 'S'.repeat(300), senders: [person('An'), person('Bình'), person('Chi')], moreSenders: 2, messageCount: 1 })], nextCursor: null }),
    });
    await page.goto('/inbox');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    const skeletonHeights = await page.locator('[data-skeleton-row]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    release();
    await expect(page.locator('li.thread-row')).toHaveCount(1);
    const li = page.locator('li.thread-row');
    const state = await info(li);
    const line = notNull(state.line);
    const senders = notNull(state.senders);
    expect(skeletonHeights.every((height) => height === state.height)).toBe(true);
    expect(senders.height).toBeLessThanOrEqual(state.lineHeight + 1);
    expect(line.height).toBeLessThanOrEqual(state.lineHeight + 1);
    expect(line.y).toBeGreaterThanOrEqual(senders.y + senders.height - 1);
    expect(line.clipped).toBe(true);
    expect(state.height).toBeLessThan(state.lineHeight * 3);
    expect(state.height).toBeGreaterThan(state.lineHeight * 2);
    await expect(li.getByTestId('senders')).toHaveText('An, Bình, Chi +2');
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-132') });
  });

  test('SPEC-5/AC-142 ở 1040: ba người gửi tên 30 ký tự và 5 thư: cột người gửi không quá 40% bề rộng dòng, mỗi tên bị cắt, "(5)" hiện đủ, thời gian không bị cắt, tiêu đề còn ít nhất một ký tự; dòng 76px không xuống hàng', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await widths(page, 1040);
    await mockApi(page, { threads: () => ({ threads: [thread(1, { subject: 'T'.repeat(60), senders: [person(NAME30('A')), person(NAME30('B')), person(NAME30('C'))], messageCount: 5, internalDate: FIVE_MIN_AGO() })], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(1);
    expect((await page.locator('.mail-list-pane').boundingBox())!.width).toBe(380);
    const state = await info(inbox(page));
    expect(state.height).toBe(76);
    expect(notNull(state.senders).width / (state.right - state.x)).toBeLessThanOrEqual(0.4);
    expect(state.names).toHaveLength(3);
    for (const name of state.names) expect(name.clipped).toBe(true);
    const count = notNull(state.count);
    expect(count.clipped).toBe(false);
    expect(count.right).toBeLessThanOrEqual(notNull(state.senders).right + 1);
    expect(await inbox(page).locator('.thread-row-count').textContent()).toContain('(5)');
    expect(notNull(state.time).clipped).toBe(false);
    expect(await inbox(page).getByTestId('time').textContent()).toBe('5 phút trước');
    expect(await visibleChars(inbox(page))).toBeGreaterThanOrEqual(1);
    noWrap(state);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-142') });
  });

  test('SPEC-5/AC-143 ở 375: nút "Chuyển vào Trash" nằm cuối dòng, vùng chạm không nhỏ hơn 44x44px, bấm không mở hội thoại', async ({ page }, testInfo) => {
    only(testInfo, 'w375');
    await mockMailbox(page, { inbox: [mailboxRow('T1', 'Thư T1')] });
    await page.goto('/inbox');
    const li = page.locator('li.thread-row');
    const button = li.getByRole('button', { name: 'Chuyển vào Trash' });
    const box = (await button.boundingBox())!;
    const rowBox = (await li.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeGreaterThanOrEqual(rowBox.x + rowBox.width - 16);
    const state = await info(li);
    expect(box.x).toBeGreaterThanOrEqual(notNull(state.time).right - 1);
    await button.click();
    expect(new URL(page.url()).pathname).toBe('/inbox');
    await expect(page.getByRole('article')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-143') });
  });

  test('SPEC-5/AC-154 ở 1280: chấm chưa đọc 6px ở đầu dòng trước "An", "(5)" muted ngay sau tên; hội thoại đã đọc không chấm nhưng có "(5)"; hội thoại 1 thư không số thư; dòng 40px', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await mockApi(page, {
      threads: () => ({
        threads: [
          thread(1, { subject: 'X', senders: [person('Cu')], messageCount: 1, unread: true }),
          thread(2, { subject: 'Y', senders: [person('An')], messageCount: 5, unread: true }),
          thread(3, { subject: 'Z', senders: [person('Binh')], messageCount: 5, unread: false }),
        ],
        nextCursor: null,
      }),
    });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(3);
    const [x, y, z] = [await info(rowOf(page, 'X')), await info(rowOf(page, 'Y')), await info(rowOf(page, 'Z'))];
    for (const state of [x, y, z]) expect(state.height).toBe(76);
    const dot = notNull(y.dot);
    expect([dot.width, dot.height]).toEqual([6, 6]);
    expect(dot.right).toBeLessThanOrEqual(notNull(y.names[0]).x);
    expect(await rowOf(page, 'Y').getByTestId('senders').textContent()).toBe('An (5)');
    const count = notNull(y.count);
    expect(count.color).toBe(MUTED);
    expect(count.x - notNull(y.names[0]).right).toBeLessThanOrEqual(8);
    expect(count.x).toBeGreaterThanOrEqual(notNull(y.names[0]).right);
    expect(z.dot).toBeNull();
    expect(await rowOf(page, 'Z').getByTestId('senders').textContent()).toBe('Binh (5)');
    expect(notNull(z.count).color).toBe(MUTED);
    expect(notNull(x.dot).width).toBe(6);
    expect(x.count).toBeNull();
    expect(await rowOf(page, 'X').getByTestId('senders').textContent()).toBe('Cu');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-154') });
  });

  test('SPEC-5/AC-166 ở 1040: bốn người gửi tên 30 ký tự, 5 thư: cột người gửi không quá 40% bề rộng dòng, mỗi tên bị cắt, "+1" rồi "(5)" hiện đủ theo thứ tự, "(5)" muted; dòng 76px không xuống hàng', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await widths(page, 1040);
    await mockApi(page, { threads: () => ({ threads: [thread(1, { subject: 'T'.repeat(60), senders: [person(NAME30('A')), person(NAME30('B')), person(NAME30('C'))], moreSenders: 1, messageCount: 5 })], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(inbox(page)).toHaveCount(1);
    const state = await info(inbox(page));
    expect(state.height).toBe(76);
    expect(notNull(state.senders).width / (state.right - state.x)).toBeLessThanOrEqual(0.4);
    expect(state.names).toHaveLength(3);
    for (const name of state.names) expect(name.clipped).toBe(true);
    const [more, count] = [notNull(state.more), notNull(state.count)];
    expect(more.clipped).toBe(false);
    expect(count.clipped).toBe(false);
    const xs = [...state.names.map((name) => name.x), more.x, count.x];
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(count.right).toBeLessThanOrEqual(notNull(state.senders).right + 1);
    expect(count.color).toBe(MUTED);
    await expect(inbox(page).getByTestId('senders')).toContainText('+1 (5)');
    noWrap(state);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-166') });
  });

  test('SPEC-5/AC-169 ở 1040, English: Sent hai người nhận tên 30 ký tự ("To:"), Spam hai nút icon, Inbox "5 min ago" (SRC-77; fixture "5 minutes ago" của AC dài hơn bản dịch): dòng 76px không xuống hàng, tiêu đề còn ít nhất một ký tự, thời gian không bị cắt', async ({ page }, testInfo) => {
    only(testInfo, 'w1280');
    await widths(page, 1040);
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'light' })));
    const sender = [person(NAME30('A')), person(NAME30('B'))];
    await mockApi(page, {
      threads: (url) => {
        const view = url.searchParams.get('view');
        const extra = view === 'sent' ? { recipients: [NAME30('P'), NAME30('Q')], moreRecipients: 0, senders: [] } : { senders: sender };
        return { threads: [thread(1, { subject: 'T'.repeat(60), messageCount: 3, unread: view !== 'sent', internalDate: FIVE_MIN_AGO(), ...extra })], nextCursor: null };
      },
    });
    for (const view of ['sent', 'spam', 'inbox']) {
      await page.goto(`/mail/${view}`);
      await expect(inbox(page)).toHaveCount(1);
      const state = await info(inbox(page));
      expect(state.height, view).toBe(76);
      expect(notNull(state.time).clipped, view).toBe(false);
      expect(await inbox(page).getByTestId('time').textContent(), view).toBe('5 min ago');
      expect(await visibleChars(inbox(page)), view).toBeGreaterThanOrEqual(1);
      noWrap(state);
      if (view === 'sent') await expect(inbox(page).getByTestId('senders')).toContainText('To:');
      if (view === 'spam') expect(await inbox(page).locator('.thread-row-action').count()).toBe(2);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-169-${view}`) });
    }
  });
});
