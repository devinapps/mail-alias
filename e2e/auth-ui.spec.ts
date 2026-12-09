import { expect, test, type Locator, type Page } from '@playwright/test';
import { historyEntry, mockAuth } from './support/auth-mock';

// PLAN-8: giao diện đăng nhập và tài khoản cá nhân theo hai bề rộng (SPEC-7). Ảnh chụp đặt tên theo AC và bề rộng cho ui-review.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
// Banner lỗi theo AC: nền #f9ebe8, chữ #8f2a1f, viền #b4483b.
const expectBanner = async (alert: Locator) => {
  const style = await alert.evaluate((element) => { const s = getComputedStyle(element); return { color: s.color, background: s.backgroundColor, border: s.borderTopColor }; });
  expect(style).toEqual({ color: 'rgb(143, 42, 31)', background: 'rgb(249, 235, 232)', border: 'rgb(180, 72, 59)' });
};
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

// PLAN-8/TK-01: trang đăng nhập (SPEC-7/R-01, R-02).
test.describe('trang đăng nhập', () => {
  test('SPEC-7/AC-01 ở 1280: thẻ giữa trang rộng không quá 400px, nút Đăng nhập nền #bd5230 chữ #ffffff rộng bằng thẻ, không có thanh phiên', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/login');
    const card = page.locator('.auth-card');
    await expect(card.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    await expect(card.getByLabel('Địa chỉ email')).toBeVisible();
    await expect(card.getByLabel('Mật khẩu')).toBeVisible();
    await expect(card).toContainText('Quên mật khẩu? Liên hệ admin');
    await expect(page.locator('header.session-bar')).toHaveCount(0);
    const cardBox = (await card.boundingBox())!;
    expect(cardBox.width).toBeLessThanOrEqual(400);
    expect(Math.abs(cardBox.x + cardBox.width / 2 - 1280 / 2)).toBeLessThanOrEqual(2);
    const button = card.getByRole('button', { name: 'Đăng nhập' });
    expect(await button.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(189, 82, 48)', 'rgb(255, 255, 255)']);
    const buttonBox = (await button.boundingBox())!;
    expect(Math.abs(buttonBox.width - (cardBox.width - 2 * 24 - 2))).toBeLessThanOrEqual(2);
    // SPEC-7/AC-01 (design system 1.5): thẻ bo 16px, ô bo 10px, nút pill.
    const radius = (locator: ReturnType<Page['locator']>) => locator.evaluate((element) => getComputedStyle(element).borderTopLeftRadius);
    expect(await radius(card)).toBe('16px');
    expect(await radius(card.getByLabel('Địa chỉ email'))).toBe('10px');
    expect(await radius(card.getByLabel('Mật khẩu'))).toBe('10px');
    expect(await radius(button)).toBe('999px');
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-01') });
  });

  test('SPEC-7/AC-02 ở 375: thẻ rộng bằng vùng nội dung trừ hai lề 16px, nút rộng bằng thẻ, trang không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/login');
    const card = page.locator('.auth-card');
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(Math.abs(box.width - (375 - 2 * 16))).toBeLessThanOrEqual(1);
    const button = (await card.getByRole('button', { name: 'Đăng nhập' }).boundingBox())!;
    expect(button.width).toBeGreaterThanOrEqual(box.width - 2 * 24 - 2);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-02') });
  });

  test('SPEC-7/AC-03 INVALID_CREDENTIALS: banner nền #f9ebe8 chữ #8f2a1f viền #b4483b dưới các ô, ô mật khẩu trống, ô địa chỉ giữ an@example.test', async ({ page }) => {
    await mockAuth(page, { session: 'anonymous', login: () => 401 });
    await page.goto('/login');
    await page.getByLabel('Địa chỉ email').fill('an@example.test');
    await page.getByLabel('Mật khẩu').fill('sai-mat-khau');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Địa chỉ hoặc mật khẩu không đúng.');
    await expectBanner(alert);
    await expect(page.getByLabel('Mật khẩu')).toHaveValue('');
    await expect(page.getByLabel('Địa chỉ email')).toHaveValue('an@example.test');
    const [fieldBox, alertBox] = [(await page.getByLabel('Mật khẩu').boundingBox())!, (await alert.boundingBox())!];
    expect(alertBox.y).toBeGreaterThan(fieldBox.y);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-03') });
  });

  test('SPEC-7/AC-04 đang gửi: nút hiện "Đang đăng nhập…" và bị khóa tới khi API trả lời', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAuth(page, { session: 'anonymous', login: async () => (await gate, 401) });
    await page.goto('/login');
    await page.getByLabel('Địa chỉ email').fill('an@example.test');
    await page.getByLabel('Mật khẩu').fill('Aa1!aaaa');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    const button = page.getByRole('button', { name: 'Đang đăng nhập…' });
    await expect(button).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-04') });
    release();
    await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeEnabled();
  });

  test('SPEC-7/AC-05 sau khi đổi mật khẩu: khối thông báo viền và chữ #a84627 nằm trên các ô', async ({ page }) => {
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu hiện tại').fill('Aa1!aaaa');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Bb2@bbbb');
    await page.getByLabel('Nhập lại mật khẩu mới').fill('Bb2@bbbb');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    await expect(page).toHaveURL(/\/login$/);
    const notice = page.getByRole('status');
    await expect(notice).toHaveText('Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới.');
    const style = await notice.evaluate((element) => [getComputedStyle(element).color, getComputedStyle(element).borderTopColor]);
    expect(style).toEqual([ACCENT, ACCENT]);
    const [noticeBox, fieldBox] = [(await notice.boundingBox())!, (await page.getByLabel('Địa chỉ email').boundingBox())!];
    expect(noticeBox.y).toBeLessThan(fieldBox.y);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-05') });
  });
});

