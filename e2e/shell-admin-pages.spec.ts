import { expect, test } from '@playwright/test';
import { mockAdmin } from './support/admin-mock';
import { mockAuth } from './support/auth-mock';

// PLAN-6/TK-40: Đổi mật khẩu và Lịch sử bảo mật của admin không bị buộc đổi mật khẩu nằm trong khung Quản trị, không có sidebar Hộp thư (SPEC-5/R-17, ASM-06).
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];

test.describe('trang tài khoản của admin không có sidebar Hộp thư', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page, { session: 'admin' });
    await mockAdmin(page);
    await page.route('**/api/me/security-history?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  });

  test('SPEC-5/AC-149 admin không bị buộc đổi mật khẩu, 1280: /change-password rồi /security-history đều có thanh trên và sidebar Quản trị, không có sidebar Hộp thư', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    for (const [path, heading] of [['/change-password', 'Đổi mật khẩu'], ['/security-history', 'Lịch sử bảo mật']] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await expect(page.locator('header.session-bar')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Quản trị' }).getByRole('link')).toHaveText(MENU);
      await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
      await page.screenshot({ path: `test-results/ui/SPEC-5-AC-149-${path.slice(1)}-w1280.png` });
    }
  });
});
