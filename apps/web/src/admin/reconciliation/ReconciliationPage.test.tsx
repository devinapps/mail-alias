import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { preferencesStore } from '../../ui/preferences';
import { routes } from '../../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Handler = () => Response | Promise<Response>;

const NOTE = 'Đánh dấu đã xem không sửa gì trên Google. Dùng tạo hoặc xóa tài khoản để sửa.';
const HOUR = 3_600_000;
const report = (items: unknown[], startedAt = new Date(Date.now() - 3 * HOUR).toISOString()) => ({
  run_id: 'r1',
  started_at: startedAt,
  trigger: 'daily',
  hubs: items.length === 0 ? [] : [{ hub_id: 'h1', address: 'hub-1@example.test', items }],
});
// SPEC-6/AC-101: ba chênh lệch ở hub-1; dòng 2 đã xác nhận.
const threeItems = [
  { id: 'i1', kind: 'google_only', address: 'x1@example.test', app_value: null, google_value: 'hub-1@example.test', acknowledged_at: null },
  { id: 'i2', kind: 'app_only', address: 'x2@example.test', app_value: 'hub-1@example.test', google_value: null, acknowledged_at: '2026-11-07T01:00:00.000Z' },
  { id: 'i3', kind: 'stored_load_mismatch', address: null, app_value: '9', google_value: '10', acknowledged_at: null },
];
const neverRun = { run_id: null, started_at: null, trigger: null, hubs: [] };