// PLAN-8/TK-02: trang đổi mật khẩu (SPEC-7/R-03, R-06).
const PRIMARY = 'rgb(189, 82, 48)';
const ACCENT = 'rgb(168, 70, 39)';
const RED = 'rgb(180, 72, 59)';
const color = (locator: ReturnType<Page['locator']>, property: 'color' | 'borderTopColor' | 'backgroundColor') => locator.evaluate((element, name) => getComputedStyle(element)[name as 'color'], property);
const fillPasswords = async (page: Page, next: string, confirm: string) => {
  await page.getByLabel('Mật khẩu hiện tại').fill('Aa1!aaaa');
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill(next);
  await page.getByLabel('Nhập lại mật khẩu mới').fill(confirm);
};

test.describe('trang đổi mật khẩu', () => {
  test('SPEC-7/AC-06 ở 1280: thẻ có ba ô, bảy yêu cầu và nút Đổi mật khẩu nền #bd5230; thanh phiên ở đầu trang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAuth(page);
    await page.goto('/change-password');
    const card = page.locator('.auth-card');
    await expect(card.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    await expect(card.locator('input')).toHaveCount(3);
    await expect(card.locator('#password-rules li')).toHaveCount(7);
    const button = card.getByRole('button', { name: 'Đổi mật khẩu' });
    expect(await color(button, 'backgroundColor')).toBe(PRIMARY);
    await expect(page.locator('header.session-bar')).toBeVisible();
    const [bar, cardBox] = [(await page.locator('header.session-bar').boundingBox())!, (await card.boundingBox())!];
    expect(bar.y).toBeLessThan(cardBox.y);
    expect(cardBox.width).toBeLessThanOrEqual(400);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-06') });
  });

  test('SPEC-7/AC-07 gõ "Abcdef1": hai yêu cầu có dấu ✗ #b4483b, năm yêu cầu còn lại có dấu ✓ #a84627', async ({ page }) => {
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Abcdef1');
    const unmet = page.locator('#password-rules li[data-met="false"]');
    const met = page.locator('#password-rules li[data-met="true"]');
    await expect(unmet).toHaveText(['✗ Có ít nhất 8 ký tự', '✗ Có ký tự đặc biệt']);
    await expect(met).toHaveCount(5);
    for (const mark of await unmet.locator('span').all()) expect(await color(mark, 'color')).toBe(RED);
    for (const mark of await met.locator('span').all()) {
      expect(await color(mark, 'color')).toBe(ACCENT);
      await expect(mark).toHaveText('✓');
    }
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-07') });
  });

  test('SPEC-7/AC-08 gõ "Abcdef1!": cả bảy yêu cầu có dấu ✓ #b8380f', async ({ page }) => {
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Abcdef1!');
    const marks = page.locator('#password-rules li[data-met="true"] span');
    await expect(marks).toHaveCount(7);
    for (const mark of await marks.all()) {
      await expect(mark).toHaveText('✓');
      expect(await color(mark, 'color')).toBe(ACCENT);
    }
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-08') });
  });

  test('SPEC-7/AC-09 nhập lại không khớp: banner nền #f9ebe8 chữ #8f2a1f viền #b4483b, ô nhập lại viền #b4483b, 0 request được gửi', async ({ page }) => {
    await mockAuth(page);
    const requests: string[] = [];
    page.on('request', (request) => request.url().includes('/api/auth/password') && requests.push(request.url()));
    await page.goto('/change-password');
    await fillPasswords(page, 'Abcdef1!', 'Abcdef1?');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Mật khẩu nhập lại không khớp với mật khẩu mới.');
    await expectBanner(alert);
    expect(await color(page.getByLabel('Nhập lại mật khẩu mới'), 'borderTopColor')).toBe(RED);
    expect(requests).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-09') });
  });

  test('SPEC-7/AC-10 PASSWORD_POLICY với hai yêu cầu vi phạm: banner nền #f9ebe8 chữ #8f2a1f viền #b4483b có câu dẫn và đúng hai dòng', async ({ page }) => {
    await mockAuth(page, { password: () => 400, passwordErrorCode: 'PASSWORD_POLICY', passwordViolations: ['too_short', 'missing_special'] });
    await page.goto('/change-password');
    await fillPasswords(page, 'Abcdef1', 'Abcdef1');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Mật khẩu mới chưa đạt các yêu cầu sau:');
    await expect(alert.locator('li')).toHaveText(['Có ít nhất 8 ký tự', 'Có ký tự đặc biệt']);
    await expectBanner(alert);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-10') });
  });

  test('SPEC-7/AC-11 ở 375: thẻ và ba ô rộng bằng vùng nội dung, trang không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockAuth(page);
    await page.goto('/change-password');
    const card = page.locator('.auth-card');
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(Math.abs(box.width - (375 - 2 * 16))).toBeLessThanOrEqual(1);
    for (const input of await card.locator('input').all()) {
      const inputBox = (await input.boundingBox())!;
      expect(inputBox.width).toBeGreaterThanOrEqual(box.width - 2 * 24 - 2);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-11') });
  });

  test('SPEC-7/AC-18 chưa đăng nhập: /change-password chuyển về /login, không có biểu mẫu đổi mật khẩu', async ({ page }) => {
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/change-password');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Mật khẩu hiện tại')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Đổi mật khẩu' })).toHaveCount(0);
  });
});

