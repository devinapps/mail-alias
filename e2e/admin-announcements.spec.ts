import { expect, test, type Page } from '@playwright/test';
import { checkAxe } from './support/axe';
import { ANNOUNCEMENT_ID, type MockHandler, mockAdmin } from './support/admin-mock';

// PLAN-7/TK-26, SPEC-6/R-22, R-25: trang Thông báo ở hai bề rộng. Ảnh chụp đặt tên theo AC và bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const noHorizontalScroll = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

const subject = (page: Page) => page.getByRole('textbox', { name: 'Tiêu đề' });
const body = (page: Page) => page.getByRole('textbox', { name: 'Nội dung' });
const compose = async (page: Page, s = 'Nghỉ lễ', b = 'Văn phòng nghỉ ngày 2/9.') => {
  await subject(page).fill(s);
  await body(page).fill(b);
};
const status = (sent: number, failures: { address: string; error_text: string }[] = [], total = 12) => ({
  status: 200,
  body: { recipient_count: total, sent_count: sent, failures: failures.map((failure, index) => ({ account_id: `f${index}`, ...failure })) },
});
// DSN-1/API-56: server trả N và câu tiếng Việt từ tiêu đề đã bỏ ký tự trắng hai đầu.
const askN =
  (n: number, confirm: MockHandler = () => ({ status: 202, body: { announcement_id: ANNOUNCEMENT_ID } })): MockHandler =>
  (request) =>
    request.body.confirm === true ? confirm(request) : { status: 200, body: { n, prompt: `Gửi ${String(request.body.subject).trim()} tới ${n} alias?` } };

