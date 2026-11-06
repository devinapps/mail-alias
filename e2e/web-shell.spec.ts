import { expect, test } from '@playwright/test';

test('mở trang gốc của web và thấy khung ứng dụng', async ({ page }) => {
  await page.goto('/');
  // Khung ứng dụng (React) đã dựng vào #root; không có API giả nên không kiểm màn hình cụ thể.
  await expect(page.locator('#root')).not.toBeEmpty();
});
