import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { DriveScreen, driveStrings } from './DriveScreen';

import listFixture from '../../../../fixtures/drive-list.response.json';
import usageFixture from '../../../../fixtures/drive-usage.response.json';
import trashFixture from '../../../../fixtures/drive-trash.response.json';
import deleteFixture from '../../../../fixtures/drive-delete.response.json';

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const [folderItem, fileItem] = listFixture.body.items;
const s = driveStrings;

// Dòng thêm cho các AC cần 3 tới 5 mục: chép mục tệp của fixture, chỉ đổi id và tên cho khỏi trùng.
const fileRows = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ ...fileItem, id: `${fileItem.id}_${index + 1}`, name: `${index + 1}-${fileItem.name}`, starred: false }));

describe('Drive: chọn, menu, phím tắt', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const calls = (path: string) =>
    fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname === path).map(([, init]) => init);
  type Handler = (url: URL, init?: RequestInit) => Response | undefined;
  const serve = (items: unknown[] = listFixture.body.items, handler: Handler = () => undefined) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      const custom = handler(url, init);
      if (custom !== undefined) return custom;
      if (url.pathname === '/api/drive/usage') return json(usageFixture.status, usageFixture.body);
      return json(listFixture.status, { ...listFixture.body, items });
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
  const selected = () => rows().filter((row) => row.getAttribute('aria-selected') === 'true');
  const menuItems = () => within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent);

  beforeEach(() => {
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('SPEC-9/AC-60 mục trong Trash không có nút gắn sao; ở My Drive thì có', async () => {
    serve();
    await open('/drive?view=trash');
    for (const row of rows()) expect(within(row).queryByRole('button')).toBeNull();
    cleanup();
    serve();
    await open('/drive');
    expect(within(rows()[0]).getByRole('button', { name: s.star })).toBeTruthy();
  });

  it('SPEC-9/AC-67 chọn thư mục rồi Enter: thư mục mở trong Drive; double-click PDF: mở xem trước', async () => {
    serve();
    await open();
    fireEvent.click(within(rows()[0]).getByText(folderItem.name));
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await waitFor(() => expect(location).toBe(`/drive?view=folder&folder=${folderItem.id}`));
    await screen.findByText(fileItem.name);
    fireEvent.doubleClick(within(rows()[1]).getByText(fileItem.name));
    await waitFor(() => expect(new URLSearchParams(location.split('?')[1]).get('preview')).toBe(fileItem.id));
  });

  it('SPEC-9/AC-68 chọn 3 mục, chuột phải dòng thứ tư chưa chọn: chỉ dòng thứ tư được chọn; menu một mục có Open, Preview, Star, Share, Rename, Move, Download, Move to trash', async () => {
    serve(fileRows(5));
    await open();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    expect(selected()).toHaveLength(3);
    fireEvent.contextMenu(rows()[3]);
    expect(selected()).toEqual([rows()[3]]);
    expect(menuItems()).toEqual(['Open', 'Preview', 'Star', 'Share', 'Rename', 'Move', 'Download', 'Move to trash']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('SPEC-9/AC-69 menu cho 3 mục không có Rename; mục trong Trash chỉ có Restore và Delete forever', async () => {
    serve(fileRows(5));
    await open();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    fireEvent.contextMenu(rows()[1]);
    expect(selected()).toHaveLength(3);
    expect(menuItems()).not.toContain('Rename');
    expect(menuItems()).toEqual(['Star', 'Move', 'Download', 'Move to trash']);
    cleanup();
    serve();
    await open('/drive?view=trash');
    fireEvent.contextMenu(rows()[1]);
    expect(menuItems()).toEqual(['Restore', 'Delete forever']);
  });

  it('SPEC-9/AC-70 bấm dòng 1, Shift-click dòng 3: chọn 3 dòng theo thứ tự màn hình; Ctrl/Cmd-click dòng 2: còn dòng 1 và 3', async () => {
    serve(fileRows(5));
    await open();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    expect(selected()).toEqual([rows()[0], rows()[1], rows()[2]]);
    fireEvent.click(rows()[1], { metaKey: true });
    expect(selected()).toEqual([rows()[0], rows()[2]]);
    fireEvent.click(rows()[1], { ctrlKey: true });
    expect(selected()).toHaveLength(3);
  });

  it('SPEC-9/AC-71 chọn 0, 1, 3 mục: dòng đầu không dời chỗ; với 3 mục thanh chọn ghi "3"', async () => {
    serve(fileRows(5));
    await open();
    const list = screen.getByRole('table').parentElement as HTMLElement;
    const firstRow = rows()[0];
    const before = Array.from(list.children).indexOf(screen.getByRole('table'));
    expect(screen.queryByRole('status', { name: s.selectionBar })).toBeNull();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    const bar = screen.getByRole('status', { name: s.selectionBar });
    expect(bar.textContent).toContain('3');
    // Thanh chọn nằm phủ (DSN-3/RZ-21): không chen trước bảng, không chiếm chỗ trong dòng chảy.
    expect(Array.from(list.children).indexOf(screen.getByRole('table'))).toBe(before);
    expect(bar.style.position).toBe('absolute');
    expect(rows()[0]).toBe(firstRow);
  });

  it('SPEC-9/AC-72 con trỏ trong ô tìm: gõ "n" và Delete không mở menu, không xóa mục; Escape rời ô tìm', async () => {
    serve();
    await open();
    fireEvent.click(rows()[1]);
    const input = screen.getByRole('searchbox', { name: s.searchLabel });
    input.focus();
    fireEvent.keyDown(input, { key: 'n' });
    fireEvent.keyDown(input, { key: 'Delete' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('/api/drive/items/trash')).toHaveLength(0);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });

  it('SPEC-9/AC-73 không chọn mục nào: Delete và Enter không làm gì', async () => {
    serve();
    await open();
    const at = location;
    fireEvent.keyDown(document.body, { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(location).toBe(at);
  });

  it('SPEC-9/AC-74 Cmd-N: app không chặn phím và không mở menu', async () => {
    serve();
    await open();
    const notPrevented = fireEvent.keyDown(document.body, { key: 'n', metaKey: true });
    expect(notPrevented).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('SPEC-9/AC-75 chọn 3 mục, một mục không chuyển được: 2 mục vào Trash; báo "1 trong 3 không chuyển được"', async () => {
    const items = fileRows(3);
    serve(items, (url) =>
      url.pathname === '/api/drive/items/trash'
        ? json(trashFixture.status, { ...trashFixture.body, done: [items[0].id, items[2].id], failed: [{ id: items[1].id, code: 'NOT_FOUND' }] })
        : undefined,
    );
    await open();
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    fireEvent.contextMenu(rows()[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to trash' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: s.confirm.trashAction }));
    expect(await screen.findByText('1 trong 3 không chuyển được')).toBeTruthy();
    expect(JSON.parse(String(calls('/api/drive/items/trash')[0]?.body))).toEqual({ ids: items.map((item) => item.id) });
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining(items[1].name)]);
  });

  it('SPEC-9/AC-86 mục trong Trash, Backspace rồi xác nhận: hỏi xóa vĩnh viễn; sau xác nhận mục mất hẳn', async () => {
    serve(undefined, (url) => (url.pathname === '/api/drive/items/delete-forever' ? json(deleteFixture.status, deleteFixture.body) : undefined));
    await open('/drive?view=trash');
    fireEvent.click(rows()[1]);
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('không hoàn tác được');
    expect(calls('/api/drive/items/delete-forever')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: s.confirm.deleteAction }));
    await waitFor(() => expect(screen.queryByText(fileItem.name)).toBeNull());
    expect(JSON.parse(String(calls('/api/drive/items/delete-forever')[0]?.body))).toEqual({ ids: [fileItem.id] });
    expect(rows()).toHaveLength(1);
  });

  it('SPEC-9/AC-87 mục ở My Drive, Delete: hỏi xác nhận chuyển vào Trash', async () => {
    serve();
    await open();
    fireEvent.click(rows()[1]);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Trash');
    expect(within(dialog).getByRole('button', { name: s.confirm.trashAction })).toBeTruthy();
    expect(calls('/api/drive/items/trash')).toHaveLength(0);
    expect(calls('/api/drive/items/delete-forever')).toHaveLength(0);
  });
});
