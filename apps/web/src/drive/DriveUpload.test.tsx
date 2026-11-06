import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { DriveScreen } from './DriveScreen';
import { uploadStrings } from './UploadPanel';
import { moveStrings } from './MovePicker';

import listFixture from '../../../../fixtures/drive-list.response.json';
import usageFixture from '../../../../fixtures/drive-usage.response.json';
import openRequest from '../../../../fixtures/drive-upload-open.request.json';
import openFixture from '../../../../fixtures/drive-upload-open.response.json';
import tooLargeFixture from '../../../../fixtures/drive-upload-open.too-large.response.json';
import quotaFixture from '../../../../fixtures/drive-upload-open.quota.response.json';
import folderCreateRequest from '../../../../fixtures/drive-folder-create.request.json';
import folderCreateFixture from '../../../../fixtures/drive-folder-create.response.json';
import completeFixture from '../../../../fixtures/drive-upload-complete.response.json';

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const [folderItem, fileItem] = listFixture.body.items;
const rootId = listFixture.body.breadcrumb[0].id;

// PUT tới uploadUrl đi bằng XMLHttpRequest để có tiến độ (DSN-3/RZ-20); bản giả ghi lại URL và báo tiến độ rồi xong.
const puts: { url: string; size: number }[] = [];
class FakeXhr {
  status = 0;
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private url = '';
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send(body: Blob) {
    puts.push({ url: this.url, size: body.size });
    setTimeout(() => {
      this.upload.onprogress?.({ loaded: body.size, total: body.size, lengthComputable: true });
      this.status = 200;
      this.onload?.();
    }, 0);
  }
}

const file = (name: string, size = 4) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });

