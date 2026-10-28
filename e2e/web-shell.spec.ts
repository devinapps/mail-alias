import { expect, test } from '@playwright/test';

test('mở trang gốc của web và thấy khung ứng dụng', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main')).toHaveText('Mail Alias');
});
