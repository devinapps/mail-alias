import { expect, test, type Page } from '@playwright/test';
import { assertMailPerf, INBOX_P95_LIMIT_MS, OPEN_MESSAGE_P95_LIMIT_MS, REQUIRED_SAMPLES } from '../tools/perf/percentile';

// PLAN-4/TK-21, SPEC-3/AC-118, SPEC-3/N-01, SPEC-3/N-02, DSN-1/DEC-18: đo p95 mở Inbox và mở thư ở staging, 500 lần mỗi loại.
// Chỉ chạy khi có biến môi trường staging, nên `pnpm test:e2e` mặc định bỏ qua. Dữ liệu staging dựng bằng tools/perf/seed-staging-mailbox.ts
// (hub 30 alias, mỗi alias 200 hội thoại, thư 102 400 byte); chạy thật là việc của TK-23.
//   PERF_BASE_URL         địa chỉ web staging
//   PERF_ALIAS_ADDRESS    địa chỉ một alias của hub staging (đã có tài khoản)
//   PERF_ALIAS_PASSWORD   mật khẩu của alias đó
const { PERF_BASE_URL, PERF_ALIAS_ADDRESS, PERF_ALIAS_PASSWORD } = process.env;
const configured = Boolean(PERF_BASE_URL && PERF_ALIAS_ADDRESS && PERF_ALIAS_PASSWORD);

test.use({ ...(PERF_BASE_URL ? { baseURL: PERF_BASE_URL } : {}) });

// Hàng trong danh sách của trang đầu (20 dòng, DSN-1/RZ-51); mở lần lượt từng hàng để không đo lặp một thư.
const PAGE_ROWS = 20;
const INBOX_LINK = 'nav a[href="/inbox"]';
const ROW_LINKS = 'li [data-testid="subject"] a';
// Thư hiện trên trình duyệt khi nội dung của thẻ mở rộng đã tải xong (MessageCard, body ready).
const MESSAGE_CONTENT = '[data-testid="content"]';

// Đo trong trình duyệt, từ lúc gọi click() tới khi phần tử đích xuất hiện trong DOM, để không tính độ trễ của Playwright.
// Luôn bấm từ một màn hình khác loại (danh sách <-> hội thoại) nên không có phần tử cũ nào làm điều kiện dừng đúng quá sớm.
function timeClick(page: Page, input: { click: string; index: number; done: string }): Promise<number> {
  return page.evaluate(
    ({ click, index, done }) =>
      new Promise<number>((resolve, reject) => {
        const target = document.querySelectorAll<HTMLElement>(click)[index];
        if (!target) return reject(new Error(`Không thấy phần tử để bấm: ${click}[${index}]`));
        const finish = (): boolean => {
          if (!document.querySelector(done)) return false;
          resolve(performance.now() - start);
          return true;
        };
        const observer = new MutationObserver(() => finish() && observer.disconnect());
        observer.observe(document.body, { childList: true, subtree: true });
        const start = performance.now();
        target.click();
      }),
    input,
  );
}

test.describe('SPEC-3/AC-118 hiệu năng mail ở staging', () => {
  test.skip(!configured, 'Cần PERF_BASE_URL, PERF_ALIAS_ADDRESS, PERF_ALIAS_PASSWORD (chỉ chạy ở staging)');

  test('SPEC-3/AC-118 p95 mở Inbox ≤ 1,5 s và p95 mở thư ≤ 1 s sau 500 lần mỗi loại', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280', 'Phép đo chỉ chạy ở một bề rộng');
    test.setTimeout(60 * 60_000);

    await page.goto('/inbox');
    await page.getByLabel('Địa chỉ email').fill(PERF_ALIAS_ADDRESS!);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(PERF_ALIAS_PASSWORD!);
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await page.locator(ROW_LINKS).first().waitFor();
    const rows = Math.min(await page.locator(ROW_LINKS).count(), PAGE_ROWS);
    expect(rows, 'Inbox staging phải có hội thoại (dữ liệu từ seed-staging-mailbox)').toBeGreaterThan(0);

    const inboxMs: number[] = [];
    const openMessageMs: number[] = [];
    for (let i = 0; i < REQUIRED_SAMPLES; i += 1) {
      openMessageMs.push(await timeClick(page, { click: ROW_LINKS, index: i % rows, done: MESSAGE_CONTENT }));
      inboxMs.push(await timeClick(page, { click: INBOX_LINK, index: 0, done: ROW_LINKS }));
    }

    await testInfo.attach('mail-perf-samples.json', { body: JSON.stringify({ inboxMs, openMessageMs }), contentType: 'application/json' });
    // Đỏ khi vượt N-01 (1500 ms) hoặc N-02 (1000 ms); không đạt thì hỏi lại owner theo DSN-1/DEC-18.
    const result = assertMailPerf({ inboxMs, openMessageMs });
    console.log(`mail-perf p95: Inbox ${result.inbox.p95} ms (≤ ${INBOX_P95_LIMIT_MS}), mở thư ${result.openMessage.p95} ms (≤ ${OPEN_MESSAGE_P95_LIMIT_MS})`);
  });
});
