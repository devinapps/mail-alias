import { expect, test, type Locator, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { type MockAccount, account, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-17: popup "Tạo admin" (SPEC-6/R-13). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
// Banner lỗi theo AC: nền #f9ebe8, chữ #8f2a1f, viền #b4483b.
const expectBanner = async (alert: Locator) => {
  const style = await alert.evaluate((element) => { const s = getComputedStyle(element); return { color: s.color, background: s.backgroundColor, border: s.borderTopColor }; });
  expect(style).toEqual({ color: 'rgb(143, 42, 31)', background: 'rgb(249, 235, 232)', border: 'rgb(180, 72, 59)' });
};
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
  test('SPEC-6/AC-60 bấm "Tạo admin": popup giữa màn hình trên lớp phủ, ba ô trống, mật khẩu che, không ô Hub, nút chính #bd5230 chữ #ffffff và "Hủy"', async ({ page }) => {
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
    await expect(submit).toHaveCSS('background-color', 'rgb(189, 82, 48)');
    await expect(submit).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(box.getByRole('button', { name: 'Hủy' })).toBeVisible();
    const rect = (await box.boundingBox())!;
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-60') });
    await checkAxe(page, 'SPEC-6-AC-60');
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
    await checkAxe(page, 'SPEC-6-AC-61');
  });

  test('SPEC-6/AC-62 400 hai lỗi đầu vào cùng lúc banner nền #f9ebe8 chữ #8f2a1f viền #b4483b, giữ nội dung; 409 group: dòng xung đột có "sales@example.test"; 0 tài khoản mới', async ({ page }) => {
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
    for (const alert of await alerts.all()) await expectBanner(alert);
    await expect(dialog(page).getByLabel('Địa chỉ admin')).toHaveValue('cuong.admin@example.test');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-62') });
    await checkAxe(page, 'SPEC-6-AC-62');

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
    await checkAxe(page, 'SPEC-6-AC-63');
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

// PLAN-7/TK-18: nút và popup vai trò admin (SPEC-6/R-14).
const AN: MockAccount = { ...account(1), id: 'a-an', address: 'an.admin@example.test', display_name: 'An', hub: null, role: 'admin', state: 'enabled' };
const BINH: MockAccount = { ...account(2), id: 'a-binh', address: 'binh.admin@example.test', display_name: 'Bình', hub: null, role: 'admin', state: 'enabled' };
const LAN: MockAccount = { ...account(3), id: 'a-lan', address: 'lan0@example.test', display_name: 'Lan', role: 'alias', state: 'enabled' };
// mockAdmin luôn đăng nhập "qt@example.test"; route đăng ký sau được Playwright ưu tiên.
const signedInAs = (page: Page, address: string) =>
  page.route('**/api/auth/session', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address, displayName: 'Admin', role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
  );
const rowOf = (page: Page, address: string) => page.locator('tbody tr').filter({ hasText: address });
const roleDialog = (page: Page, name: string) => page.getByRole('dialog', { name });

test.describe('Vai trò admin', () => {
  test('SPEC-6/AC-64 an.admin đăng nhập: lan0 có "Cấp vai trò admin", binh.admin có "Thu hồi vai trò admin", dòng của chính mình không có nút vai trò', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [AN, BINH, LAN], total: 3 }) });
    await signedInAs(page, AN.address);
    await page.goto('/admin/accounts');
    await expect(rowOf(page, LAN.address).getByRole('button', { name: 'Cấp vai trò admin' })).toBeVisible();
    await expect(rowOf(page, LAN.address).getByRole('button', { name: 'Thu hồi vai trò admin' })).toHaveCount(0);
    await expect(rowOf(page, BINH.address).getByRole('button', { name: 'Thu hồi vai trò admin' })).toBeVisible();
    await expect(rowOf(page, BINH.address).getByRole('button', { name: 'Cấp vai trò admin' })).toHaveCount(0);
    await expect(rowOf(page, AN.address).getByRole('button', { name: /vai trò admin/ })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-64') });
    await checkAxe(page, 'SPEC-6-AC-64');
  });

  test('SPEC-6/AC-65 409 CONFIRMATION_REQUIRED rồi 200 changed true: câu xác nhận, "Xác nhận cấp", lời gọi thứ hai mang xác nhận, "Đã đổi vai trò…", "Đóng" tải lại, 2 lời gọi', async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    let lists = 0;
    await mockAdmin(page, {
      accounts: () => {
        lists += 1;
        return { items: [AN, LAN], total: 2 };
      },
      v3: {
        grantAdminRole: ({ body }) => {
          bodies.push(body);
          return body.confirmed === true ? { status: 200, body: { changed: true } } : { status: 409, body: { code: 'CONFIRMATION_REQUIRED', details: { confirmationRequired: true } } };
        },
      },
    });
    await signedInAs(page, AN.address);
    await page.goto('/admin/accounts');
    await rowOf(page, LAN.address).getByRole('button', { name: 'Cấp vai trò admin' }).click();
    const box = roleDialog(page, 'Cấp vai trò admin');
    await expect(box).toContainText(LAN.address);
    await expect(box.getByRole('button', { name: 'Hủy' })).toBeVisible();
    await box.getByRole('button', { name: 'Cấp vai trò admin' }).click();
    await expect(box).toContainText('Đây là alias đang dùng. Khi là admin, tài khoản không còn quyền hộp thư nhưng vẫn giữ địa chỉ và vị trí trên hub. Mọi phiên đang mở của tài khoản sẽ kết thúc.');
    await expect(box.getByRole('button', { name: 'Xác nhận cấp' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-65') });
    await checkAxe(page, 'SPEC-6-AC-65');
    await box.getByRole('button', { name: 'Xác nhận cấp' }).click();
    await expect(box).toContainText('Đã đổi vai trò. Mọi phiên của tài khoản đã kết thúc.');
    expect(bodies).toEqual([{}, { confirmed: true }]);
    const before = lists;
    await box.getByRole('button', { name: 'Đóng' }).click();
    await expect(box).toHaveCount(0);
    await expect.poll(() => lists).toBeGreaterThan(before);
    expect(bodies).toHaveLength(2);
  });

  test('SPEC-6/AC-66 200 changed false: "Vai trò không thay đổi." và nút "Đóng"', async ({ page }) => {
    await mockAdmin(page, { accounts: () => ({ items: [AN, LAN], total: 2 }), v3: { grantAdminRole: () => ({ status: 200, body: { changed: false } }) } });
    await signedInAs(page, AN.address);
    await page.goto('/admin/accounts');
    await rowOf(page, LAN.address).getByRole('button', { name: 'Cấp vai trò admin' }).click();
    const box = roleDialog(page, 'Cấp vai trò admin');
    await box.getByRole('button', { name: 'Cấp vai trò admin' }).click();
    await expect(box).toContainText('Vai trò không thay đổi.');
    await expect(box.getByRole('button', { name: 'Đóng' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-66') });
    await checkAxe(page, 'SPEC-6-AC-66');
  });

  test('SPEC-6/AC-67 thu hồi trả 409 LAST_ADMIN, 409 ADMIN_ONLY_LOGIN, 403, 404, 500: popup vẫn mở, từng câu lỗi trong banner nền #f9ebe8 chữ #8f2a1f viền #b4483b', async ({ page }) => {
    const answers = [
      { status: 409, body: { code: 'LAST_ADMIN' } },
      { status: 409, body: { code: 'ADMIN_ONLY_LOGIN' } },
      { status: 403, body: { code: 'FORBIDDEN' } },
      { status: 404, body: { code: 'NOT_FOUND' } },
      { status: 500, body: { code: 'INTERNAL' } },
    ];
    const sentences = [
      'Không thu hồi được: đây là admin cuối cùng.',
      'Không thu hồi được: đây là login chỉ có vai trò admin, không có hộp thư.',
      'Không thực hiện được: không đổi vai trò của chính mình, và chỉ admin mới đổi được.',
      'Tài khoản không còn tồn tại.',
      'Không đổi được vai trò. Hãy thử lại.',
    ];
    await mockAdmin(page, { accounts: () => ({ items: [AN, BINH], total: 2 }), v3: { revokeAdminRole: () => answers.shift()! } });
    await signedInAs(page, AN.address);
    await page.goto('/admin/accounts');
    await rowOf(page, BINH.address).getByRole('button', { name: 'Thu hồi vai trò admin' }).click();
    const box = roleDialog(page, 'Thu hồi vai trò admin');
    for (const sentence of sentences) {
      await box.getByRole('button', { name: 'Thu hồi vai trò admin' }).click();
      const alert = box.getByRole('alert');
      await expect(alert).toHaveText(sentence);
      await expectBanner(alert);
      await expect(box).toBeVisible();
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-67') });
    await checkAxe(page, 'SPEC-6-AC-67');
  });

  test('SPEC-6/AC-123 binh.admin bấm thu hồi sau khi an.admin đã thu hồi vai trò của mình: lời gọi 401 và trang về đăng nhập', async ({ page }) => {
    let revoked = false;
    await mockAdmin(page, { accounts: () => ({ items: [AN, BINH], total: 2 }), v3: { revokeAdminRole: () => ({ status: 401, body: { code: 'UNAUTHENTICATED' } }) } });
    await page.route('**/api/auth/session', (route) =>
      revoked
        ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"UNAUTHENTICATED"}' })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: BINH.address, displayName: 'Bình', role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/admin/accounts');
    await rowOf(page, AN.address).getByRole('button', { name: 'Thu hồi vai trò admin' }).click();
    revoked = true;
    await roleDialog(page, 'Thu hồi vai trò admin').getByRole('button', { name: 'Thu hồi vai trò admin' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-123') });
    await checkAxe(page, 'SPEC-6-AC-123');
  });
});

// PLAN-7/TK-19: popup bước tạo alias và "Thử lại các bước" (SPEC-6/R-15).
const LAN5: MockAccount = account(5, { id: 'a5', address: 'lan5@example.test', state: 'setup_incomplete' });
const LAN0: MockAccount = account(0, { address: 'lan0@example.test' });
const FAILED_STEPS = [
  { step: 'group', status: 'done', error: null, first_call_at: null },
  { step: 'send-as', status: 'failed', error: 'quota exceeded', first_call_at: null },
];
const DONE_STEPS = [
  { step: 'group', status: 'done', error: null, first_call_at: null },
  { step: 'send-as', status: 'done', error: null, first_call_at: null },
];
const stepsDialog = (page: Page) => page.getByRole('dialog', { name: 'Các bước tạo alias' });
const openSteps = async (page: Page) => {
  await page.goto('/admin/accounts');
  await rowOf(page, 'lan5@example.test').getByRole('button', { name: 'Xem bước' }).click();
  await expect(stepsDialog(page)).toBeVisible();
};

test.describe('Bước tạo alias', () => {
  test('SPEC-6/AC-68 chỉ dòng "lan5@example.test" có "Xem bước"; popup 5 dòng skeleton rồi "group" Xong, "send-as" Lỗi "quota exceeded"; có "Thử lại các bước" và "Đóng"', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockAdmin(page, {
      accounts: () => ({ items: [LAN0, LAN5], total: 2 }),
      v3: {
        aliasSteps: async () => {
          await gate;
          return { status: 200, body: { steps: FAILED_STEPS } };
        },
      },
    });
    await page.goto('/admin/accounts');
    await expect(rowOf(page, 'lan0@example.test').getByRole('button', { name: 'Xem bước' })).toHaveCount(0);
    await rowOf(page, 'lan5@example.test').getByRole('button', { name: 'Xem bước' }).click();
    const box = stepsDialog(page);
    await expect(box.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-68-loading') });
    await checkAxe(page, 'SPEC-6-AC-68-loading');
    release();
    await expect(box.getByRole('listitem', { name: 'group' })).toContainText('Xong');
    await expect(box.getByRole('listitem', { name: 'send-as' })).toContainText('Lỗi');
    await expect(box.getByRole('listitem', { name: 'send-as' })).toContainText('quota exceeded');
    await expect(box.getByRole('button', { name: 'Thử lại các bước' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Đóng' })).toBeVisible();
    const rect = (await box.boundingBox())!;
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-68') });
    await checkAxe(page, 'SPEC-6-AC-68');
  });

  test('SPEC-6/AC-69 thử lại 202: nút khóa khi chờ, "send-as" Xong; lần sau 409 đang xử lý: giữ danh sách, banner nền #f9ebe8 chữ #8f2a1f viền #b4483b', async ({ page }) => {
    let fixed = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let retries = 0;
    await mockAdmin(page, {
      accounts: () => ({ items: [LAN0, LAN5], total: 2 }),
      v3: {
        aliasSteps: () => ({ status: 200, body: { steps: fixed ? DONE_STEPS : FAILED_STEPS } }),
        retryAlias: async () => {
          retries += 1;
          if (retries > 1) return { status: 409, body: { code: 'PROCESSING', message: 'đang xử lý' } };
          await gate;
          fixed = true;
          return { status: 202, body: { account_id: 'a5', state: 'enabled', steps: DONE_STEPS } };
        },
      },
    });
    await openSteps(page);
    const box = stepsDialog(page);
    const retry = box.getByRole('button', { name: 'Thử lại các bước' });
    await retry.click();
    await expect(retry).toBeDisabled();
    release();
    await expect(box.getByRole('listitem', { name: 'send-as' })).toContainText('Xong');
    await box.getByRole('button', { name: 'Thử lại các bước' }).click();
    const alert = box.getByRole('alert');
    await expect(alert).toHaveText('Tài khoản này đang được xử lý. Hãy thử lại sau.');
    await expectBanner(alert);
    await expect(box.getByRole('listitem')).toHaveCount(2);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-69') });
    await checkAxe(page, 'SPEC-6-AC-69');
  });

  test('SPEC-6/AC-70 tải lỗi: banner "Không tải được các bước. Hãy thử lại." có "Thử lại"; sau: skeleton rồi danh sách bước', async ({ page }) => {
    let healthy = false;
    await mockAdmin(page, {
      accounts: () => ({ items: [LAN0, LAN5], total: 2 }),
      v3: { aliasSteps: () => (healthy ? { status: 200, body: { steps: FAILED_STEPS } } : { status: 500, body: { code: 'INTERNAL_ERROR' } }) },
    });
    await openSteps(page);
    const box = stepsDialog(page);
    await expect(box.getByText('Không tải được các bước. Hãy thử lại.')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-70') });
    await checkAxe(page, 'SPEC-6-AC-70');
    healthy = true;
    await box.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await expect(box.getByRole('listitem')).toHaveCount(2);
    await expect(box.getByText('Không tải được các bước. Hãy thử lại.')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-70-after') });
    await checkAxe(page, 'SPEC-6-AC-70-after');
  });

  test('SPEC-6/AC-121 năm lần từ chối: lần lượt năm câu lỗi, danh sách bước giữ nguyên; "Đóng" thì danh sách tải lại', async ({ page }) => {
    const answers = [
      { status: 409, body: { code: 'ACCOUNT_NOT_SETUP_INCOMPLETE' } },
      { status: 409, body: { code: 'HUB_UNAVAILABLE' } },
      { status: 409, body: { code: 'RESEND_HUB_CHANGE_REFUSED' } },
      { status: 404, body: { code: 'NOT_FOUND' } },
      { status: 500, body: { code: 'INTERNAL_ERROR' } },
    ];
    const sentences = [
      'Tài khoản không còn ở trạng thái thiết lập chưa xong.',
      'Hub đã chọn không nhận thêm alias. Muốn đổi hub thì xóa rồi tạo lại alias.',
      'Hub đã chọn không nhận thêm alias. Muốn đổi hub thì xóa rồi tạo lại alias.',
      'Tài khoản không còn tồn tại.',
      'Không thử lại được. Hãy thử lại.',
    ];
    let lists = 0;
    await mockAdmin(page, {
      accounts: () => {
        lists += 1;
        return { items: [LAN0, LAN5], total: 2 };
      },
      v3: { aliasSteps: () => ({ status: 200, body: { steps: FAILED_STEPS } }), retryAlias: () => answers.shift()! },
    });
    await openSteps(page);
    const box = stepsDialog(page);
    await expect(box.getByRole('listitem')).toHaveCount(2);
    for (const sentence of sentences) {
      await box.getByRole('button', { name: 'Thử lại các bước' }).click();
      await expect(box.getByRole('alert')).toHaveText(sentence);
      await expect(box.getByRole('listitem')).toHaveCount(2);
    }
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-121') });
    await checkAxe(page, 'SPEC-6-AC-121');
    const before = lists;
    await box.getByRole('button', { name: 'Đóng' }).click();
    await expect(stepsDialog(page)).toHaveCount(0);
    await expect.poll(() => lists).toBe(before + 1);
  });
});