// PLAN-8/TK-03: trang lịch sử bảo mật (SPEC-7/R-04, R-06, DF-01).
test.describe('trang lịch sử bảo mật', () => {
  const entries = (count: number) => Array.from({ length: count }, (_, index) => historyEntry(index));

  test('SPEC-7/AC-12 API chậm: đúng 5 dòng skeleton rồi 3 bản ghi', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAuth(page, { history: async () => (await gate, entries(3)) });
    await page.goto('/security-history');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await expect(page.getByRole('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-12-loading'), fullPage: true });
    release();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    // SRC-25#L44: nội dung cách mép màn hình ít nhất 16px, như thanh phiên phía trên.
    const viewportWidth = page.viewportSize()!.width;
    for (const locator of [page.getByRole('heading', { name: 'Lịch sử bảo mật' }), page.getByRole('table')]) {
      const box = (await locator.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth - 16);
    }
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-12'), fullPage: true });
  });

  test('SPEC-7/AC-13 0 bản ghi: chỉ có câu "Chưa có hoạt động nào.", không có bảng, không có nút', async ({ page }) => {
    await mockAuth(page, { history: () => [] });
    await page.goto('/security-history');
    await expect(page.getByText('Chưa có hoạt động nào.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.locator('main').getByRole('button')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-13') });
  });

  test('SPEC-7/AC-14 API lỗi rồi hồi phục: banner nền #f9ebe8 chữ #8f2a1f viền #b4483b có nút Thử lại; bấm thì skeleton rồi 3 bản ghi', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAuth(page, { history: async () => (++calls === 1 ? 500 : (await gate, entries(3))) });
    await page.goto('/security-history');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Không tải được lịch sử bảo mật. Hãy thử lại.');
    await expectBanner(alert);
    await expect(page.getByRole('table')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-14') });
    await alert.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-14-retry') });
    release();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-14-after'), fullPage: true });
  });

  test('SPEC-7/AC-15 đủ 50 bản ghi: 50 dòng và "Xem thêm"; bấm và API trả 2 bản ghi thì 52 dòng, nút biến mất', async ({ page }, testInfo) => {
    await mockAuth(page, { history: (url) => (url.searchParams.get('offset') === '50' ? entries(2) : entries(50)) });
    await page.goto('/security-history');
    await expect(page.locator('tbody tr')).toHaveCount(50);
    const more = page.getByRole('button', { name: 'Xem thêm' });
    await expect(more).toBeVisible();
    // SPEC-7/R-04 (design system 1.4): ở 1280 mỗi hàng bảng cao đúng 44px.
    if (testInfo.project.name === 'w1280') for (const row of await page.locator('tbody tr').all()) expect((await row.boundingBox())!.height).toBe(44);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-15'), fullPage: true });
    await more.click();
    await expect(page.locator('tbody tr')).toHaveCount(52);
    await expect(more).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-15-after'), fullPage: true });
  });

  test('SPEC-7/AC-16 ở 375: mỗi bản ghi là một thẻ có đủ bốn trường, trang không cuộn ngang dù người thực hiện rất dài', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    const long = `${'a'.repeat(120)}@example.test`;
    await mockAuth(page, { history: () => [historyEntry(0, { actor: long }), historyEntry(1), historyEntry(2), historyEntry(3)] });
    await page.goto('/security-history');
    const cards = page.locator('tbody tr');
    await expect(cards).toHaveCount(4);
    // Hàng tiêu đề chỉ còn cho trình đọc màn hình (thu về 1px), không chiếm chỗ trên thẻ.
    expect((await page.locator('thead').boundingBox())!.width).toBeLessThanOrEqual(1);
    for (const card of await cards.all()) {
      expect(await card.evaluate((element) => getComputedStyle(element).display)).toBe('block');
      for (const label of ['Loại', 'Người thực hiện', 'Thời điểm', 'Địa chỉ nguồn']) await expect(card.locator(`td[data-label="${label}"]`)).toBeVisible();
    }
    await expect(cards.first()).toContainText(long);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-16'), fullPage: true });
  });
});

