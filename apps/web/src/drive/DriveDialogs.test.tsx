import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { DriveScreen } from './DriveScreen';
import { previewStrings } from './PreviewDialog';
import { shareStrings } from './ShareDialog';

import listFixture from '../../../../fixtures/drive-list.response.json';
import usageFixture from '../../../../fixtures/drive-usage.response.json';
import previewFixture from '../../../../fixtures/drive-preview.response.json';
import downloadFixture from '../../../../fixtures/drive-download.response.json';
import exportTooLarge from '../../../../fixtures/drive-download.export-too-large.response.json';
import shareRequest from '../../../../fixtures/drive-share.request.json';
import shareFixture from '../../../../fixtures/drive-share.response.json';
import sameHubFixture from '../../../../fixtures/drive-share.same-hub.response.json';

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const [folderItem, fileItem] = listFixture.body.items;
const [guest, owner] = shareFixture.body.permissions;

describe('Drive: xem trước, tải về, chia sẻ (SPEC-9/F-04, F-06)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  type Handler = (url: URL, init?: RequestInit) => Response | undefined;
  const calls = (path: string) =>
    fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname === path).map(([, init]) => init);
  const serve = (handler: Handler = () => undefined) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      const custom = handler(url, init);
      if (custom !== undefined) return custom;
      if (url.pathname === '/api/drive/usage') return json(usageFixture.status, usageFixture.body);
      return json(listFixture.status, listFixture.body);
    });
  const open = async (path = '/drive') => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/drive" element={<DriveScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('table');
  };
  const rows = () => within(screen.getByRole('table')).queryAllByRole('row').slice(1);
  const preview = (body: Partial<Record<keyof typeof previewFixture.body, unknown>>) => (url: URL) =>
    url.pathname === `/api/drive/items/${fileItem.id}/preview` ? json(previewFixture.status, { ...previewFixture.body, ...body }) : undefined;

  beforeEach(() => {
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('SPEC-9/AC-47 PDF hiện trong trình xem của trình duyệt (<object>, không sandbox vì Chrome chặn), có tên, cỡ, loại và nút Download', async () => {
    serve(preview({}));
    await open(`/drive?preview=${fileItem.id}`);
    const dialog = await screen.findByRole('dialog', { name: previewFixture.body.name });
    expect(within(dialog).getByText('200 KB')).toBeTruthy();
    expect(within(dialog).getByText(previewFixture.body.kind)).toBeTruthy();
    const frame = within(dialog).getByLabelText(previewFixture.body.name);
    expect(frame.tagName).toBe('OBJECT');
    expect(frame.getAttribute('data')).toBe(previewFixture.body.previewUrl);
    expect(frame.getAttribute('type')).toBe('application/pdf');
    expect(within(dialog).getByRole('button', { name: previewStrings.download })).toBeTruthy();
  });

  it('SPEC-9/AC-47 ảnh hiện dạng ảnh; văn bản hiện dạng chữ', async () => {
    serve(preview({ name: 'anh.webp', kind: 'image/webp' }));
    await open(`/drive?preview=${fileItem.id}`);
    const image = await screen.findByRole('img', { name: 'anh.webp' });
    expect(image.getAttribute('src')).toBe(previewFixture.body.previewUrl);
    cleanup();
    serve((url) => (url.pathname === previewFixture.body.previewUrl ? new Response('a,b\n1,2') : preview({ name: 'so-lieu.csv', kind: 'text/csv' })(url)));
    await open(`/drive?preview=${fileItem.id}`);
    expect((await screen.findByText(/a,b/)).tagName).toBe('PRE');
  });

  it('SPEC-9/AC-48 SVG chỉ có Download; TXT chứa thẻ HTML hiện nguyên thẻ dạng chữ', async () => {
    serve(preview({ name: 'x.svg', kind: 'image/svg+xml', previewUrl: null }));
    await open(`/drive?preview=${fileItem.id}`);
    const dialog = await screen.findByRole('dialog', { name: 'x.svg' });
    expect(within(dialog).getByText(previewStrings.noPreview)).toBeTruthy();
    expect(within(dialog).queryByRole('img')).toBeNull();
    expect(dialog.querySelector('iframe')).toBeNull();
    cleanup();
    serve((url) => (url.pathname === previewFixture.body.previewUrl ? new Response('<b>đậm</b>') : preview({ name: 'a.txt', kind: 'text/plain' })(url)));
    await open(`/drive?preview=${fileItem.id}`);
    expect(await screen.findByText('<b>đậm</b>')).toBeTruthy();
  });

  it('SPEC-9/AC-49 loại "IMAGE/PNG; charset=x" nhận ra là ảnh PNG', async () => {
    serve(preview({ name: 'a.png', kind: 'IMAGE/PNG; charset=x' }));
    await open(`/drive?preview=${fileItem.id}`);
    expect(await screen.findByRole('img', { name: 'a.png' })).toBeTruthy();
  });

  it('SPEC-9/AC-45 chọn 3 file và 1 thư mục: menu có Download, một lượt tải gửi đủ 4 id', async () => {
    const items = [folderItem, ...[1, 2, 3].map((n) => ({ ...fileItem, id: `${fileItem.id}_${n}`, name: `${n}-${fileItem.name}` }))];
    const listed = (url: URL) => (url.pathname === '/api/drive/items' ? json(200, { ...listFixture.body, items }) : undefined);
    serve((url) => (url.pathname === '/api/drive/downloads' ? json(downloadFixture.status, { ...downloadFixture.body, name: 'drive.zip' }) : listed(url)));
    await open();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[3], { shiftKey: true });
    fireEvent.contextMenu(rows()[1]);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Download' }));
    await waitFor(() => expect(calls('/api/drive/downloads')).toHaveLength(1));
    expect(JSON.parse(String(calls('/api/drive/downloads')[0]?.body))).toEqual({ ids: items.map((item) => item.id) });
  });

  it('SPEC-9/AC-44 Doc vượt giới hạn export: hiện lý do và đề nghị mở trong trình soạn', async () => {
    serve((url) => (url.pathname === '/api/drive/downloads' ? json(exportTooLarge.status, exportTooLarge.body) : undefined));
    await open();
    fireEvent.contextMenu(rows()[1]);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Download' }));
    expect(await screen.findByText(exportTooLarge.body.details.message)).toBeTruthy();
  });

  const shareHandler =
    (post: () => Response): Handler =>
    (url, init) => {
      if (url.pathname !== `/api/drive/items/${fileItem.id}/permissions`) return undefined;
      return init?.method === 'POST' ? post() : json(200, { permissions: [owner], emailSent: false });
    };
  const openShare = async () => {
    await open();
    fireEvent.contextMenu(rows()[1]);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Share' }));
    return screen.findByRole('dialog', { name: shareStrings.title(fileItem.name) });
  };
  const fill = (dialog: HTMLElement) => {
    fireEvent.change(within(dialog).getByLabelText(shareStrings.email), { target: { value: shareRequest.body.email } });
    fireEvent.change(within(dialog).getByLabelText(shareStrings.role), { target: { value: shareRequest.body.role } });
    fireEvent.change(within(dialog).getByLabelText(shareStrings.note), { target: { value: shareRequest.body.note } });
    fireEvent.click(within(dialog).getByRole('button', { name: shareStrings.submit }));
  };

  it('SPEC-9/AC-34 chia sẻ cho khách quyền Viewer kèm lời nhắn: danh sách đọc lại có khách là Viewer', async () => {
    serve(shareHandler(() => json(shareFixture.status, shareFixture.body)));
    const dialog = await openShare();
    fill(dialog);
    const list = await within(dialog).findByRole('list', { name: shareStrings.people });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    expect(within(list).getAllByRole('listitem')[0].textContent).toContain(`${guest.email}Viewer`);
    const post = calls(`/api/drive/items/${fileItem.id}/permissions`).find((init) => init?.method === 'POST');
    expect(JSON.parse(String(post?.body))).toEqual(shareRequest.body);
    expect(within(dialog).getByText(shareStrings.shared)).toBeTruthy();
  });

  it('SPEC-9/AC-38 cấp quyền được nhưng thư lỗi: báo riêng quyền đã cấp, thư chưa gửi', async () => {
    serve(shareHandler(() => json(shareFixture.status, { ...shareFixture.body, emailSent: false })));
    const dialog = await openShare();
    fill(dialog);
    expect(await within(dialog).findByText(shareStrings.mailNotSent)).toBeTruthy();
  });

  it('SPEC-9/AC-41 chia sẻ cho alias cùng hub: hiện thông báo không có gì được chia sẻ', async () => {
    serve(shareHandler(() => json(sameHubFixture.status, sameHubFixture.body)));
    const dialog = await openShare();
    fill(dialog);
    expect(await within(dialog).findByText(sameHubFixture.body.details.message)).toBeTruthy();
    expect(within(within(dialog).getByRole('list', { name: shareStrings.people })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('SPEC-9/AC-39 chủ lưu trữ ghi rõ, đứng cuối, không có nút gỡ; gỡ khách thì đọc lại không còn khách', async () => {
    serve((url, init) => {
      if (url.pathname === `/api/drive/items/${fileItem.id}/permissions/${guest.id}` && init?.method === 'DELETE') return json(200, { permissions: [owner], emailSent: false });
      if (url.pathname === `/api/drive/items/${fileItem.id}/permissions`) return json(shareFixture.status, shareFixture.body);
      return undefined;
    });
    const dialog = await openShare();
    const list = await within(dialog).findByRole('list', { name: shareStrings.people });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    const [first, last] = within(list).getAllByRole('listitem');
    expect(last.textContent).toContain(shareStrings.owner);
    expect(within(last).queryByRole('button')).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: shareStrings.remove }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(list.textContent).not.toContain(guest.email);
  });
});
