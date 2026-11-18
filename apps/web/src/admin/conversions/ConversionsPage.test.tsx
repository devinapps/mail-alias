import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';

// PLAN-7/TK-24, SPEC-6/R-20, R-25: trang Chuyển nhân viên thành alias.
const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const text = strings.admin.conversions;
const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const hub1 = { id: 'hub-1', address: 'hub-1@example.test', load: 3, capacity: 30 };
const threeSteps = [
  { step: 'copy', from: 'nv1@example.test', to: 'nv1.alias@example.test', items: ['mail'] },
  { step: 'rename', from: 'nv1@example.test', to: 'nv1.old-20261108@example.test' },
  { step: 'add_to_hub', address: 'nv1@example.test', hub: 'hub-1@example.test' },
];
const flush = () => act(async () => {});
const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

type Handler = (body: Record<string, unknown>, url: URL) => Response | Promise<Response>;

describe('trang Chuyển nhân viên thành alias (PLAN-7/TK-24)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  let handlers: Record<string, Handler> = {};
  let router: ReturnType<typeof createMemoryRouter>;

  beforeEach(() => {
    calls.length = 0;
    handlers = {
      '/api/admin/hubs/selectable': () => respond(200, { items: [hub1], default_hub_id: 'hub-1' }),
      '/api/admin/conversions/to-alias/preview': () => respond(200, { steps: threeSteps, ok: true }),
      '/api/admin/conversions/to-alias': () => respond(202, { job_id: 'j1' }),
    };
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
      calls.push({ path: url.pathname, body });
      const handler = handlers[url.pathname] ?? (url.pathname.startsWith('/api/admin/jobs/') ? handlers['/api/admin/jobs'] : undefined);
      return handler ? handler(body, url) : respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const open = (path = '/admin/conversions') => {
    router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
  };
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement;
  const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  const callsTo = (path: string) => calls.filter((call) => call.path === path);
  const fillAndPreview = async () => {
    await screen.findByRole('option', { name: 'hub-1@example.test (3/30)' });
    type(text.employeeAddress, 'nv1@example.test');
    type(text.targetHub, 'hub-1');
    fireEvent.click(button(text.preview));
    await screen.findByText(text.ready);
  };
  const job = (overrides: Record<string, unknown> = {}) => ({ kind: 'convert', status: 'done', items: [{ account_id: 'a1', result: 'done', error: null, downtime_ms: 0, uncopied: [] }], ...overrides });

  it('SPEC-6/AC-122 mọi hub đều đầy: ô "Hub đích" ghi "Không có hub nào còn chỗ." và "Xem trước" khóa; có hub-1 thì "Xem trước" khóa khi thiếu một trong hai ô', async () => {
    handlers['/api/admin/hubs/selectable'] = () => respond(200, { items: [], default_hub_id: null });
    open();
    await screen.findByRole('option', { name: text.noHub });
    expect(field(text.targetHub).textContent).toBe(text.noHub);
    type(text.employeeAddress, 'nv1@example.test');
    expect(button(text.preview).disabled).toBe(true);
    cleanup();

    handlers['/api/admin/hubs/selectable'] = () => respond(200, { items: [hub1, { ...hub1, id: 'hub-2', address: 'hub-2@example.test' }], default_hub_id: null });
    open();
    await screen.findByRole('option', { name: 'hub-1@example.test (3/30)' });
    // Báo cáo kiểm thử UI1: dòng đầu là gợi ý "Chọn hub…" không chọn được, không còn dòng trống.
    expect((field(text.targetHub) as HTMLSelectElement).value).toBe('');
    expect((screen.getByRole('option', { name: text.chooseHub }) as HTMLOptionElement).disabled).toBe(true);
    expect(button(text.preview).disabled).toBe(true);
    type(text.employeeAddress, 'nv1@example.test');
    expect(button(text.preview).disabled).toBe(true);
    type(text.employeeAddress, '');
    type(text.targetHub, 'hub-1');
    expect(button(text.preview).disabled).toBe(true);
    type(text.employeeAddress, 'nv1@example.test');
    expect(button(text.preview).disabled).toBe(false);
  });

  it('Báo cáo kiểm thử UI1: chỉ có một hub thì chọn sẵn hub đó', async () => {
    handlers['/api/admin/hubs/selectable'] = () => respond(200, { items: [hub1], default_hub_id: null });
    open();
    await screen.findByRole('option', { name: 'hub-1@example.test (3/30)' });
    expect((field(text.targetHub) as HTMLSelectElement).value).toBe('hub-1');
    type(text.employeeAddress, 'nv1@example.test');
    expect(button(text.preview).disabled).toBe(false);
  });

  it('SPEC-6/AC-87 xem trước nv1 và hub-1: đúng 1 lời gọi, 3 bước theo thứ tự server; "Chạy chuyển đổi" chỉ mở khi đủ bốn ô', async () => {
    open();
    await fillAndPreview();
    expect(callsTo('/api/admin/conversions/to-alias/preview')).toEqual([{ path: '/api/admin/conversions/to-alias/preview', body: { employee_address: 'nv1@example.test', target_hub_id: 'hub-1' } }]);
    const items = within(screen.getByRole('list', { name: text.preview })).getAllByRole('listitem');
    expect(items.map((item) => item.textContent?.split(':')[0])).toEqual(['copy', 'rename', 'add_to_hub']);
    expect(button(text.run).disabled).toBe(true);
    type(text.displayName, 'Nhân viên 1');
    expect(button(text.run).disabled).toBe(true);
    type(text.password, 'Mk-dai-du-12');
    expect(button(text.run).disabled).toBe(false);
    type(text.displayName, '');
    expect(button(text.run).disabled).toBe(true);
    expect(field(text.password).getAttribute('type')).toBe('password');
  });

  it('SPEC-6/AC-88 không đạt thì "Chạy chuyển đổi" khóa; lỗi 500 thì banner có "Thử lại", thử lại thì xem trước hiện; sửa ô thì về nhập', async () => {
    handlers['/api/admin/conversions/to-alias/preview'] = () => respond(200, { steps: threeSteps, ok: false });
    open();
    await screen.findByRole('option', { name: 'hub-1@example.test (3/30)' });
    type(text.employeeAddress, 'nv1@example.test');
    type(text.targetHub, 'hub-1');
    type(text.displayName, 'Nhân viên 1');
    type(text.password, 'Mk-dai-du-12');
    fireEvent.click(button(text.preview));
    await screen.findByText(text.notReady);
    expect(button(text.run).disabled).toBe(true);

    let fail = true;
    handlers['/api/admin/conversions/to-alias/preview'] = () => (fail ? respond(500, { code: 'INTERNAL' }) : respond(200, { steps: threeSteps, ok: true }));
    type(text.employeeAddress, 'nv2@example.test');
    expect(screen.queryByText(text.notReady)).toBeNull();
    fireEvent.click(button(text.preview));
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('p')!.textContent).toBe(text.previewFailed);
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: strings.admin.common.retry }));
    await screen.findByText(text.ready);
    expect(screen.queryByRole('alert')).toBeNull();
    type(text.employeeAddress, 'nv3@example.test');
    expect(screen.queryByText(text.ready)).toBeNull();
    expect(screen.queryByRole('list', { name: text.preview })).toBeNull();
  });

  it('SPEC-6/AC-89 chạy: hỏi lại job mỗi 2 giây; xong thì "Đã chuyển xong. Địa chỉ đã gắn vào hub.", dòng "lịch và file chưa chép" và nút "Xóa tài khoản cũ"', async () => {
    const answers = [job({ status: 'running', items: [] }), job({ calendar_files_not_copied: true })];
    handlers['/api/admin/jobs'] = () => respond(200, answers.shift() ?? job({ calendar_files_not_copied: true }));
    open();
    await fillAndPreview();
    type(text.displayName, 'Nhân viên 1');
    type(text.password, 'Mk-dai-du-12');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(button(text.run));
    await flush();
    await flush();
    expect(callsTo('/api/admin/conversions/to-alias')).toEqual([
      { path: '/api/admin/conversions/to-alias', body: { employee_address: 'nv1@example.test', target_hub_id: 'hub-1', display_name: 'Nhân viên 1', password: 'Mk-dai-du-12' } },
    ]);
    expect(router.state.location.search).toBe('?job=j1');
    expect(callsTo('/api/admin/jobs/j1')).toHaveLength(1);
    expect(screen.getByText(strings.admin.upgrades.running)).toBeTruthy();
    await tick(1999);
    expect(callsTo('/api/admin/jobs/j1')).toHaveLength(1);
    await tick(1);
    expect(callsTo('/api/admin/jobs/j1')).toHaveLength(2);
    expect(screen.getByText(text.done)).toBeTruthy();
    expect(screen.getByText(text.notCopied)).toBeTruthy();
    expect(button(text.deleteOld.open)).toBeTruthy();
    await tick(10_000);
    expect(callsTo('/api/admin/jobs/j1')).toHaveLength(2);
  });

  it('SPEC-6/AC-90 job dừng ở bước chép với m1, m2: bật "Chấp nhận bỏ các thư đã liệt kê" rồi "Chạy lại" gửi m1, m2 không mật khẩu và quay về job đang chạy', async () => {
    handlers['/api/admin/jobs'] = (_body, url) =>
      url.pathname.endsWith('/j1')
        ? respond(200, job({ items: [{ account_id: 'a1', result: 'error', error: 'copied: 2 thư không chép được', downtime_ms: null, uncopied: ['m1', 'm2'] }] }))
        : respond(200, job({ status: 'running', items: [] }));
    open();
    await fillAndPreview();
    type(text.displayName, 'Nhân viên 1');
    type(text.password, 'Mk-dai-du-12');
    fireEvent.click(button(text.run));
    await screen.findByText(text.stoppedAt('copied'));
    const uncopied = within(screen.getByRole('list', { name: text.messagesNotCopied })).getAllByRole('listitem');
    expect(uncopied.map((item) => item.textContent)).toEqual(['m1', 'm2']);
    calls.length = 0;
    handlers['/api/admin/conversions/to-alias'] = () => respond(202, { job_id: 'j2' });
    fireEvent.click(screen.getByRole('checkbox', { name: text.acceptDrop }));
    fireEvent.click(button(text.runAgain));
    await screen.findByText(strings.admin.upgrades.running);
    const rerun = callsTo('/api/admin/conversions/to-alias');
    expect(rerun).toHaveLength(1);
    expect(rerun[0]!.body).toEqual({ employee_address: 'nv1@example.test', target_hub_id: 'hub-1', display_name: 'Nhân viên 1', accepted_message_ids: ['m1', 'm2'] });
    expect(router.state.location.search).toBe('?job=j2');
  });

  it('SPEC-6/AC-112 ?job=j1 đã xong: hiện kết quả và "Xóa tài khoản cũ"; đang chạy thì "Đang chạy…"; "Chuyển hộp thư khác" bỏ ?job=', async () => {
    handlers['/api/admin/jobs'] = () => respond(200, job());
    open('/admin/conversions?job=j1');
    await screen.findByText(text.done);
    expect(button(text.deleteOld.open)).toBeTruthy();
    fireEvent.click(button(text.another));
    expect(router.state.location.search).toBe('');
    cleanup();

    handlers['/api/admin/jobs'] = () => respond(200, job({ status: 'running', items: [] }));
    open('/admin/conversions?job=j1');
    await screen.findByText(strings.admin.upgrades.running);
    await vi.waitFor(() => expect(callsTo('/api/admin/jobs/j1').length).toBeGreaterThanOrEqual(2), { timeout: 3000 });
  });

  it('SPEC-6/AC-93 "Chuyển hộp thư khác": form trống, không còn kết quả job', async () => {
    handlers['/api/admin/jobs'] = () => respond(200, job());
    open();
    await fillAndPreview();
    type(text.displayName, 'Nhân viên 1');
    type(text.password, 'Mk-dai-du-12');
    fireEvent.click(button(text.run));
    await screen.findByText(text.done);
    fireEvent.click(button(text.another));
    expect(screen.queryByText(text.done)).toBeNull();
    expect(screen.queryByText(text.ready)).toBeNull();
    for (const label of [text.employeeAddress, text.targetHub, text.displayName, text.password]) expect(field(label).value).toBe('');
    expect(router.state.location.search).toBe('');
  });
});