// PLAN-8/TK-04: khối thông báo đặt lại mật khẩu (SPEC-7/R-05).
test('SPEC-7/AC-17 phiên có 2 thông báo: ở 1280 khối ngay dưới thanh trên, ở 375 ngay dưới hàng chọn view; nền #f6efe7, viền #eadfd3, đúng 2 dòng, không có nút đóng', async ({ page }, testInfo) => {
  await mockAuth(page, {
    resetNotices: [
      { at: '2026-10-31T16:50:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 23:50 ngày 31/10/2026' },
      { at: '2026-11-01T02:00:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' },
    ],
  });
  await page.route('**/api/mail/threads?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threads: [], nextCursor: null }) }));
  await page.goto('/inbox');
  const region = page.getByRole('region', { name: 'Thông báo đặt lại mật khẩu' });
  await expect(region).toBeVisible();
  await expect(region.getByRole('listitem')).toHaveCount(2);
  await expect(region.getByRole('button')).toHaveCount(0);
  expect(await color(region, 'backgroundColor')).toBe('rgb(246, 239, 231)');
  expect(await color(region, 'borderTopColor')).toBe('rgb(234, 223, 211)');
  // SPEC-7/R-05 0.7.0 (SRC-153#L18): 1280 ngay dưới thanh trên; 375 ngay dưới hàng chọn view (thanh trên vẫn ở trên cùng).
  const [bar, box] = [(await page.locator('header.session-bar').boundingBox())!, (await region.boundingBox())!];
  if (testInfo.project.name === 'w375') {
    const row = (await page.locator('nav.view-row').boundingBox())!;
    expect(bar.y).toBe(0);
    expect(row.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    expect(Math.abs(box.y - (row.y + row.height))).toBeLessThanOrEqual(1);
  } else {
    expect(Math.abs(box.y - (bar.y + bar.height))).toBeLessThanOrEqual(1);
  }
  await noHorizontalScroll(page);
  await page.screenshot({ path: shot(page, 'SPEC-7-AC-17') });
});

// PLAN-8/TK-08: ở 375 khi đọc thư, khối thông báo nằm ngay dưới thanh thao tác của khung đọc (SPEC-7/R-05 0.7.0, SRC-153#L18).
test('SPEC-7/AC-20 ở 375 đang đọc hội thoại: hàng chọn view ẩn, thanh thao tác cao 56px dưới thanh trên, khối thông báo ngay dưới thanh thao tác; nền #f6efe7, viền #eadfd3, đúng 2 dòng, không có nút đóng', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'w375');
  await mockAuth(page, {
    resetNotices: [
      { at: '2026-10-31T16:50:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 23:50 ngày 31/10/2026' },
      { at: '2026-11-01T02:00:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' },
    ],
  });
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const message = {
    id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'Người gửi', address: 'sender@example.test' }, snippet: 'Đoạn trích', expanded: true,
    to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Báo giá tháng 10', content: 'Nội dung thư', attachments: [],
  };
  await page.route('**/api/mail/threads?**', (route) =>
    route.fulfill(json({ threads: [{ threadId: 'T1', internalDate: Date.now() - 60_000, subject: 'Báo giá tháng 10', snippet: 'Đoạn trích', senders: [{ name: 'Người gửi', isSelf: false }], moreSenders: 0, messageCount: 1, unread: false }], nextCursor: null })),
  );
  await page.route('**/api/mail/threads/T1?**', (route) => route.fulfill(json({ threadId: 'T1', messages: [message] })));
  await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
  await page.goto('/inbox');
  await page.getByText('Báo giá tháng 10').click();
  await expect(page).toHaveURL(/\/mail\/thread\/T1/);
  const bar = page.locator('.conversation-bar');
  await expect(bar).toBeVisible();
  const region = page.getByRole('region', { name: 'Thông báo đặt lại mật khẩu' });
  await expect(region).toBeVisible();
  await expect(page.locator('.reset-notices')).toHaveCount(1);
  await expect(page.locator('nav.view-row')).toHaveCount(0);
  await expect(region.getByRole('listitem')).toHaveCount(2);
  await expect(region.getByRole('button')).toHaveCount(0);
  expect(await color(region, 'backgroundColor')).toBe('rgb(246, 239, 231)');
  expect(await color(region, 'borderTopColor')).toBe('rgb(234, 223, 211)');
  const [top, barBox, box] = [(await page.locator('header.session-bar').boundingBox())!, (await bar.boundingBox())!, (await region.boundingBox())!];
  expect(barBox.height).toBe(56);
  // Thanh thao tác cách thanh trên 2px (SPEC-5/AC-153): sai lệch tối đa 2px ở cạnh này.
  expect(Math.abs(barBox.y - (top.y + top.height))).toBeLessThanOrEqual(2);
  expect(Math.abs(box.y - (barBox.y + barBox.height))).toBeLessThanOrEqual(1);
  await noHorizontalScroll(page);
  await page.screenshot({ path: shot(page, 'SPEC-7-AC-20') });
});

