import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const text = strings.admin.hubs;

// PLAN-7/TK-06, SPEC-6/R-09: danh sách hub của trang Hub.
const hub = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `h${n}`,
  address: `hub-${n}@example.test`,
  state: 'enabled',
  retiring: false,
  capacity: 30,
  load_google: 0,
  stored_load: 0,
  unreachable_since: null,
  ...overrides,
});
const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('trang Hub, danh sách (PLAN-7/TK-06)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let hubsResponse: () => Response | Promise<Response> = () => respond(200, { items: [] });

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/hubs') return hubsResponse();
      return respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = () => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin/hubs'] })} />);
  const main = () => document.querySelector('main')!;

  it('SPEC-6/AC-26 API chậm: đúng 5 dòng skeleton rồi 3 hub theo thứ tự hub-1, hub-2, hub-3; skeleton biến mất', async () => {
    let release: (response: Response) => void = () => {};
    hubsResponse = () => new Promise<Response>((resolve) => (release = resolve));
    open();
    await screen.findByRole('heading', { name: text.title });
    expect(main().querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    expect(screen.queryByRole('table')).toBeNull();
    await act(async () => release(respond(200, { items: [hub(1), hub(2), hub(3)] })));
    const table = await screen.findByRole('table', { name: text.title });
    expect(within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual(['hub-1@example.test', 'hub-2@example.test', 'hub-3@example.test']);
    expect(main().querySelectorAll('[data-skeleton-row]')).toHaveLength(0);
  });

  it('SPEC-6/AC-27 0 hub: "Chưa có hub nào." không bảng và không nút Thử lại', async () => {
    hubsResponse = () => respond(200, { items: [] });
    open();
    const message = await screen.findByText(text.empty);
    expect(message.className).toContain('ui-empty');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: text.retry })).toBeNull();
  });

  it('SPEC-6/AC-28 lỗi ở lần tải đầu: banner có nút Thử lại, không bảng; hồi phục thì skeleton rồi 3 hub', async () => {
    hubsResponse = () => respond(500, { code: 'INTERNAL' });
    open();
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-error-banner');
    expect(alert.querySelector('p')!.textContent).toBe(text.failed);
    expect(screen.queryByRole('table')).toBeNull();

    let release: (response: Response) => void = () => {};
    hubsResponse = () => new Promise<Response>((resolve) => (release = resolve));
    await act(async () => {
      fireEvent.click(within(alert).getByRole('button', { name: text.retry }));
    });
    expect(main().querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => release(respond(200, { items: [hub(1), hub(2), hub(3)] })));
    const table = await screen.findByRole('table', { name: text.title });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
  });

  it('SPEC-6/AC-29 bảng ba cột; hub bật "Đang bật" 10/30, hub tắt vẫn có "Đã tắt" 0/30; hàng nào cũng không có nút', async () => {
    hubsResponse = () => respond(200, { items: [hub(1, { load_google: 10, stored_load: 28 }), hub(2, { state: 'disabled' })] });
    open();
    const table = await screen.findByRole('table', { name: text.title });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([text.columns.address, text.columns.state, text.columns.load]);
    const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell'));
    expect(rows.map((cells) => cells.map((cell) => cell.textContent))).toEqual([
      ['hub-1@example.test', text.states.enabled, '10/30'],
      ['hub-2@example.test', text.states.disabled, '0/30'],
    ]);
    expect(rows[0]![1]!.querySelector('[data-state]')!.getAttribute('data-state')).toBe('enabled');
    expect(rows[1]![1]!.querySelector('[data-state]')!.getAttribute('data-state')).toBe('disabled');
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
  });

  it('SPEC-6/AC-30 mỗi ô mang nhãn cột để ở 375 hiện thành thẻ đủ ba trường; địa chỉ dài vẫn nằm trong ô', async () => {
    const long = `${'a'.repeat(80)}@example.test`;
    hubsResponse = () => respond(200, { items: [hub(1, { address: long })] });
    open();
    const table = await screen.findByRole('table', { name: text.title });
    expect(table.className).toContain('hubs-table');
    const cells = [...table.querySelectorAll('tbody tr td')];
    expect(cells.map((cell) => cell.getAttribute('data-label'))).toEqual([text.columns.address, text.columns.state, text.columns.load]);
    expect(cells[0]!.textContent).toBe(long);
  });
});
