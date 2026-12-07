import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { mockAdmin, type MockRequest } from './support/admin-mock';

// PLAN-7/TK-24: trang Chuyển nhân viên thành alias (SPEC-6/R-20, R-25). Ảnh chụp theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const hub1 = { id: 'hub-1', address: 'hub-1@example.test', load: 3, capacity: 30 };
const steps = [
  { step: 'copy', from: 'nv1@example.test', to: 'nv1.alias@example.test', items: ['mail'] },
  { step: 'rename', from: 'nv1@example.test', to: 'nv1.old-20261108@example.test' },
  { step: 'add_to_hub', address: 'nv1@example.test', hub: 'hub-1@example.test' },
];
const job = (overrides: Record<string, unknown> = {}) => ({
  kind: 'convert',
  status: 'done',
  items: [{ account_id: 'a1', result: 'done', error: null, downtime_ms: 0, uncopied: [] }],
  ...overrides,
});
const selectable = (page: Page, items: (typeof hub1)[]) =>
  page.route('**/api/admin/hubs/selectable', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items, default_hub_id: items[0]?.id ?? null }) }));

const fill = async (page: Page) => {
  await page.getByLabel('Địa chỉ nhân viên').fill('nv1@example.test');
  await page.getByLabel('Hub đích').selectOption('hub-1');
};