// PLAN-7/TK-28, SPEC-6/R-23: trang Đối soát.
describe('trang Đối soát (PLAN-7/TK-28)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let handlers: Record<string, Handler> = {};
  const keyOf = (input: unknown, init?: RequestInit) => `${init?.method ?? 'GET'} ${new URL(String(input), 'http://web.test').pathname}`;
  const calls = (key: string) => fetchMock.mock.calls.filter(([input, init]) => keyOf(input, init) === key);

  beforeEach(() => {
    handlers = {};
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => (handlers[keyOf(input, init)] ?? (() => respond(404)))());
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
    preferencesStore.set({ lang: 'vi' });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = () => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin/reconciliation'] })} />);
  const deferred = () => {
    let release: (response: Response) => void = () => undefined;
    const promise = new Promise<Response>((resolve) => (release = resolve));
    return { promise, release };
  };
  const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
  const skeletonRows = () => document.querySelectorAll('[data-skeleton-row]').length;

  it('SPEC-6/AC-101 5 dòng skeleton rồi nhóm hub-1 với ba dòng x1, x2, tải lưu 9 và 10; dòng 2 "Đã xem", dòng 1 và 3 có "Đánh dấu đã xem"; câu ghi chú', async () => {
    const slow = deferred();
    handlers['GET /api/admin/reconciliation'] = () => slow.promise;
    open();
    expect(await screen.findByRole('heading', { name: 'Đối soát' })).toBeTruthy();
    expect(skeletonRows()).toBe(5);
    expect(screen.queryByRole('button', { name: 'Chạy đối soát' })).toBeNull();
    await act(async () => slow.release(respond(200, report(threeItems))));
    expect(await screen.findByRole('heading', { name: 'hub-1@example.test' })).toBeTruthy();
    const [one, two, three] = rows();
    expect(rows()).toHaveLength(3);
    expect(within(one!).getByText('Google có, app không có')).toBeTruthy();
    expect(within(one!).getByText('x1@example.test')).toBeTruthy();
    expect(within(one!).getByRole('button', { name: 'Đánh dấu đã xem' })).toBeTruthy();
    expect(within(two!).getByText('App có, Google không chuyển về hub')).toBeTruthy();
    expect(within(two!).getByText('x2@example.test')).toBeTruthy();
    expect(within(two!).getByText('Đã xem')).toBeTruthy();
    expect(within(two!).queryByRole('button')).toBeNull();
    const cells = within(three!).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Tải lưu lệch', '', '9', '10', 'Đánh dấu đã xem']);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(skeletonRows()).toBe(0);
  });

  it('SPEC-6/AC-102 không có chênh lệch: "Không có chênh lệch nào." chỉ có nút "Chạy đối soát"; 500 thì banner có "Thử lại", thử lại thì báo cáo hiện', async () => {
    handlers['GET /api/admin/reconciliation'] = () => respond(200, report([]));
    open();
    expect(await screen.findByText('Không có chênh lệch nào.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /./ }).filter((button) => button.closest('main'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Chạy đối soát' })).toBeTruthy();
    cleanup();

    let failed = false;
    handlers['GET /api/admin/reconciliation'] = () => (failed ? respond(200, report(threeItems)) : ((failed = true), respond(500)));
    open();
    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText('Không tải được báo cáo đối soát. Hãy thử lại.')).toBeTruthy();
    fireEvent.click(within(banner).getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('heading', { name: 'hub-1@example.test' })).toBeTruthy();
    expect(rows()).toHaveLength(3);
    expect(screen.queryByText('Không tải được báo cáo đối soát. Hãy thử lại.')).toBeNull();
  });

  it('SPEC-6/AC-103 dòng 1 trả 200 thì "Đã xem"; dòng 3 trả 409 ALREADY_ACKNOWLEDGED thì "Đã xem" kèm câu đã xác nhận; không về skeleton', async () => {
    handlers['GET /api/admin/reconciliation'] = () => respond(200, report(threeItems));
    handlers['POST /api/admin/reconciliation/items/i1/acknowledge'] = () => respond(200, { stored_load: 9 });
    handlers['POST /api/admin/reconciliation/items/i3/acknowledge'] = () => respond(409, { code: 'ALREADY_ACKNOWLEDGED' });
    open();
    await screen.findByRole('heading', { name: 'hub-1@example.test' });
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Đánh dấu đã xem' }));
    expect(await within(rows()[0]!).findByText('Đã xem')).toBeTruthy();
    fireEvent.click(within(rows()[2]!).getByRole('button', { name: 'Đánh dấu đã xem' }));
    expect(await within(rows()[2]!).findByText('Đã xem')).toBeTruthy();
    expect(within(rows()[2]!).getByText('Chênh lệch này đã được xác nhận trước đó.')).toBeTruthy();
    expect(within(rows()[0]!).queryByText('Chênh lệch này đã được xác nhận trước đó.')).toBeNull();
    expect(screen.queryAllByRole('button', { name: 'Đánh dấu đã xem' })).toHaveLength(0);
    expect(skeletonRows()).toBe(0);
    expect(calls('GET /api/admin/reconciliation')).toHaveLength(1);
  });

  it('SPEC-6/AC-104 "Chạy đối soát" hai lần: đúng 1 lời gọi, nút khóa khi chờ, rồi skeleton và báo cáo mới (từ báo cáo và từ rỗng)', async () => {
    for (const before of [report(threeItems), report([])]) {
      let loads = 0;
      const after = deferred();
      handlers['GET /api/admin/reconciliation'] = () => ((loads += 1), loads === 1 ? respond(200, before) : after.promise);
      const run = deferred();
      handlers['POST /api/admin/reconciliation/run'] = () => run.promise;
      fetchMock.mockClear();
      open();
      const button = (await screen.findByRole('button', { name: 'Chạy đối soát' })) as HTMLButtonElement;
      fireEvent.click(button);
      fireEvent.click(button);
      expect(button.disabled).toBe(true);
      await act(async () => undefined);
      expect(calls('POST /api/admin/reconciliation/run')).toHaveLength(1);
      await act(async () => run.release(respond(202, { run_id: 'r2' })));
      expect(skeletonRows()).toBe(5);
      await act(async () => after.release(respond(200, report([threeItems[0]]))));
      expect(await screen.findByRole('heading', { name: 'hub-1@example.test' })).toBeTruthy();
      expect(rows()).toHaveLength(1);
      expect(calls('POST /api/admin/reconciliation/run')).toHaveLength(1);
      cleanup();
    }
  });

  it('SPEC-6/AC-116 chưa có lượt: câu chưa có lượt và nút "Chạy đối soát", không "Không có chênh lệch nào."; có lượt 3 giờ trước: "Chạy lúc 3 giờ trước" và "Không có chênh lệch nào."', async () => {
    handlers['GET /api/admin/reconciliation'] = () => respond(200, neverRun);
    open();
    expect(await screen.findByText('Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chạy đối soát' })).toBeTruthy();
    expect(screen.queryByText('Không có chênh lệch nào.')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/^Chạy lúc/)).toBeNull();
    cleanup();

    handlers['GET /api/admin/reconciliation'] = () => respond(200, report([]));
    open();
    expect(await screen.findByText('Không có chênh lệch nào.')).toBeTruthy();
    expect(screen.getByText('Chạy lúc 3 giờ trước')).toBeTruthy();
    expect(screen.queryByText('Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu.')).toBeNull();
  });

  it('SPEC-6/AC-117 từ chưa có lượt, "Chạy đối soát": nút khóa khi chờ, rồi skeleton và báo cáo có 1 dòng', async () => {
    let loads = 0;
    handlers['GET /api/admin/reconciliation'] = () => ((loads += 1), respond(200, loads === 1 ? neverRun : report([threeItems[0]])));
    const run = deferred();
    handlers['POST /api/admin/reconciliation/run'] = () => run.promise;
    open();
    await screen.findByText('Chưa có lượt đối soát nào. Bấm Chạy đối soát để chạy lần đầu.');
    const button = screen.getByRole('button', { name: 'Chạy đối soát' }) as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    await act(async () => run.release(respond(202, { run_id: 'r1' })));
    expect(await screen.findByRole('heading', { name: 'hub-1@example.test' })).toBeTruthy();
    expect(rows()).toHaveLength(1);
    expect(loads).toBe(2);
  });
});
