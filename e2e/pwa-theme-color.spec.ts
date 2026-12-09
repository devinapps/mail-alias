import { expect, test, type Page } from '@playwright/test';
import { mockAuth } from './support/auth-mock';
import { mockApi, thread } from './support/mock-api';

// PLAN-11/TK-03, SPEC-12/R-04: thẻ meta theme-color theo giao diện đang áp dụng và route.
const themeColor = (page: Page) => page.locator('head meta[name="theme-color"]');
const expectColor = async (page: Page, color: string) => {
  await expect(themeColor(page)).toHaveCount(1);
  await expect(themeColor(page)).toHaveAttribute('content', color);
};
const openInbox = async (page: Page) => {
  await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
  await page.goto('/inbox');
  await expect(page.locator('.thread-list-rows')).toBeVisible();
};
const choose = async (page: Page, group: string, item: RegExp) => {
  await page.locator('header.session-bar [data-session-part="menu"]').click();
  await page.getByRole('group', { name: group }).getByRole('menuitemradio', { name: item }).click();
};

test('SPEC-12/AC-05 máy Sáng, Theo hệ thống, /inbox: theme-color #ffffff', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openInbox(page);
  await expectColor(page, '#ffffff');
});

test('SPEC-12/AC-06 máy Sáng: chọn Tối rồi Sáng trong app, theme-color #232019 rồi #ffffff, không tải lại trang', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes('w375'), 'menu tài khoản kiểm ở bề rộng 1280');
  await page.emulateMedia({ colorScheme: 'light' });
  await openInbox(page);
  await page.evaluate(() => ((window as unknown as { __marker: string }).__marker = 'giu-nguyen-trang'));
  await choose(page, 'Giao diện', /Tối/);
  await expectColor(page, '#232019');
  await choose(page, 'Giao diện', /Sáng/);
  await expectColor(page, '#ffffff');
  expect(await page.evaluate(() => (window as unknown as { __marker?: string }).__marker)).toBe('giu-nguyen-trang');
});

test('SPEC-12/AC-07 máy Tối, giao diện đã lưu là Sáng: #ffffff', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'vi', theme: 'light' })));
  await openInbox(page);
  await expectColor(page, '#ffffff');
});

test('SPEC-12/AC-08 máy Tối, Theo hệ thống: #232019', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openInbox(page);
  await expectColor(page, '#232019');
});

test('SPEC-12/AC-09 Theo hệ thống, máy đổi Tối rồi Sáng khi đang mở /inbox: #232019 rồi #ffffff, không tải lại trang', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openInbox(page);
  await expectColor(page, '#ffffff');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectColor(page, '#232019');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectColor(page, '#ffffff');
});

test.describe('SPEC-12/AC-11, AC-12 /login lấy màu page, màn có thanh trên lấy màu surface', () => {
  test('SPEC-12/AC-11 máy Sáng: /login #fbf7f2; đăng nhập trên cùng trang rồi /inbox và /change-password #ffffff, không tải lại trang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes('w375'), 'menu tài khoản kiểm ở bề rộng 1280');
    await page.emulateMedia({ colorScheme: 'light' });
    await mockAuth(page, {
      session: 'anonymous',
      login: () => ({ role: 'alias', displayName: 'Nguyen An', mustChangePassword: false, resetNotices: [] }),
    });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    await expectColor(page, '#fbf7f2');
    await page.evaluate(() => ((window as unknown as { __marker: string }).__marker = 'giu-nguyen-trang'));

    // Từ đây phiên là alias (route đăng ký sau thắng route trước); đăng nhập bằng form, router chuyển trang trong app.
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.getByLabel('Địa chỉ email').fill('an@example.test');
    await page.getByLabel('Mật khẩu').fill('Mat-khau-1');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/inbox/);
    await expect(page.locator('.thread-list-rows')).toBeVisible();
    await expectColor(page, '#ffffff');

    await page.locator('header.session-bar [data-session-part="menu"]').click();
    await page.getByRole('menuitem', { name: 'Đổi mật khẩu' }).click();
    await expect(page).toHaveURL(/\/change-password/);
    await expectColor(page, '#ffffff');
    expect(await page.evaluate(() => (window as unknown as { __marker?: string }).__marker)).toBe('giu-nguyen-trang');
  });

  test('SPEC-12/AC-12 máy Tối, Theo hệ thống: /login #191614', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockAuth(page, { session: 'anonymous' });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    await expectColor(page, '#191614');
  });
});
