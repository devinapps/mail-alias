import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './support/mock-api';

// PLAN-4/TK-73: chữ ký theo alias (SPEC-3/R-33..R-36, SRC-139). API giả như các e2e mail khác; ảnh chụp đặt tên theo AC, kèm bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;

interface MockSignature {
  html: string;
  autoInsert: boolean;
}

async function mockSignature(page: Page, state: MockSignature) {
  const sends: Array<Record<string, unknown>> = [];
  await mockApi(page);
  await page.route('**/api/mail/signature', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as MockSignature;
      state.html = body.html;
      state.autoInsert = body.autoInsert;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...body, stripped: false }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...state, logo: null }) });
  });
  await page.route('**/api/mail/send', (route) => {
    sends.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messageId: 'g1' }) });
  });
  return sends;
}

test.describe('chữ ký', () => {
  test('SPEC-3/AC-164 menu tài khoản có mục "Chữ ký" mở trang Cài đặt chữ ký; lưu lỗi hiện banner và giữ nội dung', async ({ page }) => {
    await mockSignature(page, { html: '<p>Lan</p>', autoInsert: true });
    await page.goto('/inbox');
    await page.getByRole('button', { name: 'Tài khoản' }).click();
    await page.getByRole('menuitem', { name: 'Chữ ký' }).click();
    await expect(page.getByRole('heading', { name: 'Chữ ký' })).toBeVisible();
    const toolbar = page.getByRole('toolbar');
    await expect(toolbar.getByRole('button')).toHaveText(['Đậm', 'Nghiêng', 'Màu chữ', 'Link', 'Chèn logo']);
    await expect(page.getByRole('checkbox', { name: 'Tự chèn chữ ký' })).toBeChecked();
    await page.screenshot({ path: shot(page, 'SPEC-3-AC-164') });
    await page.route('**/api/mail/signature', (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, body: '{}' }) : route.fallback()));
    const editor = page.getByRole('textbox', { name: 'Ô soạn chữ ký' });
    await editor.click();
    await page.keyboard.type(' đang gõ');
    await page.getByRole('button', { name: 'Lưu' }).click();
    await expect(page.getByRole('alert')).toContainText('Chưa lưu được chữ ký');
    await expect(editor).toContainText('đang gõ');
    await page.screenshot({ path: shot(page, 'SPEC-3-AC-164-error') });
  });

  test('SPEC-3/AC-159 soạn thư có khối chữ ký: Gỡ rồi Chèn lại, Sửa giữ bản soạn, gửi signature true', async ({ page }) => {
    const state = { html: '<p>Lan</p>', autoInsert: true };
    const sends = await mockSignature(page, state);
    await page.goto('/mail/compose');
    const block = page.getByTestId('signature-preview');
    await expect(block).toContainText('Lan');
    await page.screenshot({ path: shot(page, 'SPEC-3-AC-159') });
    await page.getByRole('button', { name: 'Gỡ khỏi thư này' }).click();
    await expect(block).toHaveCount(0);
    await page.getByRole('button', { name: 'Chèn chữ ký' }).click();
    await expect(block).toBeVisible();

    await page.getByLabel('To').fill('k@example.test');
    await page.getByLabel('Nội dung').fill('Chào anh');
    await block.click();
    await expect(page.getByRole('textbox', { name: 'Ô soạn chữ ký' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sửa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chữ ký' });
    const editor = dialog.getByRole('textbox', { name: 'Ô soạn chữ ký' });
    await expect(editor).toContainText('Lan');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Nguyễn');
    await dialog.getByRole('button', { name: 'Lưu' }).click();
    await expect(dialog.getByText('Đã lưu chữ ký.')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-3-AC-159-settings') });
    await dialog.getByRole('button', { name: 'Quay lại bản soạn' }).click();
    await expect(page.getByLabel('To')).toHaveValue('k@example.test');
    await expect(page.getByLabel('Nội dung')).toHaveValue('Chào anh');
    await expect(block).toContainText('Lan Nguyễn');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Message sent')).toBeVisible();
    expect(sends[0]).toMatchObject({ to: ['k@example.test'], bodyText: 'Chào anh', signature: true });
  });

  test('SPEC-3/AC-158 cờ tự chèn tắt: bản soạn không có khối chữ ký và gửi không có signature', async ({ page }) => {
    const sends = await mockSignature(page, { html: '<p>Lan</p>', autoInsert: false });
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Nội dung')).toBeVisible();
    await expect(page.getByTestId('signature-preview')).toHaveCount(0);
    await page.getByLabel('To').fill('k@example.test');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Message sent')).toBeVisible();
    expect(sends[0]).not.toHaveProperty('signature');
  });
});
