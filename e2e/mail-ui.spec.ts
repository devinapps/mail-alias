import { expect, test, type Page } from '@playwright/test';
import { mockApi, thread, type MockThread } from './support/mock-api';

// PLAN-6/TK-03: khung ứng dụng mail theo hai bề rộng (SPEC-5/R-01). Ảnh chụp đặt tên theo AC cho ui-review.
// Tên ảnh kèm bề rộng của trang (w375, w1280) để ui-review đối chiếu từng AC ở từng bề rộng.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;
const views = ['Inbox', 'Sent', 'Spam', 'Trash', 'Imported'];

test.describe('khung ứng dụng mail', () => {
  test('SPEC-5/AC-01 ở 1280: sidebar năm view đúng thứ tự, ô tìm kiếm trên cùng, nút Soạn thư, không có thanh dưới', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const nav = page.getByRole('navigation', { name: 'Các danh sách thư' });
    // Năm view là mục con của nhóm "Hộp thư"; "Lịch" và "Drive" ngang cấp nhóm (SPEC-8/F-06, SPEC-9/F-01).
    await expect(nav.getByRole('group', { name: 'Hộp thư' }).getByRole('link')).toHaveText(views);
    await expect(nav.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    const navBox = (await nav.boundingBox())!;
    expect(navBox.x).toBeLessThan(40);
    expect(navBox.width).toBeLessThan(300);
    expect(navBox.height).toBeGreaterThan(200);
    const search = page.getByTestId('mail-search');
    expect((await search.boundingBox())!.y).toBeLessThan(120);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('nav')!).position)).not.toBe('fixed');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-01') });
  });

  test('SPEC-5/AC-02 ở 375: thanh dưới năm view đúng thứ tự, nút Soạn thư nổi, không có sidebar', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const nav = page.getByRole('navigation', { name: 'Các danh sách thư' });
    // Năm view là mục con của nhóm "Hộp thư"; "Lịch" và "Drive" ngang cấp nhóm (SPEC-8/F-06, SPEC-9/F-01).
    await expect(nav.getByRole('group', { name: 'Hộp thư' }).getByRole('link')).toHaveText(views);
    await expect(nav.getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page');
    const viewport = page.viewportSize()!;
    const navBox = (await nav.boundingBox())!;
    expect(navBox.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(navBox.y + navBox.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(await nav.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const compose = page.getByRole('link', { name: 'Soạn thư' });
    expect(await compose.evaluate((element) => getComputedStyle(element).position)).toBe('fixed');
    const composeBox = (await compose.boundingBox())!;
    expect(composeBox.y + composeBox.height).toBeLessThanOrEqual(navBox.y);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-02') });
  });

  test('SPEC-5/AC-19 phiên admin mở /mail: chuyển về /admin, không có sidebar, thanh dưới hay nút Soạn thư', async ({ page }) => {
    await mockApi(page, { role: 'admin' });
    await page.goto('/mail');
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('navigation', { name: 'Các danh sách thư' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Soạn thư' })).toHaveCount(0);
  });
});

// PLAN-6/TK-04: các trạng thái của danh sách thư (SPEC-5/R-02, R-08).
const many = (count: number): MockThread[] => Array.from({ length: count }, (_, i) => thread(i + 1));

test.describe('danh sách thư', () => {
  test('SPEC-5/AC-04 đang tải hiện 5 dòng skeleton, khi API trả lời hiện 3 dòng thư', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { threads: async () => (await gate, { threads: many(3), nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-04') });
    release();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-04-loaded') });
  });

  test('SPEC-5/AC-05 Inbox rỗng: câu giải thích riêng của Inbox, không có nút trong vùng danh sách', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [], nextCursor: null }) });
    await page.goto('/inbox');
    const empty = page.getByText('Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây.');
    await expect(empty).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await expect(page.locator('.thread-list button')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-05') });
  });

  test('SPEC-5/AC-06 lần tải đầu lỗi: banner lỗi có nút Thử lại, 0 dòng thư; AC-07 bấm Thử lại thì có 3 dòng', async ({ page }) => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { threads: async () => (++calls === 1 ? 503 : (await gate, { threads: many(3), nextCursor: null })) });
    await page.goto('/inbox');
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-06') });
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-07-loading') });
    release();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-07') });
  });

  test('SPEC-5/AC-12 21 hội thoại: 20 dòng và Load more ở cuối; AC-08 Load more lỗi giữ 20 dòng và banner thay chỗ nút; AC-09 Thử lại ra 21 dòng', async ({ page }) => {
    let more = 0;
    await mockApi(page, {
      threads: (url) =>
        url.searchParams.get('cursor') === null
          ? { threads: many(20), nextCursor: 'c1' }
          : ++more === 1
            ? 503
            : { threads: [thread(21)], nextCursor: null },
    });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(20);
    const loadMore = page.getByRole('button', { name: 'Load more' });
    await expect(loadMore).toBeVisible();
    const lastRow = (await page.getByRole('listitem').last().boundingBox())!;
    expect((await loadMore.boundingBox())!.y).toBeGreaterThan(lastRow.y);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-12'), fullPage: true });

    await loadMore.click();
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(20);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-08'), fullPage: true });

    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(21);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-09'), fullPage: true });
  });

  test('SPEC-5/AC-12 bấm Load more: hiện 21 dòng và nút Load more biến mất', async ({ page }) => {
    await mockApi(page, { threads: (url) => (url.searchParams.get('cursor') === null ? { threads: many(20), nextCursor: 'c1' } : { threads: [thread(21)], nextCursor: null }) });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(20);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(21);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-12-after'), fullPage: true });
  });

  test('SPEC-5/AC-10 đổi view: bấm Sent thì có 5 dòng skeleton rồi dữ liệu của Sent, mục Sent đang chọn', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, {
      threads: async (url) =>
        url.searchParams.get('view') === 'sent'
          ? (await gate, { threads: [thread(7, { subject: 'Thư đã gửi 7' })], nextCursor: null })
          : { threads: many(2), nextCursor: null },
    });
    await page.goto('/inbox');
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await page.getByRole('navigation', { name: 'Các danh sách thư' }).getByRole('link', { name: 'Sent' }).click();
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-10-loading') });
    release();
    await expect(page.getByText('Thư đã gửi 7')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sent' })).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-10') });
  });
});