test.describe('chuyển nhân viên thành alias', () => {
  test('SPEC-6/AC-122 mọi hub đều đầy: "Không có hub nào còn chỗ." và "Xem trước" khóa; có hub-1 thì mở khi đủ hai ô', async ({ page }) => {
    await mockAdmin(page);
    await selectable(page, []);
    await page.goto('/admin/conversions');
    await expect(page.getByLabel('Hub đích')).toHaveText('Không có hub nào còn chỗ.');
    await page.getByLabel('Địa chỉ nhân viên').fill('nv1@example.test');
    await expect(page.getByRole('button', { name: 'Xem trước' })).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-122') });
    await checkAxe(page, 'SPEC-6-AC-122');

    // Báo cáo kiểm thử UI1: hai hub thì ô chọn bắt đầu ở gợi ý "Chọn hub…" (không chọn được); chỉ một hub thì chọn sẵn.
    await selectable(page, [hub1, { ...hub1, id: 'hub-2', address: 'hub-2@example.test' }]);
    await page.reload();
    const previewButton = page.getByRole('button', { name: 'Xem trước' });
    await expect(page.getByLabel('Hub đích')).toHaveValue('');
    await page.getByLabel('Địa chỉ nhân viên').fill('nv1@example.test');
    await expect(previewButton).toBeDisabled();
    await page.getByLabel('Địa chỉ nhân viên').fill('');
    await page.getByLabel('Hub đích').selectOption('hub-1');
    await expect(previewButton).toBeDisabled();
    await page.getByLabel('Địa chỉ nhân viên').fill('nv1@example.test');
    await expect(previewButton).toBeEnabled();
  });

  test('Báo cáo kiểm thử UI1: chỉ có một hub thì "Hub đích" chọn sẵn hub đó', async ({ page }) => {
    await mockAdmin(page);
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await expect(page.getByLabel('Hub đích')).toHaveValue('hub-1');
    await page.getByLabel('Địa chỉ nhân viên').fill('nv1@example.test');
    await expect(page.getByRole('button', { name: 'Xem trước' })).toBeEnabled();
  });

  test('SPEC-6/AC-87 xem trước nv1 và hub-1: một lời gọi, 3 bước theo thứ tự; "Chạy chuyển đổi" mở khi đủ bốn ô', async ({ page }) => {
    const previews: MockRequest['body'][] = [];
    await mockAdmin(page, { v3: { conversionPreview: ({ body }) => (previews.push(body), { status: 200, body: { steps, ok: true } }) } });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const list = page.getByRole('list', { name: 'Xem trước' }).getByRole('listitem');
    await expect(list).toHaveCount(3);
    await expect(list.nth(0)).toContainText('copy');
    await expect(list.nth(1)).toContainText('rename');
    await expect(list.nth(2)).toContainText('add_to_hub');
    expect(previews).toEqual([{ employee_address: 'nv1@example.test', target_hub_id: 'hub-1' }]);
    const run = page.getByRole('button', { name: 'Chạy chuyển đổi' });
    await expect(run).toBeDisabled();
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await expect(run).toBeDisabled();
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await expect(run).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-87') });
    await checkAxe(page, 'SPEC-6-AC-87');
  });

  test('SPEC-6/AC-88 không đạt thì khóa chạy; 500 thì banner "Thử lại" rồi hồi phục; sửa ô thì về nhập', async ({ page }) => {
    const answers = [
      { status: 200, body: { steps, ok: false } },
      { status: 500, body: { code: 'INTERNAL' } },
      { status: 200, body: { steps, ok: true } },
    ];
    await mockAdmin(page, { v3: { conversionPreview: () => answers.shift() ?? { status: 200, body: { steps, ok: true } } } });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await expect(page.getByText('Chưa đạt, chưa chạy được.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chạy chuyển đổi' })).toBeDisabled();
    await page.getByRole('button', { name: 'Xem trước' }).click();
    const banner = page.getByRole('alert');
    await expect(banner).toContainText('Không xem trước được. Hãy thử lại.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-88') });
    await checkAxe(page, 'SPEC-6-AC-88');
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.getByText('Đạt, có thể chạy.')).toBeVisible();
    await page.getByLabel('Địa chỉ nhân viên').fill('nv2@example.test');
    await expect(page.getByText('Đạt, có thể chạy.')).toHaveCount(0);
  });

  test('SPEC-6/AC-89 chạy: hỏi job mỗi 2 giây; xong hiện kết quả, "lịch và file chưa chép" và "Xóa tài khoản cũ"', async ({ page }) => {
    const polls: number[] = [];
    await mockAdmin(page, {
      v3: {
        conversionPreview: () => ({ status: 200, body: { steps, ok: true } }),
        conversionStart: () => ({ status: 202, body: { job_id: 'j1' } }),
        job: () => (polls.push(Date.now()), { status: 200, body: polls.length < 2 ? job({ status: 'running', items: [] }) : job({ calendar_files_not_copied: true }) }),
      },
    });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Chạy chuyển đổi' }).click();
    await expect(page.getByText('Đã chuyển xong. Địa chỉ đã gắn vào hub.')).toBeVisible();
    await expect(page.getByText('lịch và file chưa chép')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xóa tài khoản cũ' })).toBeVisible();
    expect(polls).toHaveLength(2);
    expect(polls[1]! - polls[0]!).toBeGreaterThanOrEqual(1900);
    await expect(page).toHaveURL(/\?job=j1$/);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-89') });
    await checkAxe(page, 'SPEC-6-AC-89');
  });

  test('SPEC-6/AC-90 dừng ở bước chép với m1, m2: chạy lại gửi m1, m2 không mật khẩu và quay về job đang chạy', async ({ page }) => {
    const starts: MockRequest['body'][] = [];
    await mockAdmin(page, {
      v3: {
        conversionPreview: () => ({ status: 200, body: { steps, ok: true } }),
        conversionStart: ({ body }) => (starts.push(body), { status: 202, body: { job_id: starts.length === 1 ? 'j1' : 'j2' } }),
        job: ({ id }) =>
          id === 'j1'
            ? { status: 200, body: job({ items: [{ account_id: 'a1', result: 'error', error: 'copied: 2 thư không chép được', downtime_ms: null, uncopied: ['m1', 'm2'] }] }) }
            : { status: 200, body: job({ status: 'running', items: [] }) },
      },
    });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Chạy chuyển đổi' }).click();
    await expect(page.getByText('Chuyển đổi dừng ở bước copied.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Thư chưa chép được:' }).getByRole('listitem')).toHaveText(['m1', 'm2']);
    await page.getByRole('checkbox', { name: 'Chấp nhận bỏ các thư đã liệt kê' }).check();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-90') });
    await checkAxe(page, 'SPEC-6-AC-90');
    await page.getByRole('button', { name: 'Chạy lại' }).click();
    await expect(page.getByText('Đang chạy…')).toBeVisible();
    await expect(page).toHaveURL(/\?job=j2$/);
    expect(starts[1]).toEqual({ employee_address: 'nv1@example.test', target_hub_id: 'hub-1', display_name: 'Nhân viên 1', accepted_message_ids: ['m1', 'm2'] });
  });

  test('SPEC-6/AC-112 rời trang rồi quay lại ?job=j1 thì hiện kết quả; tải lại khi đang chạy thì "Đang chạy…"; "Chuyển hộp thư khác" bỏ ?job=', async ({ page }) => {
    let done = false;
    let polls = 0;
    await mockAdmin(page, { v3: { job: () => (polls++, { status: 200, body: done ? job() : job({ status: 'running', items: [] }) }) } });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions?job=j1');
    await expect(page.getByText('Đang chạy…')).toBeVisible();
    await page.goto('/admin/hubs');
    done = true;
    await page.goto('/admin/conversions?job=j1');
    await expect(page.getByText('Đã chuyển xong. Địa chỉ đã gắn vào hub.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xóa tài khoản cũ' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-112') });
    await checkAxe(page, 'SPEC-6-AC-112');

    done = false;
    await page.reload();
    await expect(page.getByText('Đang chạy…')).toBeVisible();
    const before = polls;
    await expect.poll(() => polls, { timeout: 5000 }).toBeGreaterThan(before);
    done = true;
    await page.getByRole('button', { name: 'Chuyển hộp thư khác' }).click();
    await expect(page).toHaveURL(/\/admin\/conversions$/);
  });

  test('SPEC-6/AC-93 "Chuyển hộp thư khác": form trống, không còn kết quả job', async ({ page }) => {
    await mockAdmin(page, { v3: { conversionPreview: () => ({ status: 200, body: { steps, ok: true } }), job: () => ({ status: 200, body: job() }) } });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Chạy chuyển đổi' }).click();
    await expect(page.getByText('Đã chuyển xong. Địa chỉ đã gắn vào hub.')).toBeVisible();
    await page.getByRole('button', { name: 'Chuyển hộp thư khác' }).click();
    await expect(page.getByText('Đã chuyển xong. Địa chỉ đã gắn vào hub.')).toHaveCount(0);
    for (const label of ['Địa chỉ nhân viên', 'Hub đích', 'Tên hiển thị', 'Mật khẩu']) await expect(page.getByLabel(label)).toHaveValue('');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-93') });
    await checkAxe(page, 'SPEC-6-AC-93');
  });

  test('SPEC-6/AC-91 hộp thoại hiện nguyên văn chữ server; "Hủy" không gửi xác nhận; "Xóa" gửi đúng 1 lần rồi "Đã xóa tài khoản cũ."', async ({ page }) => {
    const lines = [
      'Xóa tài khoản nv1.old-20261108@example.test (trước đây là nv1@example.test)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.',
      '2 thư không chép được sẽ mất cùng tài khoản này',
      'lịch và file chưa chép',
    ];
    const deletes: MockRequest['body'][] = [];
    await mockAdmin(page, {
      v3: {
        job: () => ({ status: 200, body: job({ calendar_files_not_copied: true }) }),
        deleteOldAccount: ({ body }) => (
          deletes.push(body),
          body.confirm_file_ownership_warning === true ? { status: 200, body: {} } : { status: 400, body: { code: 'BAD_REQUEST', details: { confirm_text: lines.join('\n'), confirm_button: 'Xóa' } } }
        ),
      },
    });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions?job=j1');
    await page.getByRole('button', { name: 'Xóa tài khoản cũ' }).click();
    const dialog = page.getByRole('dialog');
    for (const line of lines) await expect(dialog.getByText(line, { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Xóa', exact: true })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-91') });
    await checkAxe(page, 'SPEC-6-AC-91');
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(deletes.filter((body) => body.confirm_file_ownership_warning === true)).toHaveLength(0);

    await page.getByRole('button', { name: 'Xóa tài khoản cũ' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xóa', exact: true }).click();
    await expect(page.getByText('Đã xóa tài khoản cũ.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xóa tài khoản cũ' })).toHaveCount(0);
    expect(deletes.filter((body) => body.confirm_file_ownership_warning === true)).toEqual([{ confirm_file_ownership_warning: true }]);
  });

  test('SPEC-6/AC-92 0 thư bị bỏ: không có dòng "thư không chép được"; 409 CONVERT_OLD_ACCOUNT_NOT_SAFE giữ hộp thoại với dòng lỗi #b4483b', async ({ page }) => {
    const question = 'Xóa tài khoản nv1.old-20261108@example.test (trước đây là nv1@example.test)? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.';
    await mockAdmin(page, {
      v3: {
        job: () => ({ status: 200, body: job() }),
        deleteOldAccount: ({ body }) =>
          body.confirm_file_ownership_warning === true
            ? { status: 409, body: { code: 'CONVERT_OLD_ACCOUNT_NOT_SAFE' } }
            : { status: 400, body: { code: 'BAD_REQUEST', details: { confirm_text: question, confirm_button: 'Xóa' } } },
      },
    });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions?job=j1');
    await page.getByRole('button', { name: 'Xóa tài khoản cũ' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(question)).toBeVisible();
    await expect(dialog.getByText(/thư không chép được/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Xóa', exact: true }).click();
    const error = dialog.getByText('Chưa xóa được tài khoản cũ: hub chưa giữ địa chỉ, bản sao chưa kiểm xong hoặc chưa thấy thư thật tới alias. Hãy thử lại sau.');
    await expect(error).toBeVisible();
    await expect(error).toHaveCSS('color', 'rgb(180, 72, 59)');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-92') });
    await checkAxe(page, 'SPEC-6-AC-92');
  });

  test('SPEC-6/AC-90 tải lại ?job=j1 sau khi chạy: "Chạy lại" vẫn gửi địa chỉ, hub và tên hiển thị đã nhập', async ({ page }) => {
    const starts: MockRequest['body'][] = [];
    await mockAdmin(page, {
      v3: {
        conversionPreview: () => ({ status: 200, body: { steps, ok: true } }),
        conversionStart: ({ body }) => (starts.push(body), { status: 202, body: { job_id: starts.length === 1 ? 'j1' : 'j2' } }),
        job: ({ id }) =>
          id === 'j1'
            ? { status: 200, body: job({ items: [{ account_id: 'a1', result: 'error', error: 'copied: 2 thư không chép được', downtime_ms: null, uncopied: ['m1', 'm2'] }] }) }
            : { status: 200, body: job({ status: 'running', items: [] }) },
      },
    });
    await selectable(page, [hub1]);
    await page.goto('/admin/conversions');
    await fill(page);
    await page.getByRole('button', { name: 'Xem trước' }).click();
    await page.getByLabel('Tên hiển thị').fill('Nhân viên 1');
    await page.getByLabel('Mật khẩu').fill('Mk-dai-du-12');
    await page.getByRole('button', { name: 'Chạy chuyển đổi' }).click();
    await expect(page).toHaveURL(/\?job=j1$/);
    await page.reload();
    await page.getByRole('button', { name: 'Chạy lại' }).click();
    await expect(page).toHaveURL(/\?job=j2$/);
    expect(starts[1]).toEqual({ employee_address: 'nv1@example.test', target_hub_id: 'hub-1', display_name: 'Nhân viên 1' });
  });
});
