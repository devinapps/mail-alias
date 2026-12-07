import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockApi } from './support/mock-api';

// PLAN-10/TK-17: e2e cho các luồng SPEC-9/F-01 tới F-06 trên fixture của contract (fixtures/drive-*.json), không có API thật.
// Mặc định tiếng Việt, chế độ sáng.
test.use({ locale: 'vi-VN', colorScheme: 'light' });

type Fixture = { status: number; body: unknown };
const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `drive-${name}.json`), 'utf8')) as Fixture;
const reply = (route: Route, { status, body }: Fixture) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;

const list = fixture('list.response');
const listBody = list.body as { items: { id: string; starred: boolean }[]; breadcrumb: unknown[]; nextPageToken: null };

// Một lượt trả lời cho từng operation; test thay phần cần cho luồng của mình.
interface DriveMock {
  items?: (url: URL) => Fixture;
  calls: Request[];
  answers: Record<string, (request: Request) => Fixture>;
}

async function mockDrive(page: Page, answers: Record<string, (request: Request) => Fixture> = {}, items?: (url: URL) => Fixture): Promise<DriveMock> {
  const mock: DriveMock = { items, calls: [], answers };
  await mockApi(page);
  await page.route('**/api/drive/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    mock.calls.push(request);
    const key = `${request.method()} ${url.pathname}`;
    const own = Object.entries(mock.answers).find(([pattern]) => new RegExp(`^${pattern}$`).test(key));
    if (own) return reply(route, own[1](request));
    if (key === 'GET /api/drive/usage') return reply(route, fixture('usage.response'));
    if (key === 'GET /api/drive/items') return reply(route, mock.items?.(url) ?? list);
    if (key === 'GET /api/drive/search') return reply(route, fixture('search.response'));
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'NOT_MOCKED' }) });
  });
  return mock;
}

const row = (page: Page, name: string) => page.locator('.drive-table tbody tr', { hasText: name });
const openMenu = async (page: Page, name: string) => row(page, name).click({ button: 'right' });
const sentBody = (mock: DriveMock, method: string, path: string) => mock.calls.find((call) => call.method() === method && new URL(call.url()).pathname === path)?.postDataJSON();