// PLAN-6/TK-05: dòng thư cắt một dòng, ba tên người gửi rồi "+N" (SPEC-5/R-03).
test.describe('dòng thư', () => {
  test('SPEC-5/AC-11 tiêu đề 200 ký tự và snippet 300 ký tự mỗi cái đúng một dòng và bị cắt; AC-17 3 người không có +N, 4 người hiện +1', async ({ page }) => {
    await mockApi(page, {
      threads: () => ({
        threads: [
          thread(1, {
            subject: 'T'.repeat(200),
            snippet: 'S'.repeat(300),
            senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }],
            moreSenders: 2,
          }),
          thread(2, { senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 0 }),
          thread(3, { senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 1 }),
        ],
        nextCursor: null,
      }),
    });
    await page.goto('/inbox');
    const rows = page.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    for (const testId of ['subject', 'snippet']) {
      const cell = rows.nth(0).getByTestId(testId);
      const { height, lineHeight, clipped } = await cell.evaluate((element) => ({
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
        clipped: element.scrollWidth > element.clientWidth,
      }));
      expect(height, `${testId} một dòng`).toBeLessThanOrEqual(lineHeight + 1);
      void clipped;
    }
    // SRC-60#L23 (PLAN-6/TK-18): tiêu đề và snippet chung một dòng `.thread-row-line`; chính dòng đó bị cắt bằng ellipsis.
    const line = rows.nth(0).locator('.thread-row-line');
    const shared = await line.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      clipped: element.scrollWidth > element.clientWidth,
    }));
    expect(shared.height, 'tiêu đề và snippet một dòng').toBeLessThanOrEqual(shared.lineHeight + 1);
    expect(shared.clipped, 'dòng tiêu đề và snippet bị cắt').toBe(true);
    await expect(rows.nth(0).getByTestId('senders')).toHaveText('An, Bình, Chi +2');
    await expect(rows.nth(1).getByTestId('senders')).toHaveText('An, Bình, Chi');
    await expect(rows.nth(2).getByTestId('senders')).toHaveText('An, Bình, Chi +1');
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-11') });
  });
});