test.describe('Thông báo', () => {
  test('SPEC-6/AC-94 hộp thoại "Gửi Nghỉ lễ tới 12 alias?" có "Xác nhận gửi" và "Hủy"; "Hủy" về soạn, giữ nội dung, 0 lời gọi xác nhận', async ({ page }) => {
    const sent: Record<string, unknown>[] = [];
    const ask = askN(12);
    await mockAdmin(page, { v3: { announce: (request) => (sent.push(request.body), ask(request)) } });
    await page.goto('/admin/announcements');
    await compose(page);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Gửi Nghỉ lễ tới 12 alias?', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Xác nhận gửi' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Hủy' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-94-dialog') });
    await checkAxe(page, 'SPEC-6-AC-94-dialog');
    await dialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(subject(page)).toHaveValue('Nghỉ lễ');
    await expect(body(page)).toHaveValue('Văn phòng nghỉ ngày 2/9.');
    expect(sent.filter((item) => item.confirm === true)).toHaveLength(0);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-94') });
    await checkAxe(page, 'SPEC-6-AC-94');
  });

  test('SPEC-6/AC-95 xác nhận hai lần: 1 lời gọi; "Đang gửi… Đã gửi S/12" hỏi mỗi 2 giây; rồi "Đã gửi 11/12 alias.", bảng lỗi lan3, "Gửi lại cho các alias lỗi"', async ({ page }) => {
    let confirms = 0;
    let started = 0;
    const polls: number[] = [];
    await mockAdmin(page, {
      v3: {
        announce: askN(12, async () => {
          confirms += 1;
          await new Promise((resolve) => setTimeout(resolve, 300));
          started = Date.now();
          return { status: 202, body: { announcement_id: ANNOUNCEMENT_ID } };
        }),
        announcement: () => {
          polls.push(Date.now());
          return Date.now() - started < 4000 ? status(polls.length * 3) : status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]);
        },
      },
    });
    await page.goto('/admin/announcements');
    await compose(page);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Xác nhận gửi' });
    await confirm.click();
    await expect(confirm).toBeDisabled();
    await confirm.click({ force: true });
    await expect(page.getByText(/^Đang gửi… Đã gửi \d+\/12$/)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`\\?announcement=${ANNOUNCEMENT_ID}$`));
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-95-sending') });
    await checkAxe(page, 'SPEC-6-AC-95-sending');
    await expect(page.getByText('Đã gửi 11/12 alias.')).toBeVisible({ timeout: 10_000 });
    expect(confirms).toBe(1);
    const rows = page.locator('main table tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('lan3@example.test');
    await expect(rows.first()).toContainText('mailbox full');
    await expect(page.getByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toBeVisible();
    expect(polls.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < polls.length; i += 1) expect(polls[i]! - polls[i - 1]!).toBeGreaterThanOrEqual(1900);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-95') });
    await checkAxe(page, 'SPEC-6-AC-95');
  });

  test('SPEC-6/AC-96 12/12 không lỗi: không bảng, không nút gửi lại; "Soạn thông báo mới" về soạn với hai ô trống', async ({ page }) => {
    await mockAdmin(page, { v3: { announcement: () => status(12) } });
    await page.goto(`/admin/announcements?announcement=${ANNOUNCEMENT_ID}`);
    await expect(page.getByText('Đã gửi 12/12 alias.')).toBeVisible();
    await expect(page.locator('main table')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-96') });
    await checkAxe(page, 'SPEC-6-AC-96');
    await page.getByRole('button', { name: 'Soạn thông báo mới' }).click();
    await expect(subject(page)).toHaveValue('');
    await expect(body(page)).toHaveValue('');
    await expect(page).toHaveURL(/\/admin\/announcements$/);
  });

  test('SPEC-6/AC-97 "Gửi lại cho các alias lỗi" với n = 1: hộp thoại "Gửi Nghỉ lễ tới 1 alias?"; hỏi và xác nhận đều kèm retry_of của đợt gốc', async ({ page }) => {
    const sent: Record<string, unknown>[] = [];
    await mockAdmin(page, {
      v3: {
        announce: (request) => {
          sent.push(request.body);
          const retry = request.body.retry_of !== undefined;
          return askN(retry ? 1 : 12, () => ({ status: 202, body: { announcement_id: retry ? 'a2' : ANNOUNCEMENT_ID } }))(request);
        },
        announcement: () => status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]),
      },
    });
    await page.goto('/admin/announcements');
    await compose(page);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await page.getByRole('button', { name: 'Xác nhận gửi' }).click();
    await page.getByRole('button', { name: 'Gửi lại cho các alias lỗi' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Gửi Nghỉ lễ tới 1 alias?', { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-97') });
    await checkAxe(page, 'SPEC-6-AC-97');
    await dialog.getByRole('button', { name: 'Xác nhận gửi' }).click();
    await expect(page).toHaveURL(/\?announcement=a2$/);
    expect(sent.slice(2)).toEqual([
      { subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: false, retry_of: ANNOUNCEMENT_ID },
      { subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: true, retry_of: ANNOUNCEMENT_ID },
    ]);
  });

  test('SPEC-6/AC-110 n = 12 rồi xác nhận bị 422 LINKED_MAILBOX_UNUSABLE: về soạn, giữ nội dung, câu UI-50 màu #b4483b, không tiến độ', async ({ page }) => {
    let polls = 0;
    await mockAdmin(page, {
      v3: { announce: askN(12, () => ({ status: 422, body: { code: 'LINKED_MAILBOX_UNUSABLE' } })), announcement: () => ((polls += 1), status(0)) },
    });
    await page.goto('/admin/announcements');
    await compose(page);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.getByRole('dialog').getByText('Gửi Nghỉ lễ tới 12 alias?', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận gửi' }).click();
    const line = page.getByText('Không gửi được thông báo: bạn chưa có hộp thư liên kết gửi được.', { exact: true });
    await expect(line).toBeVisible();
    await expect(line).toHaveCSS('color', 'rgb(180, 72, 59)');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(/Đang gửi/)).toHaveCount(0);
    await expect(subject(page)).toHaveValue('Nghỉ lễ');
    await expect(body(page)).toHaveValue('Văn phòng nghỉ ngày 2/9.');
    expect(polls).toBe(0);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-110') });
    await checkAxe(page, 'SPEC-6-AC-110');
  });

  test('SPEC-6/AC-98 bốn mã từ chối khi hỏi N: không hộp thoại, bốn câu lỗi màu #b4483b, giữ nội dung', async ({ page }) => {
    const codes = ['ANNOUNCEMENT_SUBJECT_EMPTY', 'ANNOUNCEMENT_BODY_EMPTY', 'ANNOUNCEMENT_SUBJECT_LINE_BREAK', 'ANNOUNCEMENT_NO_RECIPIENTS'];
    let index = 0;
    let confirms = 0;
    await mockAdmin(page, { v3: { announce: (request) => (request.body.confirm === true && (confirms += 1), { status: 400, body: { code: codes[index++] } }) } });
    await page.goto('/admin/announcements');
    await compose(page, '   ');
    for (const message of ['Tiêu đề không được để trống.', 'Nội dung không được để trống.', 'Tiêu đề không được có xuống dòng.', 'Không có alias nào để gửi.']) {
      await page.getByRole('button', { name: 'Gửi', exact: true }).click();
      const line = page.getByText(message, { exact: true });
      await expect(line).toBeVisible();
      await expect(line).toHaveCSS('color', 'rgb(180, 72, 59)');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await expect(subject(page)).toHaveValue('   ');
    await expect(body(page)).toHaveValue('Văn phòng nghỉ ngày 2/9.');
    expect(confirms).toBe(0);
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-98') });
    await checkAxe(page, 'SPEC-6-AC-98');
  });

  test('SPEC-6/AC-99 xác nhận bị 409 ANNOUNCEMENT_IN_PROGRESS: về soạn, giữ nội dung, hiện câu UI-50', async ({ page }) => {
    await mockAdmin(page, { v3: { announce: askN(12, () => ({ status: 409, body: { code: 'ANNOUNCEMENT_IN_PROGRESS' } })) } });
    await page.goto('/admin/announcements');
    await compose(page);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await page.getByRole('button', { name: 'Xác nhận gửi' }).click();
    await expect(page.getByText('Bạn đang có một đợt thông báo đang gửi. Hãy đợi xong rồi gửi lại.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(subject(page)).toHaveValue('Nghỉ lễ');
    await expect(body(page)).toHaveValue('Văn phòng nghỉ ngày 2/9.');
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-99') });
    await checkAxe(page, 'SPEC-6-AC-99');
  });

  test('SPEC-6/AC-100 tiêu đề "Nghỉ\\tlễ": lời gọi mang tab nguyên văn, không báo lỗi', async ({ page }) => {
    const sent: Record<string, unknown>[] = [];
    const ask = askN(12);
    await mockAdmin(page, { v3: { announce: (request) => (sent.push(request.body), ask(request)) } });
    await page.goto('/admin/announcements');
    await compose(page, 'Nghỉ\tlễ');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(sent[0]!.subject).toBe('Nghỉ\tlễ');
    await expect(page.locator('.announcements-error')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-100') });
    await checkAxe(page, 'SPEC-6-AC-100');
  });

  test('SPEC-6/AC-106 tiếng Anh, server trả câu tiếng Việt: hộp thoại "Send Holiday to 12 aliases?"', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mailalias.prefs', JSON.stringify({ lang: 'en', theme: 'system' })));
    await mockAdmin(page, { v3: { announce: askN(12) } });
    await page.goto('/admin/announcements');
    await page.getByRole('textbox', { name: 'Subject' }).fill('Holiday');
    await page.getByRole('textbox', { name: 'Message' }).fill('Office closed.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('dialog').getByText('Send Holiday to 12 aliases?', { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-106') });
    await checkAxe(page, 'SPEC-6-AC-106');
  });

  test('SPEC-6/AC-113 tải lại ở ?announcement= khi đang gửi: "Đang gửi… Đã gửi S/T" rồi kết quả và nút gửi lại', async ({ page }) => {
    let polls = 0;
    await mockAdmin(page, {
      v3: { announcement: () => ((polls += 1), polls < 3 ? status(5) : status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }])) },
    });
    await page.goto(`/admin/announcements?announcement=${ANNOUNCEMENT_ID}`);
    await expect(page.getByText('Đang gửi… Đã gửi 5/12')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-113-sending') });
    await checkAxe(page, 'SPEC-6-AC-113-sending');
    await expect(page.getByText('Đã gửi 11/12 alias.')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-113') });
    await checkAxe(page, 'SPEC-6-AC-113');
  });

  test('SPEC-6/AC-126 tiếng Việt, tiêu đề "  Nghỉ lễ ": hộp thoại hiện nguyên văn câu server trả', async ({ page }) => {
    await mockAdmin(page, { v3: { announce: () => ({ status: 200, body: { n: 12, prompt: 'Gửi Nghỉ lễ tới 12 alias?' } }) } });
    await page.goto('/admin/announcements');
    await compose(page, '  Nghỉ lễ ');
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
    await expect(page.getByRole('dialog').getByText('Gửi Nghỉ lễ tới 12 alias?', { exact: true })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-6-AC-126') });
    await checkAxe(page, 'SPEC-6-AC-126');
  });
});
