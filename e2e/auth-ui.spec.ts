import { expect, test, type Page } from '@playwright/test';
import { mockAuth } from './support/auth-mock';

// PLAN-8: giao diện đăng nhập và tài khoản cá nhân theo hai bề rộng (SPEC-7). Ảnh chụp đặt tên theo AC và bề rộng cho ui-review.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

// PLAN-8/TK-01: trang đăng nhập (SPEC-7/R-01, R-02).
test.describe('trang đăng nhập', () => {
  test('SPEC-7/AC-01 ở 1280: thẻ giữa trang rộng không quá 400px, nút Đăng nhập nền #2563eb chữ #ffffff rộng bằng thẻ, không có thanh phiên', async ({ page }, testInfo) => {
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
    expect(await button.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color])).toEqual(['rgb(37, 99, 235)', 'rgb(255, 255, 255)']);
    const buttonBox = (await button.boundingBox())!;
    expect(Math.abs(buttonBox.width - (cardBox.width - 2 * 24 - 2))).toBeLessThanOrEqual(2);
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

  test('SPEC-7/AC-03 INVALID_CREDENTIALS: banner #dc2626 dưới các ô, ô mật khẩu trống, ô địa chỉ giữ an@example.test', async ({ page }) => {
    await mockAuth(page, { session: 'anonymous', login: () => 401 });
    await page.goto('/login');
    await page.getByLabel('Địa chỉ email').fill('an@example.test');
    await page.getByLabel('Mật khẩu').fill('sai-mat-khau');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Địa chỉ hoặc mật khẩu không đúng.');
    expect(await alert.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(220, 38, 38)');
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

  test('SPEC-7/AC-05 sau khi đổi mật khẩu: khối thông báo viền và chữ #2563eb nằm trên các ô', async ({ page }) => {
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
    expect(style).toEqual(['rgb(37, 99, 235)', 'rgb(37, 99, 235)']);
    const [noticeBox, fieldBox] = [(await notice.boundingBox())!, (await page.getByLabel('Địa chỉ email').boundingBox())!];
    expect(noticeBox.y).toBeLessThan(fieldBox.y);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-05') });
  });
});

// PLAN-8/TK-02: trang đổi mật khẩu (SPEC-7/R-03, R-06).
const BLUE = 'rgb(37, 99, 235)';
const RED = 'rgb(220, 38, 38)';
const color = (locator: ReturnType<Page['locator']>, property: 'color' | 'borderTopColor' | 'backgroundColor') => locator.evaluate((element, name) => getComputedStyle(element)[name as 'color'], property);
const fillPasswords = async (page: Page, next: string, confirm: string) => {
  await page.getByLabel('Mật khẩu hiện tại').fill('Aa1!aaaa');
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill(next);
  await page.getByLabel('Nhập lại mật khẩu mới').fill(confirm);
};

test.describe('trang đổi mật khẩu', () => {
  test('SPEC-7/AC-06 ở 1280: thẻ có ba ô, bảy yêu cầu và nút Đổi mật khẩu nền #2563eb; thanh phiên ở đầu trang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockAuth(page);
    await page.goto('/change-password');
    const card = page.locator('.auth-card');
    await expect(card.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    await expect(card.locator('input')).toHaveCount(3);
    await expect(card.locator('#password-rules li')).toHaveCount(7);
    const button = card.getByRole('button', { name: 'Đổi mật khẩu' });
    expect(await color(button, 'backgroundColor')).toBe(BLUE);
    await expect(page.locator('header.session-bar')).toBeVisible();
    const [bar, cardBox] = [(await page.locator('header.session-bar').boundingBox())!, (await card.boundingBox())!];
    expect(bar.y).toBeLessThan(cardBox.y);
    expect(cardBox.width).toBeLessThanOrEqual(400);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-06') });
  });

  test('SPEC-7/AC-07 gõ "Abcdef1": hai yêu cầu có dấu ✗ #dc2626, năm yêu cầu còn lại có dấu ✓ #2563eb', async ({ page }) => {
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Abcdef1');
    const unmet = page.locator('#password-rules li[data-met="false"]');
    const met = page.locator('#password-rules li[data-met="true"]');
    await expect(unmet).toHaveText(['✗ Có ít nhất 8 ký tự', '✗ Có ký tự đặc biệt']);
    await expect(met).toHaveCount(5);
    for (const mark of await unmet.locator('span').all()) expect(await color(mark, 'color')).toBe(RED);
    for (const mark of await met.locator('span').all()) {
      expect(await color(mark, 'color')).toBe(BLUE);
      await expect(mark).toHaveText('✓');
    }
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-07') });
  });

  test('SPEC-7/AC-08 gõ "Abcdef1!": cả bảy yêu cầu có dấu ✓ #2563eb', async ({ page }) => {
    await mockAuth(page);
    await page.goto('/change-password');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Abcdef1!');
    const marks = page.locator('#password-rules li[data-met="true"] span');
    await expect(marks).toHaveCount(7);
    for (const mark of await marks.all()) {
      await expect(mark).toHaveText('✓');
      expect(await color(mark, 'color')).toBe(BLUE);
    }
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-08') });
  });

  test('SPEC-7/AC-09 nhập lại không khớp: banner #dc2626, ô nhập lại viền #dc2626, 0 request được gửi', async ({ page }) => {
    await mockAuth(page);
    const requests: string[] = [];
    page.on('request', (request) => request.url().includes('/api/auth/password') && requests.push(request.url()));
    await page.goto('/change-password');
    await fillPasswords(page, 'Abcdef1!', 'Abcdef1?');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Mật khẩu nhập lại không khớp với mật khẩu mới.');
    expect(await color(alert, 'color')).toBe(RED);
    expect(await color(page.getByLabel('Nhập lại mật khẩu mới'), 'borderTopColor')).toBe(RED);
    expect(requests).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-7-AC-09') });
  });

  test('SPEC-7/AC-10 PASSWORD_POLICY với hai yêu cầu vi phạm: banner có câu dẫn và đúng hai dòng', async ({ page }) => {
    await mockAuth(page, { password: () => 400, passwordErrorCode: 'PASSWORD_POLICY', passwordViolations: ['too_short', 'missing_special'] });
    await page.goto('/change-password');
    await fillPasswords(page, 'Abcdef1', 'Abcdef1');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Mật khẩu mới chưa đạt các yêu cầu sau:');
    await expect(alert.locator('li')).toHaveText(['Có ít nhất 8 ký tự', 'Có ký tự đặc biệt']);
    expect(await color(alert, 'color')).toBe(RED);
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
