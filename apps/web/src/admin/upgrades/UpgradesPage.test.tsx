import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const text = strings.admin.upgrades;
const JOB = 'job-1';

const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Handler = (body: Record<string, unknown>, path: string) => Response | Promise<Response>;

// PLAN-7/TK-23, SPEC-6/R-19: trang Nâng cấp alias.
describe('trang Nâng cấp alias (PLAN-7/TK-23)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let handlers: Record<string, Handler> = {};
  const keyOf = (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input), 'http://web.test').pathname;
    const method = init?.method ?? 'GET';
    return path.startsWith('/api/admin/jobs/') ? `${method} job` : path.endsWith('/rollback') ? `${method} rollback` : `${method} ${path}`;
  };
  const calls = (key: string) => fetchMock.mock.calls.filter(([input, init]) => keyOf(input, init) === key);
  const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]?.body)) as Record<string, unknown>;

  beforeEach(() => {
    handlers = {};
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const handler = handlers[keyOf(input, init)];
      return handler ? handler(body, String(input)) : respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
    sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const open = (entry = '/admin/upgrades') => {
    const router = createMemoryRouter(routes, { initialEntries: [entry] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const box = () => screen.getByRole('textbox', { name: text.addresses });
  const type = (value: string) => fireEvent.change(box(), { target: { value } });
  const adminCalls = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname.startsWith('/api/admin/'));
  const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
  const preview = (items: [string, string][]) => (handlers['POST /api/admin/upgrades/preview'] = () => respond(200, { items: items.map(([address, action]) => ({ address, action })) }));
  const job = (status: string, items: Record<string, unknown>[]) => ({ kind: 'upgrade', status, items: items.map((item) => ({ result: 'pending', error: null, downtime_ms: null, uncopied: [], ...item })) });

  it('SPEC-6/AC-79 ô trống rồi "  \\n\\n  ": "Xem trước" khóa ở cả hai lúc; không có "Chạy nâng cấp"; 0 lời gọi', async () => {
    open();
    await screen.findByRole('textbox', { name: text.addresses });
    expect((screen.getByRole('button', { name: text.preview }) as HTMLButtonElement).disabled).toBe(true);
    type('  \n\n  ');
    expect((screen.getByRole('button', { name: text.preview }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: text.run })).toBeNull();
    expect(adminCalls()).toHaveLength(0);
  });

  it('SPEC-6/AC-80 bốn địa chỉ đã bỏ dấu cách theo thứ tự với bốn nhãn; dòng b1 có "Hoàn tác"; "Chạy nâng cấp" mở', async () => {
    preview([
      ['a1@example.test', 'upgrade'],
      ['b1@example.test', 'already_group'],
      ['admin1@example.test', 'skipped_admin'],
      ['c1@example.test', 'not_plain_alias'],
    ]);
    open();
    await screen.findByRole('textbox', { name: text.addresses });
    type(' a1@example.test \n\nb1@example.test\nadmin1@example.test\nc1@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(expect.arrayContaining([text.columns.address, text.columns.previewResult]));
    expect(text.columns).toMatchObject({ address: 'Địa chỉ', previewResult: 'Kết quả xem trước' });
    expect(bodyOf(calls('POST /api/admin/upgrades/preview')[0]!)).toEqual({ addresses: ['a1@example.test', 'b1@example.test', 'admin1@example.test', 'c1@example.test'] });
    expect(rows().map((row) => within(row).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent))).toEqual([
      ['a1@example.test', 'Sẽ nâng cấp'],
      ['b1@example.test', 'Đã ở dạng group'],
      ['admin1@example.test', 'Login admin, bỏ qua'],
      ['c1@example.test', 'Không phải plain alias, bỏ qua'],
    ]);
    expect((within(rows()[1]!).getByRole('button', { name: 'Hoàn tác' }) as HTMLButtonElement).disabled).toBe(false);
    expect(rows().filter((row) => within(row).queryByRole('button', { name: 'Hoàn tác' }))).toHaveLength(1);
    expect((screen.getByRole('button', { name: 'Chạy nâng cấp' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('SPEC-6/AC-81 không dòng nào "Sẽ nâng cấp": "Chạy nâng cấp" khóa', async () => {
    preview([
      ['b1@example.test', 'already_group'],
      ['admin1@example.test', 'skipped_admin'],
      ['c1@example.test', 'not_plain_alias'],
      ['d1@example.test', 'not_plain_alias'],
    ]);
    open();
    await screen.findByRole('textbox', { name: text.addresses });
    type('b1@example.test\nadmin1@example.test\nc1@example.test\nd1@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    expect(rows()).toHaveLength(4);
    expect((screen.getByRole('button', { name: 'Chạy nâng cấp' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('SPEC-6/AC-82 chạy: "Đang chạy…", hỏi lại job mỗi 2 giây; rồi a1 "Đã nâng cấp", "Không nhận thư: 2 giây" và "Hoàn tác"', async () => {
    preview([['a1@example.test', 'upgrade']]);
    handlers['POST /api/admin/upgrades'] = () => respond(202, { job_id: JOB });
    let polls = 0;
    handlers['GET job'] = () => {
      polls += 1;
      return polls < 3 ? respond(200, job('running', [{ account_id: 'id-a1' }])) : respond(200, job('done', [{ account_id: 'id-a1', result: 'done', downtime_ms: 1200 }]));
    };
    const router = open();
    await screen.findByRole('textbox', { name: text.addresses });
    type('a1@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    // Đồng hồ giả từ lúc chạy: waitFor của testing-library không chạy được với đồng hồ giả của vitest.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Chạy nâng cấp' }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(screen.getByText('Đang chạy…')).toBeTruthy();
    expect(bodyOf(calls('POST /api/admin/upgrades')[0]!)).toEqual({ addresses: ['a1@example.test'] });
    expect(router.state.location.search).toBe(`?job=${JOB}`);
    expect(calls('GET job')).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1999)));
    expect(calls('GET job')).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(calls('GET job')).toHaveLength(2);
    expect(screen.getByText('Đang chạy…')).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(calls('GET job')).toHaveLength(3);
    expect(screen.queryByText('Đang chạy…')).toBeNull();
    const [row] = rows();
    expect(within(row!).getByText('a1@example.test')).toBeTruthy();
    expect(within(row!).getByText('Đã nâng cấp')).toBeTruthy();
    expect(within(row!).getByText('Không nhận thư: 2 giây')).toBeTruthy();
    expect((within(row!).getByRole('button', { name: 'Hoàn tác' }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(calls('GET job')).toHaveLength(3);
  });

  const stoppedJob = async () => {
    preview([
      ['a1@example.test', 'upgrade'],
      ['a2@example.test', 'upgrade'],
      ['a3@example.test', 'upgrade'],
    ]);
    handlers['POST /api/admin/upgrades'] = () => respond(202, { job_id: JOB });
    handlers['GET job'] = () =>
      respond(200, job('done', [{ account_id: 'id-a1', result: 'done', downtime_ms: 800 }, { account_id: 'id-a2', result: 'error', error: 'mail list changed' }, { account_id: 'id-a3' }]));
    const router = open();
    await screen.findByRole('textbox', { name: text.addresses });
    type('a1@example.test\na2@example.test\na3@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Chạy nâng cấp' }));
    await screen.findByText('Đã nâng cấp');
    return router;
  };

  it('SPEC-6/AC-83 job dừng ở a2: a1 "Đã nâng cấp", a2 "Lỗi" kèm "mail list changed"; banner dừng nêu a2', async () => {
    await stoppedJob();
    const [a1, a2] = rows();
    expect(within(a1!).getByText('Đã nâng cấp')).toBeTruthy();
    expect(within(a2!).getByText('a2@example.test')).toBeTruthy();
    expect(within(a2!).getByText(text.failed)).toBeTruthy();
    expect(text.failed).toBe('Lỗi');
    expect(within(a2!).getByText('mail list changed')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Nâng cấp dừng ở a2@example.test. Sửa lỗi rồi xem trước và chạy lại; địa chỉ đã nâng cấp sẽ được bỏ qua.',
    );
  });

  it('SPEC-6/AC-84 sửa danh sách thì bảng kết quả biến mất và bỏ ?job=; bấm "Xem trước" thì xem trước chạy lại', async () => {
    const router = await stoppedJob();
    expect(router.state.location.search).toBe(`?job=${JOB}`);
    type('a2@example.test\na3@example.test');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(router.state.location.search).toBe('');
    preview([
      ['a2@example.test', 'upgrade'],
      ['a3@example.test', 'upgrade'],
    ]);
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    expect(calls('POST /api/admin/upgrades/preview')).toHaveLength(2);
    expect(rows().map((row) => within(row).getAllByRole('cell')[1]!.textContent)).toEqual(['Sẽ nâng cấp', 'Sẽ nâng cấp']);
  });

  it('SPEC-6/AC-84 ở trạng thái của AC-83 bấm "Xem trước" không sửa danh sách thì xem trước chạy lại', async () => {
    await stoppedJob();
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findAllByText('Sẽ nâng cấp');
    expect(calls('POST /api/admin/upgrades/preview')).toHaveLength(2);
    expect(screen.queryByText('Đã nâng cấp')).toBeNull();
  });

  it('SPEC-6/AC-85 xem trước trả 500: banner "Không xem trước được. Hãy thử lại." có "Thử lại"; Thử lại ra bảng; sửa danh sách thì banner biến mất', async () => {
    let fail = true;
    handlers['POST /api/admin/upgrades/preview'] = () => (fail ? respond(500) : respond(200, { items: [{ address: 'a1@example.test', action: 'upgrade' }] }));
    open();
    await screen.findByRole('textbox', { name: text.addresses });
    type('a1@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('Không xem trước được. Hãy thử lại.');
    fail = false;
    fireEvent.click(within(banner).getByRole('button', { name: 'Thử lại' }));
    await screen.findByRole('table');
    expect(screen.queryByRole('alert')).toBeNull();
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('alert');
    type('a1@example.test\nb1@example.test');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-6/AC-86 Hoàn tác ở b1: hộp thoại nêu câu; Hủy 0 lời gọi; xác nhận thì "Đã hoàn tác về plain alias"; lần sau UPGRADE_NOT_GROUP màu #b91c1c', async () => {
    let reject = false;
    handlers['POST rollback'] = () => (reject ? respond(409, { code: 'UPGRADE_NOT_GROUP' }) : respond(200, { address: 'b1@example.test' }));
    preview([['b1@example.test', 'already_group']]);
    open();
    await screen.findByRole('textbox', { name: text.addresses });
    type('b1@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await screen.findByRole('table');
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Hoàn tác' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Hoàn tác b1@example.test về plain alias? Địa chỉ có thể không nhận thư trong lúc khôi phục.');
    fireEvent.click(within(dialog).getByRole('button', { name: text.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('POST rollback')).toHaveLength(0);

    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Hoàn tác' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hoàn tác' }));
    await within(rows()[0]!).findByText('Đã hoàn tác về plain alias');
    expect(calls('POST rollback')[0]![0]).toContain('/api/admin/upgrades/b1%40example.test/rollback');
    expect(screen.queryByRole('dialog')).toBeNull();

    // Lần khác: xem trước lại rồi hoàn tác, server trả UPGRADE_NOT_GROUP.
    reject = true;
    fireEvent.click(screen.getByRole('button', { name: text.preview }));
    await within(rows()[0]!).findByText('Đã ở dạng group');
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: 'Hoàn tác' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hoàn tác' }));
    const error = await within(rows()[0]!).findByText('Địa chỉ này không ở dạng group, không hoàn tác được.');
    expect(error.className).toContain('upgrades-error');
  });
});
