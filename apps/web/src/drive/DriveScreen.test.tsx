import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { DriveScreen, driveStrings } from './DriveScreen';
import { previewStrings } from './PreviewDialog';
import { uploadStrings } from './UploadPanel';

import listFixture from '../../../../fixtures/drive-list.response.json';
import emptyFixture from '../../../../fixtures/drive-list.empty.response.json';
import searchFixture from '../../../../fixtures/drive-search.response.json';
import usageFixture from '../../../../fixtures/drive-usage.response.json';

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const [folderItem, fileItem] = listFixture.body.items;

type Handler = (url: URL) => Response | Promise<Response> | undefined;

describe('DriveScreen', () => {
  const originalTz = process.env.TZ;
  const fetchMock = vi.fn<typeof fetch>();
  const listCalls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test')).filter((url) => url.pathname === '/api/drive/items');
  // Mặc định: fixture danh sách và dung lượng; handler của test trả Response để thay.
  const serve = (handler: Handler = () => undefined) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      const custom = await handler(url);
      if (custom !== undefined) return custom;
      if (url.pathname === '/api/drive/usage') return json(usageFixture.status, usageFixture.body);
      if (url.pathname === '/api/drive/search') return json(searchFixture.status, searchFixture.body);
      return json(listFixture.status, listFixture.body);
    });

  let location = '';
  function LocationProbe() {
    const loc = useLocation();
    location = `${loc.pathname}${loc.search}`;
    return null;
  }
  const open = (path = '/drive') =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <Routes>
          <Route path="/drive" element={<DriveScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  const table = () => screen.getByRole('table');
  const bodyRows = () => within(table()).queryAllByRole('row').slice(1);

  beforeEach(() => {
    process.env.TZ = 'UTC';
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('SPEC-9/AC-24 thanh bên hiện thanh và chữ "3,5 GB of 10 GB used" theo đơn vị nhị phân', async () => {
    serve();
    open();
    const sidebar = screen.getByRole('navigation', { name: driveStrings.sidebar });
    expect(await within(sidebar).findByText('3,5 GB of 10 GB used')).toBeTruthy();
    const bar = within(sidebar).getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('35');
  });

  it('SPEC-9/AC-25 không đọc được dung lượng: thanh bên ghi "Storage usage unavailable", danh sách vẫn hiện', async () => {
    serve((url) => (url.pathname === '/api/drive/usage' ? json(200, { unavailable: true }) : undefined));
    open();
    expect(await screen.findByText('Storage usage unavailable')).toBeTruthy();
    expect(await screen.findByText(folderItem.name)).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('SPEC-9/AC-24 cột menu theo SPEC-5/R-17: nút New có icon + rồi My Drive, Recent, Starred, Trash, thanh dung lượng cuối cột (aria-valuenow 35); icon theo loại tệp', async () => {
    serve();
    const { container } = open();
    const sidebar = screen.getByRole('navigation', { name: driveStrings.sidebar });
    expect(within(sidebar).getAllByRole('link').map((link) => link.textContent)).toEqual(['My Drive', 'Recent', 'Starred', 'Trash']);
    const newBtn = within(sidebar).getByRole('button', { name: 'New' });
    expect(newBtn.compareDocumentPosition(within(sidebar).getByRole('link', { name: 'My Drive' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const bar = await within(sidebar).findByRole('progressbar');
    expect(within(sidebar).getByRole('link', { name: 'Trash' }).compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(newBtn.querySelector('svg.lucide-plus')).not.toBeNull();
    expect(await screen.findByText(folderItem.name)).toBeTruthy();
    expect(container.querySelector(`[data-item-id="${folderItem.id}"] svg.lucide-folder`)).not.toBeNull();
    expect(container.querySelector(`[data-item-id="${fileItem.id}"] svg.lucide-file`)).not.toBeNull();
    expect(bar.getAttribute('aria-valuenow')).toBe('35');
  });

  it('SPEC-5/AC-49 Drive: cột icon Drive đang mở; cột menu New rồi bốn view và thanh dung lượng; ô tìm Drive ở thanh trên; nhấn / thì tiêu điểm vào ô tìm', async () => {
    serve();
    open();
    const rail = screen.getByRole('navigation', { name: driveStrings.apps });
    expect(within(rail).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', null],
      ['Lịch', null],
      ['Drive', 'page'],
    ]);
    const sidebar = screen.getByRole('navigation', { name: driveStrings.sidebar });
    expect(await within(sidebar).findByRole('progressbar')).toBeTruthy();
    const box = screen.getByRole('searchbox', { name: driveStrings.searchLabel });
    expect(box.closest('header.session-bar')).not.toBeNull();
    await screen.findByText(folderItem.name);
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(box);
  });

  // Bề rộng: jsdom không có CSS; AppShell đọc matchMedia('(min-width: 768px)').
  const setWidth = (width: number) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

  it('SPEC-5/AC-122 Drive 375: hàng chọn view My Drive (đang chọn), Recent, Starred, Trash; nút "New" tròn nổi; không ☰, không sidebar; bấm Starred thì Starred đang chọn', async () => {
    setWidth(375);
    serve();
    open();
    const row = screen.getByRole('navigation', { name: driveStrings.sidebar });
    expect(row.classList.contains('view-row')).toBe(true);
    expect(within(row).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['My Drive', 'page'],
      ['Recent', null],
      ['Starred', null],
      ['Trash', null],
    ]);
    const fab = screen.getByRole('button', { name: 'New' });
    expect(fab.classList.contains('floating-action')).toBe(true);
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(document.querySelector('.app-shell-menu')).toBeNull();
    fireEvent.click(within(row).getByRole('link', { name: 'Starred' }));
    await waitFor(() => expect(location).toBe('/drive?view=starred'));
    expect(within(row).getByRole('link', { name: 'Starred' }).getAttribute('aria-current')).toBe('page');
    expect(within(row).getByRole('link', { name: 'My Drive' }).getAttribute('aria-current')).toBeNull();
  });

  it('SPEC-5/AC-122 Drive 375: nút nổi "New" mở menu Thư mục mới / Tải tệp lên', async () => {
    setWidth(375);
    serve();
    open();
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem')).toHaveLength(2);
    fireEvent.click(screen.getByRole('menuitem', { name: uploadStrings.fileUpload }));
    expect(pick).toHaveBeenCalledTimes(1);
    pick.mockRestore();
  });

  it('SPEC-5/AC-137 Drive 375: thanh dung lượng ngay dưới hàng chọn view và trên danh sách, không sidebar', async () => {
    setWidth(375);
    serve();
    open();
    const row = screen.getByRole('navigation', { name: driveStrings.sidebar });
    const bar = await screen.findByRole('progressbar');
    expect(row.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.compareDocumentPosition(await screen.findByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.nextElementSibling?.contains(bar)).toBe(true);
    expect(document.querySelector('.app-shell-menu')).toBeNull();
  });

  it('SPEC-5/AC-147 Drive 375: đang xem trước một tệp thì thanh dưới và nút nổi không hiện; đóng xem trước thì hiện lại', async () => {
    setWidth(375);
    serve();
    open(`/drive?preview=${fileItem.id}`);
    await screen.findByRole('dialog');
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: previewStrings.close }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.querySelector('.app-bottom-nav')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'New' })).toBeTruthy();
  });

  it('SPEC-5/AC-56 Drive 375: icon tìm Drive ở thanh trên mở thanh tìm phủ với ô "Tìm trong Drive"', async () => {
    setWidth(375);
    serve();
    open();
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    expect(screen.getByRole('searchbox', { name: driveStrings.searchLabel })).toBeTruthy();
  });

  it('SPEC-5/AC-155 Drive: 767 là bố cục 375 (thanh dưới, nút New nổi, không sidebar, không ☰); 768 là bố cục 1280 (☰, sidebar, không thanh dưới)', async () => {
    serve();
    setWidth(767);
    const narrow = open();
    expect(document.querySelector('.app-bottom-nav')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'New' }).classList.contains('floating-action')).toBe(true);
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(document.querySelector('.app-shell-menu')).toBeNull();
    narrow.unmount();
    setWidth(768);
    open();
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(screen.getByRole('button', { name: '☰' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New' }).classList.contains('floating-action')).toBe(false);
    expect(document.querySelector('.app-shell-menu')).not.toBeNull();
  });

  it('SPEC-9/AC-25 API dung lượng lỗi cũng ghi "Storage usage unavailable"', async () => {
    serve((url) => (url.pathname === '/api/drive/usage' ? json(502, { code: 'GOOGLE_UNAVAILABLE', message: 'x' }) : undefined));
    open();
    expect(await screen.findByText('Storage usage unavailable')).toBeTruthy();
    expect(await screen.findByText(fileItem.name)).toBeTruthy();
  });

  it('SPEC-9/AC-54 thư mục trống: câu giải thích ngắn của view, không nút, không dòng nào', async () => {
    serve((url) => (url.pathname === '/api/drive/items' ? json(emptyFixture.status, emptyFixture.body) : undefined));
    open('/drive?view=folder&folder=fld_root');
    const message = await screen.findByText(driveStrings.emptyByView.folder);
    expect(within(screen.getByRole('main')).queryByRole('table')).toBeNull();
    expect(within(message.parentElement as HTMLElement).queryByRole('button')).toBeNull();
    expect(screen.queryByText(driveStrings.loadMore)).toBeNull();
  });

  it('SPEC-9/AC-55 đang tải danh sách: hiện các dòng skeleton', async () => {
    serve((url) => (url.pathname === '/api/drive/items' ? new Promise<Response>(() => {}) : undefined));
    open();
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(document.querySelectorAll('[data-skeleton-row]').length).toBeGreaterThan(0);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('SPEC-9/AC-56 tải thêm lỗi khi đã có trang đầu: banner có Thử lại, trang đầu vẫn hiện; Thử lại tải tiếp trang', async () => {
    let failNext = true;
    serve((url) => {
      if (url.pathname !== '/api/drive/items') return undefined;
      if (url.searchParams.get('pageToken') === null) return json(200, { ...listFixture.body, nextPageToken: 'p2' });
      if (failNext) return json(502, { code: 'GOOGLE_UNAVAILABLE', message: 'Lỗi tạm thời. Mã tham chiếu R1.' });
      return json(200, { ...listFixture.body, items: [{ ...fileItem, id: 'fil_p2', name: 'trang-hai.txt' }], nextPageToken: null });
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: driveStrings.loadMore }));
    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText('Lỗi tạm thời. Mã tham chiếu R1.')).toBeTruthy();
    expect(screen.getByText(folderItem.name)).toBeTruthy();
    expect(screen.getByText(fileItem.name)).toBeTruthy();
    failNext = false;
    fireEvent.click(within(banner).getByRole('button', { name: driveStrings.tryAgain }));
    expect(await screen.findByText('trang-hai.txt')).toBeTruthy();
    expect(listCalls().at(-1)?.searchParams.get('pageToken')).toBe('p2');
    expect(bodyRows()).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-9/AC-90 Trash, Recent, Starred trống và tìm không có kết quả: mỗi view một câu báo rỗng riêng, không dòng nào', async () => {
    serve((url) => {
      if (url.pathname === '/api/drive/items') return json(emptyFixture.status, { ...emptyFixture.body, breadcrumb: [] });
      if (url.pathname === '/api/drive/search') return json(200, { ...searchFixture.body, items: [] });
      return undefined;
    });
    const seen = new Set<string>();
    for (const [path, message] of [
      ['/drive?view=trash', driveStrings.emptyByView.trash],
      ['/drive?view=recent', driveStrings.emptyByView.recent],
      ['/drive?view=starred', driveStrings.emptyByView.starred],
      ['/drive?q=khongco', driveStrings.emptySearch],
    ] as const) {
      open(path);
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.queryByRole('table')).toBeNull();
      seen.add(message);
      cleanup();
    }
    expect(seen.size).toBe(4);
    expect(new Set([...seen, driveStrings.emptyByView.folder]).size).toBe(5);
  });

  it('SPEC-9/AC-95 sửa lúc 2026-11-05T17:30:00Z, công ty Asia/Ho_Chi_Minh, thiết bị UTC: Sửa lần cuối hiện 06/11/2026', async () => {
    serve((url) =>
      url.pathname === '/api/drive/items' ? json(200, { ...listFixture.body, items: [{ ...fileItem, modifiedAt: '2026-11-05T17:30:00Z' }] }) : undefined,
    );
    open();
    const row = (await screen.findByText(fileItem.name)).closest('tr') as HTMLElement;
    expect(within(row).getByText('06/11/2026')).toBeTruthy();
  });

  it('SPEC-9/AC-10 cột Chủ sở hữu ghi "tôi", Sửa lần cuối chỉ có ngày', async () => {
    serve();
    open();
    const row = (await screen.findByText(fileItem.name)).closest('tr') as HTMLElement;
    expect(within(row).getByText('tôi')).toBeTruthy();
    expect(within(row).getByText('05/11/2026')).toBeTruthy();
    expect(row.textContent).not.toMatch(/\d{2}:\d{2}/);
  });

  it('SPEC-9/AC-50 cột sao, tên kèm biểu tượng và huy hiệu chia sẻ, chủ, sửa lần cuối, cỡ; thứ tự của máy chủ giữ nguyên; bấm cột sắp và bấm lần hai đảo', async () => {
    serve();
    open();
    await screen.findByText(folderItem.name);
    const headers = within(table()).getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual([driveStrings.columns.star, driveStrings.columns.name, driveStrings.columns.owner, driveStrings.columns.modified, driveStrings.columns.size]);
    const [first, second] = bodyRows();
    expect(within(first).getByText(folderItem.name)).toBeTruthy();
    expect(within(second).getByText(fileItem.name)).toBeTruthy();
    expect(within(second).getByText(driveStrings.shared)).toBeTruthy();
    expect(within(first).queryByText(driveStrings.shared)).toBeNull();
    expect(within(second).getByLabelText(driveStrings.starred)).toBeTruthy();
    expect(within(first).getByLabelText(driveStrings.kind.folder)).toBeTruthy();
    expect(within(second).getByText('200 KB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: driveStrings.columns.size }));
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('sort')).toBe('size'));
    expect(listCalls().at(-1)?.searchParams.get('order')).toBe('asc');
    await screen.findByText(folderItem.name);
    fireEvent.click(screen.getByRole('button', { name: driveStrings.columns.size }));
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('order')).toBe('desc'));
    expect(listCalls().at(-1)?.searchParams.get('sort')).toBe('size');
  });

  const crumbs = (names: string[]) => names.map((name, index) => ({ id: index === 0 ? 'fld_root' : `fld_${index}`, name }));
  const withPath = (names: string[]) => (url: URL) =>
    url.pathname === '/api/drive/items' ? json(200, { ...listFixture.body, breadcrumb: crumbs(names) }) : undefined;

  it('SPEC-9/AC-89 đường dẫn 4 cấp hiện đủ; 5 cấp thu phần giữa thành dấu ba chấm', async () => {
    serve(withPath(['My Drive', 'A', 'B', 'C']));
    open('/drive?folder=fld_3');
    const nav = await screen.findByRole('navigation', { name: driveStrings.breadcrumb });
    await within(nav).findByText('C');
    expect(within(nav).getByText('A')).toBeTruthy();
    expect(within(nav).getByText('B')).toBeTruthy();
    expect(within(nav).queryByText('…')).toBeNull();
    cleanup();

    serve(withPath(['My Drive', 'A', 'B', 'C', 'D']));
    open('/drive?folder=fld_4');
    const deeper = await screen.findByRole('navigation', { name: driveStrings.breadcrumb });
    await within(deeper).findByText('D');
    expect(within(deeper).getByText('…')).toBeTruthy();
    expect(within(deeper).queryByText('B')).toBeNull();
  });

  it('SPEC-9/AC-53 thư mục cấp 6: breadcrumb bắt đầu My Drive, cuối là thư mục hiện tại, phần giữa thành dấu ba chấm có tooltip mọi thư mục; bấm từng phần mở thư mục đó', async () => {
    serve(withPath(['My Drive', 'A', 'B', 'C', 'D', 'E']));
    open('/drive?folder=fld_5');
    const nav = await screen.findByRole('navigation', { name: driveStrings.breadcrumb });
    await within(nav).findByText('E');
    const parts = within(nav).getAllByRole('listitem').map((li) => li.textContent);
    expect(parts[0]).toBe('My Drive');
    expect(parts.at(-1)).toBe('E');
    const ellipsis = within(nav).getByRole('button', { name: '…' });
    expect(ellipsis.getAttribute('title')).toBe('My Drive / A / B / C / D / E');
    fireEvent.click(ellipsis);
    fireEvent.click(within(nav).getByRole('link', { name: 'C' }));
    await waitFor(() => expect(location).toBe('/drive?view=folder&folder=fld_3'));
    const reloaded = await screen.findByRole('navigation', { name: driveStrings.breadcrumb });
    fireEvent.click(within(reloaded).getByRole('link', { name: 'My Drive' }));
    await waitFor(() => expect(location).toBe('/drive?view=folder&folder=fld_root'));
  });

  it('SPEC-9/AC-76 ô tìm gọi API tìm và kết quả kèm vị trí; URL giữ ?q=', async () => {
    serve();
    open();
    await screen.findByText(folderItem.name);
    fireEvent.change(screen.getByRole('searchbox', { name: driveStrings.searchLabel }), { target: { value: 'q3' } });
    fireEvent.submit(screen.getByRole('search'));
    const row = (await screen.findByText('My Drive / Báo cáo')).closest('tr') as HTMLElement;
    expect(within(row).getByText('bao-cao-q3.pdf')).toBeTruthy();
    expect(location).toBe('/drive?q=q3');
    const searches = fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test')).filter((url) => url.pathname === '/api/drive/search');
    expect(searches.at(-1)?.searchParams.get('q')).toBe('q3');
  });

  it('thanh bên đổi view qua URL ?view=', async () => {
    serve();
    open();
    await screen.findByText(folderItem.name);
    fireEvent.click(screen.getByRole('link', { name: driveStrings.views.trash }));
    await waitFor(() => expect(listCalls().at(-1)?.searchParams.get('view')).toBe('trash'));
    expect(location).toBe('/drive?view=trash');
  });

  it('lỗi tải trang đầu: banner có Thử lại, câu ở details.message', async () => {
    let fail = true;
    serve((url) => (url.pathname === '/api/drive/items' && fail ? json(502, { code: 'GOOGLE_UNAVAILABLE', message: 'chung', details: { message: 'Google Drive đang lỗi.' } }) : undefined));
    open();
    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText('Google Drive đang lỗi.')).toBeTruthy();
    fail = false;
    fireEvent.click(within(banner).getByRole('button', { name: driveStrings.tryAgain }));
    expect(await screen.findByText(folderItem.name)).toBeTruthy();
  });

  it('thư mục không còn (404): báo và quay về My Drive', async () => {
    serve((url) => (url.pathname === '/api/drive/items' && url.searchParams.get('folder') === 'fld_gone' ? json(404, { code: 'NOT_FOUND', message: 'x' }) : undefined));
    open('/drive?view=folder&folder=fld_gone');
    expect(await screen.findByText(driveStrings.folderGone)).toBeTruthy();
    await waitFor(() => expect(location).toBe('/drive?view=folder'));
    expect(await screen.findByText(folderItem.name)).toBeTruthy();
  });
});