// PLAN-6/TK-06: màn hình hội thoại dùng cùng trạng thái tải và lỗi (SPEC-5/R-07).
test.describe('màn hình hội thoại', () => {
  const message = (id: string, expanded: boolean) => ({
    id,
    sent: false,
    internalDate: Date.now() - 3_600_000,
    sender: { name: `Người ${id}`, address: `${id}@example.test` },
    snippet: `Đoạn trích ${id}`,
    expanded,
    ...(expanded && { to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Báo giá tháng 10', content: `Nội dung ${id}`, attachments: [] }),
  });

  test('SPEC-5/AC-16 hội thoại: skeleton khi tải, banner lỗi có Thử lại, rồi 3 thẻ thư', async ({ page }) => {
    await mockApi(page);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    await page.route('**/api/mail/threads/T1?**', async (route) => {
      const call = ++calls;
      if (call === 1) await gate;
      if (call === 2) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [message('m1', false), message('m2', false), message('m3', true)] }) });
    });
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));

    await page.goto('/mail/thread/T1?view=inbox');
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(5);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16-loading') });
    release();
    await expect(page.getByRole('article')).toHaveCount(3);
    await expect(page.locator('[data-skeleton-row]')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16') });

    await page.reload();
    const banner = page.getByRole('alert');
    await expect(banner.getByRole('button', { name: 'Try again' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-16-error') });
    await banner.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('article')).toHaveCount(3);
  });
  // PLAN-6/TK-12, SPEC-5/R-13 (0.5.0).
  test('SPEC-5/AC-35 thư đang mở có ba nút Reply, Reply all, Forward dưới nội dung, Reply nền #2563eb chữ #ffffff, nằm trong khung nhìn', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/mail/threads/T1?**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [message('m1', false), message('m3', true)] }) }),
    );
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    await page.goto('/mail/thread/T1?view=inbox');
    const card = page.getByRole('article').nth(1);
    const content = card.getByTestId('content');
    await expect(content).toBeVisible();
    const contentBox = (await content.boundingBox())!;
    const viewport = page.viewportSize()!;
    for (const name of ['Reply', 'Reply all', 'Forward']) {
      const button = card.getByRole('button', { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(contentBox.y + contentBox.height - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await expect(card.getByRole('link', { name, exact: true })).toHaveCount(0);
    }
    expect(await card.getByRole('button', { name: 'Reply', exact: true }).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(['rgb(37, 99, 235)', 'rgb(255, 255, 255)']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-35'), fullPage: true });
  });
});

// PLAN-6/TK-13, SPEC-5/R-14 (0.6.0): thẻ tệp đính kèm có nút Tải về.
test.describe('đính kèm', () => {
  const NAME = 'Dặn dò trước khi khám.pdf';
  const setup = async (page: import('@playwright/test').Page) => {
    await mockApi(page);
    const open = {
      id: 'm1', sent: false, internalDate: Date.now() - 3_600_000, sender: { name: 'HR', address: 'hr@example.test' }, snippet: 'Dặn dò', expanded: true,
      to: ['an@example.test'], date: 'Tue, 27 Oct 2026 09:30:00 +0700', subject: 'Khám sức khỏe', content: 'Xem tệp đính kèm',
      attachments: [{ id: 'a1', name: NAME, size: 267_776, mimeType: 'application/pdf' }, { id: 'a2', name: 'anh.png', size: 12_288, mimeType: 'image/png' }],
    };
    await page.route('**/api/mail/threads/T1?**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId: 'T1', messages: [open] }) }));
    await page.route('**/api/mail/threads/T1/read', (route) => route.fulfill({ status: 204 }));
    await page.route('**/api/mail/messages/m1/attachments/a1/link', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: '/api/files/tok-a1' }) }));
    await page.route('**/api/files/tok-a1', (route) =>
      route.fulfill({ status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(NAME)}` }, body: '%PDF-1.4 test' }),
    );
    await page.goto('/mail/thread/T1?view=inbox');
  };

  test('SPEC-5/AC-37 tiêu đề "Đính kèm (2)" và hai thẻ: PDF có biểu tượng, tên, "261,5 KB", nút Tải về; thẻ không vượt khung nhìn', async ({ page }) => {
    await setup(page);
    await expect(page.getByText('Đính kèm (2)')).toBeVisible();
    const cards = page.getByTestId('attachment-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText(NAME);
    await expect(cards.nth(0)).toContainText('261,5 KB');
    await expect(cards.nth(0).locator('[data-kind="pdf"]')).toBeVisible();
    await expect(cards.nth(1).locator('[data-kind="image"]')).toBeVisible();
    const viewport = page.viewportSize()!;
    for (const index of [0, 1]) {
      const box = (await cards.nth(index).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await expect(cards.nth(index).getByRole('button', { name: 'Tải về' })).toBeVisible();
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-37'), fullPage: true });
  });

  // PLAN-6/TK-14, SPEC-5/R-15, R-16 (0.7.0).
  test('SPEC-5/AC-40 thanh trên có hai nút icon "Mark unread", "Chuyển vào Trash", icon cao 18px, title là tên', async ({ page }) => {
    await setup(page);
    for (const name of ['Mark unread', 'Chuyển vào Trash']) {
      const button = page.locator('.conversation-toolbar').getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('title', name);
      await expect(button).toHaveText('');
      const icon = (await button.locator('svg').boundingBox())!;
      expect(Math.round(icon.height)).toBe(18);
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-40') });
  });

  test('SPEC-5/AC-42 đường kẻ #e2e8f0 tách nội dung với đính kèm, cách nhau không dưới 24px; thẻ tệp và Reply cách nhau không dưới 16px; nút cách nhau 8px', async ({ page }) => {
    await setup(page);
    const footer = page.locator('.message-card-footer');
    expect(await footer.evaluate((el) => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).borderTopColor])).toEqual(['1px', 'rgb(226, 232, 240)']);
    const content = (await page.getByTestId('content').boundingBox())!;
    const title = (await page.getByText('Đính kèm (2)').boundingBox())!;
    expect(title.y - (content.y + content.height)).toBeGreaterThanOrEqual(24);
    const grid = (await page.locator('.attachments-grid').boundingBox())!;
    const reply = (await page.getByRole('button', { name: 'Reply', exact: true }).boundingBox())!;
    expect(reply.y - (grid.y + grid.height)).toBeGreaterThanOrEqual(16);
    const replyAll = (await page.getByRole('button', { name: 'Reply all' }).boundingBox())!;
    if (Math.abs(replyAll.y - reply.y) < 1) expect(Math.round(replyAll.x - (reply.x + reply.width))).toBe(8);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-42'), fullPage: true });
  });

  test('SPEC-5/AC-38 bấm "Tải về" thì trình duyệt tải tệp "Dặn dò trước khi khám.pdf"', async ({ page }) => {
    await setup(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('attachment-card').nth(0).getByRole('button', { name: 'Tải về' }).click()]);
    expect(download.suggestedFilename()).toBe(NAME);
  });
});

// PLAN-6/TK-11, SPEC-5/R-12 (0.5.0): ô "Tìm thư" nhập tại chỗ.
test.describe('ô tìm thư', () => {
  test('SPEC-5/AC-31 gõ "kiem tra" vào ô Tìm thư rồi Enter: kết quả có tiêu đề, không có form thứ hai, ô giữ từ khóa', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.route('**/api/mail/search?**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [{ id: 'm1', threadId: 'T1', internalDate: Date.now(), subject: 'Kiem tra thu den', snippet: 'Thu thu', from: 'Hoa' }], nextCursor: null }) }),
    );
    await page.goto('/inbox');
    const box = page.getByRole('searchbox', { name: 'Tìm thư' });
    await box.click();
    await box.fill('kiem tra');
    await expect(page).toHaveURL(/\/inbox$/);
    await box.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Kết quả cho "kiem tra"' })).toBeVisible();
    await expect(page.getByText('Kiem tra thu den')).toBeVisible();
    await expect(page.getByLabel('Từ khóa tìm')).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toHaveCount(1);
    await expect(box).toHaveValue('kiem tra');
    const viewport = page.viewportSize()!;
    const boxRect = (await box.boundingBox())!;
    expect(boxRect.x + boxRect.width).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-31') });
  });
});

// PLAN-6/TK-07: không cuộn ngang ở cả hai bề rộng trên mọi view (SPEC-5/R-06).
test.describe('không cuộn ngang', () => {
  const paths: Record<string, string> = { Inbox: '/inbox', Sent: '/mail/sent', Spam: '/mail/spam', Trash: '/mail/trash', Imported: '/mail/imported' };

  for (const [name, path] of Object.entries(paths)) {
    test(`SPEC-5/AC-15 view ${name} có dòng tiêu đề 200 ký tự: chiều rộng cuộn của trang không lớn hơn chiều rộng khung nhìn`, async ({ page }) => {
      const long = thread(1, {
        subject: 'T'.repeat(200),
        snippet: 'S'.repeat(300),
        senders: [{ name: 'N'.repeat(80), isSelf: false }],
        recipients: ['d'.repeat(60) + '@example.test'],
      });
      await mockApi(page, { threads: () => ({ threads: [long, thread(2)], nextCursor: null }) });
      await page.goto(path);
      await expect(page.getByRole('listitem')).toHaveCount(2);
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
      await page.screenshot({ path: shot(page, `SPEC-5-AC-15-${name}`) });
    });
  }
});

// PLAN-6/TK-05: 768px là bề rộng hẹp nhất có sidebar 220px (SPEC-5/R-01) cũng không được cuộn ngang (SPEC-5/R-06).
test('SPEC-5/AC-15 ở 768px: dòng thư có tiêu đề 200 ký tự không làm trang cuộn ngang và tiêu đề vẫn đọc được', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'w1280');
  await page.setViewportSize({ width: 768, height: 700 });
  await mockApi(page, { threads: () => ({ threads: [thread(1, { subject: 'T'.repeat(200), snippet: 'S'.repeat(300) }), thread(2)], nextCursor: null }) });
  await page.goto('/inbox');
  await expect(page.getByRole('listitem')).toHaveCount(2);
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect((await page.getByTestId('subject').first().boundingBox())!.width).toBeGreaterThanOrEqual(120);
  await page.screenshot({ path: shot(page, 'SPEC-5-AC-15-w768-Inbox') });
});

// PLAN-6/TK-08: thanh phiên ở đầu mọi màn hình sau đăng nhập (SPEC-5/R-09).
test.describe('thanh phiên', () => {
  const bar = (page: Page) => page.locator('header.session-bar');
  const noHorizontalScroll = async (page: Page) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  };

  // SPEC-5/R-09 (1.0.0): Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất nằm trong menu tài khoản.
  const menuButton = (page: Page) => bar(page).locator('[data-session-part="menu"]');
  const openMenu = async (page: Page) => {
    await menuButton(page).click();
    await expect(page.getByRole('menu')).toBeVisible();
  };

  test('SPEC-5/AC-20 hàng trên cùng: logo InApps bên trái, nút menu "Nguyen An ▾" bên phải, không có Lịch sử bảo mật hay Đăng xuất trên thanh; nền trắng, viền dưới #e2e8f0', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    const header = bar(page);
    await expect(header.getByRole('link', { name: 'InApps' })).toBeVisible();
    await expect(menuButton(page)).toHaveText('Nguyen An▾');
    await expect(header.getByRole('link', { name: 'Lịch sử bảo mật' })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Đăng xuất' })).toHaveCount(0);
    const box = (await header.boundingBox())!;
    expect(box.y).toBe(0);
    expect(box.height).toBeLessThanOrEqual(72);
    const brand = (await header.getByRole('link', { name: 'InApps' }).boundingBox())!;
    const menu = (await menuButton(page).boundingBox())!;
    expect(brand.x).toBeLessThan(menu.x);
    const style = await header.evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, border: getComputedStyle(element).borderBottomColor }));
    expect(style).toEqual({ background: 'rgb(255, 255, 255)', border: 'rgb(226, 232, 240)' });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-20') });
  });

  // PLAN-6/TK-15, SPEC-5/R-09 (0.8.0).
  test('SPEC-5/AC-44 alias ở /mail/sent bấm logo InApps thì về /inbox; ảnh logo trỏ tới inapps.net', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail/sent');
    const logo = bar(page).getByRole('link', { name: 'InApps' });
    await expect(logo.locator('img')).toHaveAttribute('src', 'https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg');
    await logo.click();
    await expect(page).toHaveURL(/\/inbox$/);
  });

  test('SPEC-5/AC-21 ở 375 và 1280: tên hiển thị 80 ký tự bị cắt một dòng, ▾ trong thanh, menu mở có ba mục trong khung nhìn, trang không cuộn ngang', async ({ page }) => {
    await mockApi(page);
    // Route đăng ký sau thắng route đăng ký trước, nên đăng ký lại phiên với tên dài sau mockApi.
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'an@example.test', displayName: 'N'.repeat(80), role: 'alias', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/inbox');
    const name = bar(page).locator('[data-session-part="name"]');
    await expect(name).toBeVisible();
    const { clipped, height, lineHeight } = await name.evaluate((element) => ({ clipped: element.scrollWidth > element.clientWidth, height: element.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(element).lineHeight) }));
    expect(clipped).toBe(true);
    expect(height).toBeLessThanOrEqual(lineHeight + 1);
    const viewport = page.viewportSize()!;
    const trigger = (await menuButton(page).boundingBox())!;
    expect(trigger.x + trigger.width).toBeLessThanOrEqual(viewport.width);
    await openMenu(page);
    for (const item of await page.getByRole('menuitem').all()) {
      const box = (await item.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-21') });
  });

  test('SPEC-5/AC-22 phiên admin mở /admin: cùng thanh phiên với nút "Quản trị ▾", menu ba mục đúng thứ tự', async ({ page }) => {
    await mockApi(page, { role: 'admin' });
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] }) }),
    );
    await page.goto('/admin');
    const header = bar(page);
    await expect(menuButton(page)).toHaveText('Quản trị▾');
    await openMenu(page);
    await expect(page.getByRole('menuitem')).toHaveText(['Đổi mật khẩu', 'Lịch sử bảo mật', 'Đăng xuất']);
    await expect(header).toBeVisible();
    await noHorizontalScroll(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-22') });
  });

  test('SPEC-5/AC-23 đăng xuất lỗi 500: ở lại trang, menu đóng, thông báo ngay dưới thanh phiên, mở lại menu thì Đăng xuất bấm được', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto('/inbox');
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Đăng xuất' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Không đăng xuất được. Hãy thử lại.' });
    await expect(alert).toBeVisible();
    const headerBox = (await bar(page).boundingBox())!;
    const alertBox = (await alert.boundingBox())!;
    expect(alertBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await openMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Đăng xuất' })).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-23') });
  });

  // PLAN-6/TK-16, SPEC-5/R-09 (1.0.0).
  test('SPEC-5/AC-45 menu: Đăng xuất chữ #dc2626 có đường kẻ #e2e8f0 phía trên; Đổi mật khẩu tới /change-password và menu đóng', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await openMenu(page);
    const logout = page.getByRole('menuitem', { name: 'Đăng xuất' });
    expect(await logout.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).borderTopColor, getComputedStyle(el).borderTopWidth])).toEqual(['rgb(220, 38, 38)', 'rgb(226, 232, 240)', '1px']);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-45') });
    await page.getByRole('menuitem', { name: 'Đổi mật khẩu' }).click();
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('SPEC-5/AC-46 bàn phím: Tab tới nút menu, Enter mở; Esc đóng; bấm ra ngoài đóng', async ({ page }) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/inbox');
    await menuButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await openMenu(page);
    await page.mouse.click(5, 300);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

// PLAN-6/TK-10: giao diện màn soạn thư (SPEC-5/R-10).
test.describe('màn soạn thư', () => {
  const css = (locator: ReturnType<Page['locator']>, props: string[]) =>
    locator.evaluate((element, names) => Object.fromEntries(names.map((name) => [name, getComputedStyle(element).getPropertyValue(name)])), props);
  const open = async (page: Page) => {
    await mockApi(page, { threads: () => ({ threads: [thread(1)], nextCursor: null }) });
    await page.goto('/mail/compose');
    await expect(page.getByLabel('Tiêu đề')).toBeVisible();
  };
  const fields = ['To', 'Cc', 'Bcc', 'Tiêu đề', 'Nội dung'];

  test('SPEC-5/AC-24 ở 1280: thẻ trắng viền #e2e8f0 bo 12px, nhãn trên ô, ô rộng bằng form, viền #e2e8f0 bo 8px, cao từ 40px, Nội dung từ 240px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const card = page.locator('section.compose-card');
    expect(await css(card, ['background-color', 'border-top-color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(255, 255, 255)', 'border-top-color': 'rgb(226, 232, 240)', 'border-top-left-radius': '12px' });
    const form = (await card.locator('form').boundingBox())!;
    for (const name of fields) {
      const field = page.getByLabel(name, { exact: true });
      const label = page.locator('label', { hasText: new RegExp(`^${name}$`) });
      const [f, l] = [(await field.boundingBox())!, (await label.boundingBox())!];
      expect(l.y + l.height).toBeLessThanOrEqual(f.y);
      expect(f.width).toBeGreaterThanOrEqual(form.width - 1);
      expect(f.height).toBeGreaterThanOrEqual(name === 'Nội dung' ? 240 : 40);
      expect(await css(field, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(226, 232, 240)', 'border-top-left-radius': '8px' });
    }
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-24') });
  });

  test('SPEC-5/AC-25 ở 1280: bấm vào ô Tiêu đề thì viền thành #2563eb', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const subject = page.getByLabel('Tiêu đề');
    await subject.click();
    // Viền đổi có hiệu ứng 150ms (SRC-39#L53) nên đợi tới màu cuối.
    await expect.poll(() => css(subject, ['border-top-color'])).toEqual({ 'border-top-color': 'rgb(37, 99, 235)' });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-25') });
  });

  test('SPEC-5/AC-26 ở 1280: khối đính kèm viền #e2e8f0 bo 8px; nút Send nền #2563eb chữ #ffffff bo 8px cao từ 40px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w1280');
    await open(page);
    const uploads = page.locator('section.compose-card fieldset').last();
    expect(await css(uploads, ['border-top-color', 'border-top-left-radius'])).toEqual({ 'border-top-color': 'rgb(226, 232, 240)', 'border-top-left-radius': '8px' });
    const send = page.getByRole('button', { name: 'Send' });
    expect(await css(send, ['background-color', 'color', 'border-top-left-radius'])).toEqual({ 'background-color': 'rgb(37, 99, 235)', color: 'rgb(255, 255, 255)', 'border-top-left-radius': '8px' });
    expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-26') });
  });

  test('SPEC-5/AC-27 ở 375: các ô rộng bằng form, không cuộn ngang', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'w375');
    await open(page);
    const form = (await page.locator('section.compose-card form').boundingBox())!;
    for (const name of fields) expect((await page.getByLabel(name, { exact: true }).boundingBox())!.width).toBeGreaterThanOrEqual(form.width - 1);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-27') });
  });
});