test.describe('Drive của alias', () => {
  // Luồng đi qua cột menu của Drive (New, các view) nên chạy ở 1280; khung 375 do SPEC-5 kiểm ở mail-ui.spec.ts.
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'w1280'));

  test('SPEC-9/F-01 duyệt và tìm: danh sách, breadcrumb, dung lượng, sắp theo cột, các view, tìm, lỗi có Thử lại, thư mục mất', async ({ page }) => {
    let failNext = false;
    const mock = await mockDrive(page, {}, (url) => {
      if (url.searchParams.get('folder') === 'fld_gone') return { status: 404, body: { code: 'NOT_FOUND' } };
      if (url.searchParams.get('view') !== 'folder') return fixture('list.empty.response');
      if (failNext) {
        failNext = false;
        return { status: 503, body: { code: 'DRIVE_UNAVAILABLE' } };
      }
      return list;
    });
    await page.goto('/drive');
    // R-17: thư mục trước, breadcrumb từ My Drive; R-09: dung lượng ở thanh bên.
    await expect(page.locator('.drive-table tbody tr')).toHaveCount(2);
    await expect(page.locator('.drive-table tbody tr').first()).toContainText('Báo cáo');
    await expect(page.getByRole('navigation', { name: 'Đường dẫn thư mục' })).toHaveText('My Drive');
    await expect(page.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', '35');
    await expect(page.getByText('3,5 GB of 10 GB used')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-9-F-01') });

    // Sắp theo cột ở máy chủ.
    await page.getByRole('button', { name: 'Name', exact: true }).click();
    await expect(page.locator('th[aria-sort="ascending"]')).toHaveText('Name');
    expect(mock.calls.some((call) => /sort=name&order=asc/.test(call.url()))).toBe(true);

    // R-18: các view; view rỗng có câu giải thích, không nút.
    for (const [view, text] of [
      ['Recent', 'Chưa có tệp nào được sửa gần đây.'],
      ['Starred', 'Bạn chưa gắn sao mục nào.'],
      ['Trash', 'Thùng rác trống.'],
    ]) {
      await page.getByRole('link', { name: view, exact: true }).click();
      await expect(page.getByText(text)).toBeVisible();
      await expect(page.locator('.drive-list').getByRole('button')).toHaveCount(0);
    }

    // R-22: tìm theo tên và nội dung; kết quả có cột vị trí.
    await page.getByRole('searchbox', { name: 'Tìm trong Drive' }).fill('doanhthu');
    await page.getByRole('searchbox', { name: 'Tìm trong Drive' }).press('Enter');
    await expect(page.getByRole('columnheader', { name: 'Location' })).toBeVisible();
    await expect(row(page, 'bao-cao-q3.pdf')).toContainText('My Drive / Báo cáo');

    // Lỗi đọc: banner có Try again; bấm thì tải lại.
    failNext = true;
    await page.goto('/drive?view=folder');
    await expect(page.getByText('Chưa tải được danh sách Drive. Google đang tạm thời gặp lỗi.')).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.drive-table tbody tr')).toHaveCount(2);

    // Đường lỗi: thư mục không còn thì báo và quay về My Drive.
    await page.goto('/drive?view=folder&folder=fld_gone');
    await expect(page.getByText('Thư mục này không còn. Đã quay về My Drive.')).toBeVisible();
    await expect(page).not.toHaveURL(/fld_gone/);
  });

  test('SPEC-9/F-02 tải lên: từ Recent file vào My Drive có tiến độ và Xong; vượt cỡ tối đa bị từ chối với lý do và tóm tắt', async ({ page }) => {
    let tooLarge = false;
    const mock = await mockDrive(page, {
      'POST /api/drive/uploads': () => fixture(tooLarge ? 'upload-open.too-large.response' : 'upload-open.response'),
      'POST /api/drive/uploads/ups_1/complete': () => fixture('upload-complete.response'),
    });
    await page.route('https://www.googleapis.com/upload/drive/v3/**', (route) => route.fulfill({ status: 200, body: '' }));
    await page.goto('/drive?view=recent');
    await page.getByLabel('File upload').setInputFiles({ name: 'hop-dong.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(1024) });
    // R-20: đang ở Recent thì màn hình chuyển My Drive.
    await expect(page).toHaveURL(/view=folder/);
    const panel = page.getByRole('region', { name: 'Tải lên' });
    await expect(panel.getByText('Xong')).toBeVisible();
    expect(sentBody(mock, 'POST', '/api/drive/uploads')).toEqual({ parentId: 'fld_root', name: 'hop-dong.pdf', size: 1024 });
    await page.screenshot({ path: shot(page, 'SPEC-9-F-02') });

    // R-07: vượt cỡ thì từ chối ngay, nêu cỡ tối đa; tóm tắt "N trong M lượt tải lỗi".
    await panel.getByRole('button', { name: 'Đóng' }).click();
    tooLarge = true;
    await page.getByLabel('File upload').setInputFiles({ name: 'lon.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(16) });
    await expect(panel.getByRole('alert')).toHaveText('Tệp lớn hơn cỡ tối đa 256 MB.');
    await expect(panel.getByRole('status')).toHaveText('1 trong 1 lượt tải lỗi');
  });

  test('SPEC-9/F-03 sắp xếp: tạo "Untitled folder", đổi tên hiện tên đã lưu, Drive không áp dụng thì báo riêng, di chuyển vào thư mục', async ({ page }) => {
    let notApplied = false;
    const mock = await mockDrive(page, {
      'POST /api/drive/folders': () => fixture('folder-create.response'),
      'PATCH /api/drive/items/fil_q3': () => fixture(notApplied ? 'item-update.not-applied.response' : 'item-update.response'),
    });
    await page.goto('/drive');
    await page.getByRole('button', { name: 'New' }).click();
    await page.getByRole('menuitem', { name: 'New folder' }).click();
    await expect.poll(() => sentBody(mock, 'POST', '/api/drive/folders')).toEqual({ parentId: 'fld_root', name: 'Untitled folder' });

    // R-06: hiện tên Drive đã lưu (bản đọc lại).
    await openMenu(page, 'bao-cao-q3.pdf');
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    await page.getByRole('textbox', { name: 'Tên mới' }).fill('bao-cao-quy-3.pdf');
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(row(page, 'bao-cao-quy-3.pdf')).toHaveCount(1);
    await page.screenshot({ path: shot(page, 'SPEC-9-F-03') });

    // Drive nhận mà không áp dụng thì báo riêng.
    notApplied = true;
    await openMenu(page, 'bao-cao-quy-3.pdf');
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    await page.getByRole('textbox', { name: 'Tên mới' }).fill('khac.pdf');
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(page.getByText('Drive đã nhận nhưng chưa áp dụng thay đổi.')).toBeVisible();

    // Di chuyển bằng chọn thư mục: mục rời danh sách đang xem.
    notApplied = false;
    await openMenu(page, 'bao-cao-quy-3.pdf');
    await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Move to' });
    await picker.getByRole('button', { name: 'Báo cáo' }).click();
    await picker.getByRole('button', { name: 'Move here' }).click();
    await expect(row(page, 'bao-cao-quy-3.pdf')).toHaveCount(0);
    expect(mock.calls.filter((call) => call.method() === 'PATCH').at(-1)?.postDataJSON()).toEqual({ parentId: 'fld_bc' });
  });

  test('SPEC-9/F-04 tải về và xem trước: xem PDF có tên, cỡ, loại, nút Download; tải về đúng tên; Doc vượt giới hạn export thì nói lý do', async ({ page }) => {
    let tooLarge = false;
    await mockDrive(page, {
      'GET /api/drive/items/fil_q3/preview': () => fixture('preview.response'),
      'POST /api/drive/downloads': () => fixture(tooLarge ? 'download.export-too-large.response' : 'download.response'),
      'GET /api/drive/content/.*': () => ({ status: 200, body: '' }),
    });
    await page.goto('/drive');
    await row(page, 'bao-cao-q3.pdf').dblclick();
    const preview = page.getByRole('dialog', { name: 'bao-cao-q3.pdf' });
    await expect(preview.getByRole('heading', { name: 'bao-cao-q3.pdf' })).toBeVisible();
    await expect(preview.locator('.drive-preview-meta')).toHaveText('200 KB · application/pdf');
    await page.screenshot({ path: shot(page, 'SPEC-9-F-04') });
    const download = page.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download' }).click();
    expect((await download).suggestedFilename()).toBe('bao-cao-q3.pdf');
    await preview.getByRole('button', { name: 'Đóng' }).click();

    tooLarge = true;
    await openMenu(page, 'bao-cao-q3.pdf');
    await page.getByRole('menuitem', { name: 'Download' }).click();
    await expect(page.getByText('Tài liệu quá lớn để tải về; hãy mở trong trình soạn của Google.')).toBeVisible();
  });

  test('SPEC-9/F-05 thùng rác: chuyển vào Trash sau xác nhận có thể khôi phục; trong Trash khôi phục, xóa vĩnh viễn sau cảnh báo không hoàn tác được', async ({ page }) => {
    const trashed = { ...listBody, items: listBody.items.filter((item) => item.id === 'fil_q3'), breadcrumb: [] };
    const mock = await mockDrive(
      page,
      {
        'POST /api/drive/items/trash': () => fixture('trash.response'),
        'POST /api/drive/items/restore': () => fixture('trash.response'),
        'POST /api/drive/items/delete-forever': () => fixture('delete.response'),
      },
      (url) => (url.searchParams.get('view') === 'trash' ? { status: 200, body: trashed } : list),
    );
    await page.goto('/drive');
    await openMenu(page, 'bao-cao-q3.pdf');
    await page.getByRole('menuitem', { name: 'Move to trash' }).click();
    await expect(page.getByRole('dialog')).toContainText('Chuyển 1 mục vào Trash? Có thể khôi phục từ Trash.');
    await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
    await expect(row(page, 'bao-cao-q3.pdf')).toHaveCount(0);

    // R-11: trong Trash không gắn sao, không mở; chỉ Restore và Delete forever.
    await page.getByRole('link', { name: 'Trash', exact: true }).click();
    await expect(row(page, 'bao-cao-q3.pdf')).toHaveCount(1);
    await expect(row(page, 'bao-cao-q3.pdf').getByRole('button')).toHaveCount(0);
    await openMenu(page, 'bao-cao-q3.pdf');
    await expect(page.getByRole('menuitem')).toHaveText(['Restore', 'Delete forever']);
    await page.getByRole('menuitem', { name: 'Restore' }).click();
    await expect(row(page, 'bao-cao-q3.pdf')).toHaveCount(0);

    await page.reload();
    await openMenu(page, 'bao-cao-q3.pdf');
    await page.getByRole('menuitem', { name: 'Delete forever' }).click();
    await expect(page.getByRole('dialog')).toContainText('Xóa vĩnh viễn 1 mục? Việc này không hoàn tác được.');
    await page.screenshot({ path: shot(page, 'SPEC-9-F-05') });
    // R-12: chỉ gọi xóa sau xác nhận.
    expect(sentBody(mock, 'POST', '/api/drive/items/delete-forever')).toBeUndefined();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click();
    await expect(row(page, 'bao-cao-q3.pdf')).toHaveCount(0);
    expect(sentBody(mock, 'POST', '/api/drive/items/delete-forever')).toEqual({ ids: ['fil_q3'] });
  });

  test('SPEC-9/F-06 chia sẻ: thêm khach@example.com quyền Viewer kèm lời nhắn, chủ lưu trữ đứng cuối không có nút gỡ; alias cùng hub bị từ chối có giải thích', async ({ page }) => {
    const shared = fixture('share.response');
    const sharedBody = shared.body as { permissions: { isOwner: boolean }[]; emailSent: boolean };
    let sameHub = false;
    const mock = await mockDrive(page, {
      'GET /api/drive/items/fil_q3/permissions': () => ({ status: 200, body: { ...sharedBody, permissions: sharedBody.permissions.filter((p) => p.isOwner) } }),
      'POST /api/drive/items/fil_q3/permissions': () => (sameHub ? fixture('share.same-hub.response') : shared),
    });
    await page.goto('/drive');
    await openMenu(page, 'bao-cao-q3.pdf');
    await page.getByRole('menuitem', { name: 'Share' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share "bao-cao-q3.pdf"' });
    const people = dialog.getByRole('list', { name: 'Người có quyền' });
    await expect(people.getByRole('listitem')).toHaveCount(1);

    // R-14: alias cùng hub bị từ chối, danh sách giữ nguyên.
    sameHub = true;
    await dialog.getByLabel('Email').fill('b@example.test');
    await dialog.getByRole('button', { name: 'Share' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Không chia sẻ được cho alias cùng hộp thư hub; chưa có gì được chia sẻ.');
    await expect(people.getByRole('listitem')).toHaveCount(1);

    // R-13: vai trò và lời nhắn; danh sách là bản đọc lại, chủ lưu trữ cuối, không có nút gỡ.
    sameHub = false;
    await dialog.getByLabel('Email').fill('khach@example.com');
    await dialog.getByLabel('Vai trò').selectOption({ label: 'Viewer' });
    await dialog.getByLabel('Lời nhắn').fill('Mời xem báo cáo');
    await dialog.getByRole('button', { name: 'Share' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Đã chia sẻ.');
    await expect(people.getByRole('listitem')).toHaveCount(2);
    await expect(people.getByRole('listitem').first()).toContainText('khach@example.com');
    await expect(people.getByRole('listitem').first()).toContainText('Viewer');
    await expect(people.getByRole('listitem').last()).toHaveText('Chủ lưu trữ');
    await expect(people.getByRole('listitem').last().getByRole('button', { name: 'Gỡ quyền' })).toHaveCount(0);
    expect(mock.calls.filter((call) => call.method() === 'POST').at(-1)?.postDataJSON()).toEqual({ email: 'khach@example.com', role: 'reader', note: 'Mời xem báo cáo' });
    await page.screenshot({ path: shot(page, 'SPEC-9-F-06') });
  });
});

// PLAN-6/TK-35, SPEC-5/R-22 (SRC-151#L48): Drive ở 375 trong shell 1.4: hàng chọn view, nút New nổi, thanh dung lượng dưới hàng chọn view.
test.describe('Drive của alias ở 375', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'w375'));
  const noScrollX = async (page: Page) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  };

  test('SPEC-5/AC-122 hàng chọn view dưới thanh trên (My Drive đang chọn, Recent, Starred, Trash), nút "New" tròn nổi góc phải dưới, không ☰; bấm Starred thì Starred đang chọn; AC-137 thanh dung lượng ngay dưới hàng chọn view và trên danh sách', async ({ page }) => {
    await mockDrive(page, {}, (url) => (url.searchParams.get('view') === 'starred' ? fixture('list.empty.response') : list));
    await page.goto('/drive');
    const view = page.getByRole('navigation', { name: 'Drive' });
    await expect(view.getByRole('link')).toHaveText(['My Drive', 'Recent', 'Starred', 'Trash']);
    await expect(view.getByRole('link', { name: 'My Drive' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    const bar = (await page.locator('header.session-bar').boundingBox())!;
    const viewBox = (await view.boundingBox())!;
    expect(viewBox.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(viewBox.y).toBeLessThanOrEqual(bar.y + bar.height + 4);
    const fab = page.getByRole('button', { name: 'New' });
    const fabBox = (await fab.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect([fabBox.width, fabBox.height]).toEqual([56, 56]);
    expect(await fab.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('999px');
    expect(fabBox.x + fabBox.width).toBe(width - 16);
    expect(fabBox.y + fabBox.height).toBe(height - 56 - 16);
    // AC-137: thanh dung lượng ngay dưới hàng chọn view, trên danh sách.
    const usage = page.getByRole('progressbar');
    await expect(usage).toBeVisible();
    const usageBox = (await usage.boundingBox())!;
    expect(usageBox.y).toBeGreaterThanOrEqual(viewBox.y + viewBox.height);
    expect(usageBox.y).toBeLessThan(viewBox.y + viewBox.height + 40);
    await expect(row(page, 'Báo cáo')).toBeVisible();
    expect((await row(page, 'Báo cáo').boundingBox())!.y).toBeGreaterThan(usageBox.y + usageBox.height);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-122') });
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-137') });
    await view.getByRole('link', { name: 'Starred' }).click();
    await expect(page).toHaveURL(/view=starred/);
    await expect(view.getByRole('link', { name: 'Starred' })).toHaveAttribute('aria-current', 'page');
    await expect(view.getByRole('link', { name: 'My Drive' })).not.toHaveAttribute('aria-current', 'page');
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-122-starred') });
  });

  test('SPEC-5/AC-122 nút "New" nổi mở menu Thư mục mới và Tải tệp lên', async ({ page }) => {
    await mockDrive(page);
    await page.goto('/drive');
    await page.getByRole('button', { name: 'New' }).click();
    await expect(page.getByRole('menuitem')).toHaveCount(2);
  });

  test('SPEC-5/AC-147 đang xem trước một tệp: thanh dưới và nút nổi không hiện; đóng thì hiện lại', async ({ page }) => {
    await mockDrive(page, {
      'GET /api/drive/items/fil_q3/preview': () => fixture('preview.response'),
      'GET /api/drive/content/.*': () => ({ status: 200, body: '' }),
    });
    await page.goto('/drive?preview=fil_q3');
    const preview = page.getByRole('dialog', { name: 'bao-cao-q3.pdf' });
    await expect(preview).toBeVisible();
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-147-drive') });
    await preview.getByRole('button', { name: 'Đóng' }).click();
    await expect(page.locator('.app-bottom-nav')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New' })).toBeVisible();
  });
});