describe('Drive: tải lên, Move to', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const bodies = (path: string) =>
    fetchMock.mock.calls
      .filter(([input, init]) => new URL(String(input), 'http://web.test').pathname === path && init?.body !== undefined)
      .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
  // Máy chủ giả: các tệp đã xong (API-09) hiện ở thư mục gốc khi tải lại.
  let uploaded: unknown[] = [];
  type Handler = (url: URL, init?: RequestInit) => Response | undefined;
  const serve = (handler: Handler = () => undefined) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      const custom = handler(url, init);
      if (custom !== undefined) return custom;
      if (url.pathname === '/api/drive/usage') return json(usageFixture.status, usageFixture.body);
      if (url.pathname === '/api/drive/uploads') {
        const { name } = JSON.parse(String(init?.body)) as { name: string };
        return json(openFixture.status, { ...openFixture.body, sessionId: `ups_${name}` });
      }
      const done = /^\/api\/drive\/uploads\/(.+)\/complete$/.exec(url.pathname);
      if (done) {
        const name = decodeURIComponent(done[1]).slice('ups_'.length);
        const item = { ...completeFixture.body.item, id: `fil_${name}`, name };
        uploaded.push(item);
        return json(completeFixture.status, { item });
      }
      const listed = url.searchParams.get('view') === 'folder' && (url.searchParams.get('folder') ?? rootId) === rootId;
      return json(listFixture.status, { ...listFixture.body, items: listed ? [...listFixture.body.items, ...uploaded] : listFixture.body.items });
    });

  let location = '';
  function LocationProbe() {
    const loc = useLocation();
    location = `${loc.pathname}${loc.search}`;
    return null;
  }
  const open = async (path = '/drive') => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <Routes>
          <Route path="/drive" element={<DriveScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('table');
  };
  const rows = () => within(screen.getByRole('table')).queryAllByRole('row').slice(1);
  const drop = (files: File[]) => {
    const page = document.querySelector('.drive') as HTMLElement;
    const dataTransfer = { files, types: ['Files'] };
    fireEvent.dragEnter(page, { dataTransfer });
    fireEvent.dragOver(page, { dataTransfer });
    fireEvent.drop(page, { dataTransfer });
  };
  const pick = (files: File[]) => {
    fireEvent.click(screen.getByRole('button', { name: uploadStrings.newButton }));
    fireEvent.click(screen.getByRole('menuitem', { name: uploadStrings.fileUpload }));
    fireEvent.change(screen.getByLabelText(uploadStrings.fileUpload), { target: { files } });
  };

  beforeEach(() => {
    resetCompanyTimezone();
    uploaded = [];
    puts.length = 0;
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });
  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('SPEC-9/AC-62 mở "Move to": chỉ có thư mục của A, bắt đầu ở My Drive; chọn thư mục rồi Move here thì mục chuyển vào đó', async () => {
    serve((url, init) => (init?.method === 'PATCH' ? json(200, { item: { ...fileItem, id: decodeURIComponent(url.pathname.split('/').pop() ?? '') } }) : undefined));
    await open('/drive?view=starred');
    fireEvent.contextMenu(rows()[1]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog', { name: moveStrings.title });
    await within(dialog).findByRole('button', { name: folderItem.name });
    expect(within(dialog).getByText('My Drive')).toBeTruthy();
    // Chỉ thư mục: tệp của danh sách không hiện trong hộp chọn.
    expect(within(dialog).queryByText(fileItem.name)).toBeNull();
    expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual([folderItem.name]);
    const listCall = fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test')).filter((url) => url.pathname === '/api/drive/items').pop();
    expect(listCall?.searchParams.get('view')).toBe('folder');
    expect(listCall?.searchParams.has('folder')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: folderItem.name }));
    fireEvent.click(within(dialog).getByRole('button', { name: moveStrings.confirm }));
    await waitFor(() => expect(bodies(`/api/drive/items/${fileItem.id}`)).toEqual([{ parentId: folderItem.id }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('SPEC-9/AC-65 đang ở Recent, thả 2 file vào trang: màn hình chuyển My Drive; 2 file ở đó', async () => {
    serve();
    await open('/drive?view=recent');
    drop([file('a.pdf'), file('b.pdf')]);
    await waitFor(() => expect(location).toBe('/drive?view=folder'));
    await screen.findByText('a.pdf', { selector: 'td span' });
    await screen.findByText('b.pdf', { selector: 'td span' });
    expect(bodies('/api/drive/uploads').map((body) => body.parentId)).toEqual([rootId, rootId]);
    expect(puts.map((put) => put.url)).toEqual([openFixture.body.uploadUrl, openFixture.body.uploadUrl]);
    expect(screen.getAllByText(uploadStrings.done)).toHaveLength(2);
  });

  it('SPEC-9/AC-66 3 file tải cùng lúc, file thứ 2 đọc lại sai cỡ: file 2 hiện lỗi riêng; tóm tắt "1 trong 3 lượt tải lỗi"', async () => {
    serve((url) => (url.pathname === '/api/drive/uploads/ups_2.pdf/complete' ? json(422, { code: 'SIZE_MISMATCH' }) : undefined));
    await open();
    pick([file('1.pdf'), file('2.pdf'), file('3.pdf')]);
    const panel = await screen.findByRole('region', { name: uploadStrings.title });
    await within(panel).findByText('1 trong 3 lượt tải lỗi');
    const items = within(panel).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining(uploadStrings.done),
      expect.stringContaining(uploadStrings.errors.SIZE_MISMATCH),
      expect.stringContaining(uploadStrings.done),
    ]);
    expect(items[0].textContent).toContain('1.pdf');
    expect(items[1].textContent).toContain('2.pdf');
  });

  it('SPEC-9/AC-18 SPEC-9/AC-21 lượt tải bị từ chối nêu 256 MB, hay cỡ cần, chỗ còn, hạn mức và Trash vẫn tính; không PUT dữ liệu', async () => {
    serve((url, init) => {
      if (url.pathname !== '/api/drive/uploads') return undefined;
      const { name } = JSON.parse(String(init?.body)) as { name: string };
      return name === 'big.pdf' ? json(tooLargeFixture.status, tooLargeFixture.body) : json(quotaFixture.status, quotaFixture.body);
    });
    await open();
    pick([file('big.pdf'), file(openRequest.body.name)]);
    const panel = await screen.findByRole('region', { name: uploadStrings.title });
    await within(panel).findByText('2 trong 2 lượt tải lỗi');
    const [big, full] = within(panel).getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(big).toContain('256 MB');
    expect(full).toContain(uploadStrings.errors.QUOTA_EXCEEDED({ needed: 1048577, left: 1048576, cap: 10737418240 }));
    expect(full).toContain('Trash');
    expect(puts).toHaveLength(0);
  });

  it('SPEC-9/AC-22 không đọc được dung lượng: lượt tải bị từ chối "không kiểm được dung lượng"', async () => {
    serve((url) => (url.pathname === '/api/drive/uploads' ? json(503, { code: 'USAGE_UNAVAILABLE' }) : undefined));
    await open();
    pick([file('x.pdf')]);
    const panel = await screen.findByRole('region', { name: uploadStrings.title });
    await within(panel).findByText(/không kiểm được dung lượng/i);
    expect(puts).toHaveLength(0);
  });

  it('SPEC-9/F-03 phím n mở menu New; New folder tạo "Untitled folder" ở thư mục hiện tại', async () => {
    serve((url) => (url.pathname === '/api/drive/folders' ? json(folderCreateFixture.status, folderCreateFixture.body) : undefined));
    await open();
    fireEvent.keyDown(document.body, { key: 'n' });
    fireEvent.click(screen.getByRole('menuitem', { name: uploadStrings.newFolder }));
    await waitFor(() => expect(bodies('/api/drive/folders')).toEqual([folderCreateRequest.body]));
  });

  it('SPEC-9/F-02 kéo tệp qua trang thì hiện vùng thả', async () => {
    serve();
    await open();
    const page = document.querySelector('.drive') as HTMLElement;
    fireEvent.dragEnter(page, { dataTransfer: { files: [], types: ['Files'] } });
    expect(screen.getByText(uploadStrings.dropHint)).toBeTruthy();
  });
});
