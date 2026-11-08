import { expect, test, type Page } from '@playwright/test';
import { type MockAccount, account, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-17: popup "Tạo admin" (SPEC-6/R-13). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const CUONG: MockAccount = { ...account(9), id: 'a-new', address: 'cuong.admin@example.test', display_name: 'Cường', hub: null, role: 'admin', state: 'enabled' };
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Tạo admin' });
const open = async (page: Page) => {
  await page.getByRole('button', { name: 'Tạo admin', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
};
const fill = async (page: Page, address: string, name: string, password: string) => {
  await dialog(page).getByLabel('Địa chỉ admin').fill(address);
  await dialog(page).getByLabel('Tên hiển thị').fill(name);
  await dialog(page).getByLabel('Mật khẩu').fill(password);
};

test.describe('Tạo admin', () => {
  test('SPEC-6/AC-60 bấm "Tạo admin": popup giữa màn hình trên lớp phủ, ba ô trống, mật khẩu che, không ô Hub, nút chính #3f4040 chữ #ffffff và "Hủy"', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [account(0)], total: 1 }) });
    await page.goto('/admin/accounts');
    await open(page);
    const box = dialog(page);
    await expect(page.locator('.dialog-overlay')).toBeVisible();
    for (const label of ['Địa chỉ admin', 'Tên hiển thị', 'Mật khẩu']) await expect(box.getByLabel(label)).toHaveValue('');
    await expect(box.getByLabel('Mật khẩu')).toHaveAttribute('type', 'password');
    await expect(box.locator('input, select')).toHaveCount(3);
    await expect(box.getByText('Hub', { exact: true })).toHaveCount(0);
    const submit = box.getByRole('button', { name: 'Tạo admin' });
    await expect(submit).toHaveCSS('background-color', 'rgb(63, 64, 64)');
    await expect(submit).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(box.getByRole('button', { name: 'Hủy' })).toBeVisible();
    const rect = (await box.boundingBox())!;
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-60') });
  });

  test('SPEC-6/AC-61 trang 1 bộ lọc "admin", API 201: 1 lời gọi, popup đóng, danh sách trang 1 bộ lọc "admin" có "cuong.admin@example.test" vai trò Admin, hub trống', async ({ page }) => {
    let created = 0;
    const listed: URL[] = [];
    await mockAdmin(page, {
      accounts: (url) => {
        listed.push(url);
        return { items: created > 0 ? [account(0, { role: 'admin', hub: null }), CUONG] : [account(0, { role: 'admin', hub: null })], total: created > 0 ? 2 : 1 };
      },
      v3: {
        createAdmin: () => {
          created += 1;
          return { status: 201, body: { account_id: 'a-new', state: 'enabled', hub: null } };
        },
      },
    });
    await page.goto('/admin/accounts');
    await page.getByLabel('Lọc theo địa chỉ hoặc tên hiển thị').fill('admin');
    await page.getByRole('button', { name: 'Lọc', exact: true }).click();
    await expect.poll(() => listed.at(-1)?.searchParams.get('filter')).toBe('admin');
    await open(page);
    await fill(page, 'cuong.admin@example.test', 'Cường', 'Cuong@12345');
    await dialog(page).getByRole('button', { name: 'Tạo admin' }).click();
    await expect(dialog(page)).toHaveCount(0);
    const row = page.locator('tr, .account-card').filter({ hasText: 'cuong.admin@example.test' });
    await expect(row).toBeVisible();
    await expect(row.locator('[data-label="Vai trò"]')).toHaveText('Admin');
    await expect(row.locator('[data-label="Hub"]')).toHaveText('—');
    expect(created).toBe(1);
    expect(listed.at(-1)!.searchParams.get('page')).toBe('1');
    expect(listed.at(-1)!.searchParams.get('filter')).toBe('admin');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-61') });
  });

  test('SPEC-6/AC-62 400 hai lỗi đầu vào cùng lúc màu #b91c1c, giữ nội dung; 409 group: dòng xung đột có "sales@example.test"; 0 tài khoản mới', async ({ page }) => {
    let conflict = false;
    await mockAdmin(page, {
      accounts: () => ({ items: [account(0)], total: 1 }),
      v3: {
        createAdmin: () =>
          conflict
            ? { status: 409, body: { code: 'DIRECTORY_ADDRESS_CONFLICT', message: 'conflict', details: { holder: 'group', address: 'sales@example.test' } } }
            : { status: 400, body: { code: 'INVALID_ACCOUNT_INPUT', message: 'invalid', details: { errors: { display_name: ['empty'], password: ['min_length'] } } } },
      },
    });
    await page.goto('/admin/accounts');
    await open(page);
    await fill(page, 'cuong.admin@example.test', '', 'abc');
    await dialog(page).getByRole('button', { name: 'Tạo admin' }).click();
    const alerts = dialog(page).getByRole('alert');
    await expect(alerts).toHaveCount(2);
    await expect(alerts.first().locator('p')).toHaveCSS('color', 'rgb(185, 28, 28)');
    await expect(dialog(page).getByLabel('Địa chỉ admin')).toHaveValue('cuong.admin@example.test');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-62') });

    conflict = true;
    await fill(page, 'sales@example.test', 'Sales', 'Sales@12345');
    await dialog(page).getByRole('button', { name: 'Tạo admin' }).click();
    await expect(dialog(page).getByRole('alert')).toContainText('sales@example.test');
    await expect(page.locator('tbody tr')).toHaveCount(1);
  });

  test('SPEC-6/AC-63 API chưa trả lời: nút khóa "Đang tạo…", 1 lời gọi; lớp phủ và Esc không đóng; mở lại sau "Hủy" ba ô trống', async ({ page }) => {
    let calls = 0;
    let answer: () => void = () => undefined;
    await mockAdmin(page, {
      accounts: () => ({ items: [account(0)], total: 1 }),
      v3: {
        createAdmin: () => {
          calls += 1;
          return new Promise((resolve) => (answer = () => resolve({ status: 500, body: { code: 'X' } })));
        },
      },
    });
    await page.goto('/admin/accounts');
    await open(page);
    await fill(page, 'cuong.admin@example.test', 'Cường', 'Cuong@12345');
    await dialog(page).getByRole('button', { name: 'Tạo admin' }).click();
    const busy = dialog(page).getByRole('button', { name: 'Đang tạo…' });
    await expect(busy).toBeDisabled();
    await busy.click({ force: true });
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-63') });
    await page.mouse.click(2, 2);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeVisible();
    expect(calls).toBe(1);
    answer();
    await dialog(page).getByRole('button', { name: 'Hủy' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await open(page);
    for (const label of ['Địa chỉ admin', 'Tên hiển thị', 'Mật khẩu']) await expect(dialog(page).getByLabel(label)).toHaveValue('');
  });
});
