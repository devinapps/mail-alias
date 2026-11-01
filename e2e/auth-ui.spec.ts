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