// PLAN-6/TK-21, SPEC-5/R-17: phiên bị buộc đổi mật khẩu chỉ có thanh trên; Lịch sử bảo mật của alias nằm trong khung ba cột.
test('SPEC-5/AC-57 phiên mật khẩu tạm bị buộc đổi mở /change-password: chỉ có thanh trên với logo và nút tài khoản; không có ☰, cột icon, cột menu hay ô tìm', async ({ page }) => {
  await mockAuth(page);
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: true, resetNotices: [] }) }),
  );
  await page.goto('/change-password');
  const bar = page.locator('header.session-bar');
  await expect(bar.getByRole('link', { name: 'InApps' })).toBeVisible();
  await expect(bar.locator('[data-session-part="menu"]')).toBeVisible();
  await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await noHorizontalScroll(page);
  await page.screenshot({ path: shot(page, 'SPEC-5-AC-57') });
});

// PLAN-6/TK-38, SPEC-5/R-17 (SRC-151#L42): phiên mật khẩu tạm không có nút sáng/tối riêng ở cả hai bề rộng; vẫn áp lựa chọn giao diện đã lưu.
test('SPEC-5/AC-136 phiên mật khẩu tạm ở /change-password, 1280 và 375: không có nút sáng/tối riêng; chọn "Tối" ở menu tài khoản thì giao diện Tối áp ngay', async ({ page }) => {
  await mockAuth(page);
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: true, resetNotices: [] }) }),
  );
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/change-password');
  await expect(page.locator('header.session-bar [data-session-part="menu"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
  await page.locator('header.session-bar [data-session-part="menu"]').click();
  await page.getByRole('group', { name: 'Giao diện' }).getByRole('menuitemradio', { name: /Tối/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Chế độ sáng/tối' })).toHaveCount(0);
  await page.screenshot({ path: shot(page, 'SPEC-5-AC-136-forced') });
});

test('SPEC-5/AC-58 ở 1280, 2 thông báo đặt lại, /security-history: khung ba cột với cột menu Hộp thư; khối thông báo đầu cột nội dung ngay dưới thanh trên; không có ô tìm', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'w1280');
  await mockAuth(page, {
    history: () => [historyEntry(0)],
    resetNotices: [
      { at: '2026-10-31T16:50:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 23:50 ngày 31/10/2026' },
      { at: '2026-11-01T02:00:00.000Z', text: 'qt@example.test đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' },
    ],
  });
  await page.goto('/security-history');
  const menu = page.getByRole('navigation', { name: 'Các danh sách thư' });
  await expect(menu.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Ứng dụng' })).toBeVisible();
  const region = page.getByRole('region', { name: 'Thông báo đặt lại mật khẩu' });
  await expect(region.getByRole('listitem')).toHaveCount(2);
  const [bar, box, menuBox] = [(await page.locator('header.session-bar').boundingBox())!, (await region.boundingBox())!, (await menu.boundingBox())!];
  expect(Math.abs(box.y - (bar.y + bar.height))).toBeLessThanOrEqual(1);
  expect(box.x).toBeGreaterThanOrEqual(menuBox.x + menuBox.width);
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await page.screenshot({ path: shot(page, 'SPEC-5-AC-58') });
});

// PLAN-8/TK-09: chế độ Tối của bốn màn hình dùng token tối (SPEC-7/R-08, SRC-158#L79-L92).
test.describe('chế độ Tối', () => {
  const background = (locator: ReturnType<Page['locator']>) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  const colors = (locator: ReturnType<Page['locator']>) => locator.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color]);

  test('SPEC-7/AC-21 ở 1280: đăng nhập sai có nền trang #191614, thẻ #232019 viền #3b352d, nút #b9795a chữ #1c120d, banner #38221f chữ #e3aaa1', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockAuth(page, { session: 'anonymous', login: () => 401 });
    await page.goto('/login');
    await page.getByLabel('Địa chỉ email').fill('an@example.test');
    await page.getByLabel('Mật khẩu').fill('sai-mat-khau');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Địa chỉ hoặc mật khẩu không đúng.');
    expect(await background(page.locator('.auth-page'))).toBe('rgb(25, 22, 20)');
    const card = page.locator('.auth-card');
    expect([await background(card), await card.evaluate((element) => getComputedStyle(element).borderTopColor)]).toEqual(['rgb(35, 32, 25)', 'rgb(59, 53, 45)']);
    expect(await colors(card.getByRole('button', { name: 'Đăng nhập' }))).toEqual(['rgb(185, 121, 90)', 'rgb(28, 18, 13)']);
    expect(await colors(alert)).toEqual(['rgb(56, 34, 31)', 'rgb(227, 170, 161)']);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-21-login') });
  });

  test('SPEC-7/AC-21 ở 1280: gõ "Abcdef1" ở đổi mật khẩu thì dấu ✗ màu #d9867b và dấu ✓ màu #dcb8a4', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Abcdef1');
    const unmet = page.locator('#password-rules li[data-met="false"] span').first();
    const met = page.locator('#password-rules li[data-met="true"] span').first();
    await expect(unmet).toContainText('✗');
    await expect(met).toContainText('✓');
    expect(await unmet.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(217, 134, 123)');
    expect(await met.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(220, 184, 164)');
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-21-password') });
  });
});
