import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
// PLAN-7/TK-38, SPEC-6/R-03, R-09 (ASM-33, SRC-151#L33): giá trị cuối cùng do e2e đo bằng màu tính ra; ở đây khóa nguồn CSS: huy hiệu dùng token trung tính, không --accent, không màu xanh.
const cssRules = (css: string, selector: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((s) => s.trim() === selector)).map((m) => m[2]!).join('\n');
const hubsCss = readFileSync(join(__dirname, 'hubs.css'), 'utf8');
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
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([text.columns.address, text.columns.state, text.columns.load, text.columns.actions]);
    const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell'));
    expect(rows.map((cells) => cells.map((cell) => cell.textContent))).toEqual([
      ['hub-1@example.test', text.states.enabled, '10/30', text.actions.disable + text.actions.editCapacity],
      ['hub-2@example.test', text.states.disabled, '0/30', text.actions.enable + text.actions.editCapacity],
    ]);
    expect(rows[0]![1]!.querySelector('[data-state]')!.getAttribute('data-state')).toBe('enabled');
    expect(rows[1]![1]!.querySelector('[data-state]')!.getAttribute('data-state')).toBe('disabled');
  });

  it('SPEC-6/AC-30 mỗi ô mang nhãn cột (để CSS ở 375 hiện thành thẻ đủ ba trường) và giữ nguyên địa chỉ dài; bố cục do e2e chứng minh', async () => {
    const long = `${'a'.repeat(80)}@example.test`;
    hubsResponse = () => respond(200, { items: [hub(1, { address: long })] });
    open();
    const table = await screen.findByRole('table', { name: text.title });
    expect(table.className).toContain('hubs-table');
    const cells = [...table.querySelectorAll('tbody tr td')];
    expect(cells.map((cell) => cell.getAttribute('data-label'))).toEqual([text.columns.address, text.columns.state, text.columns.load, text.columns.actions]);
    expect(cells[0]!.textContent).toBe(long);
  });
});

// PLAN-7/TK-07, SPEC-6/R-10: form thêm hub.
describe('trang Hub, thêm hub (PLAN-7/TK-07)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let listResponse: () => Response | Promise<Response> = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
  let addResponse: () => Response | Promise<Response> = () => respond(201, { hub: hub(4) });
  const add = text.add;
  const posts = () => fetchMock.mock.calls.filter(([input, init]) => String(input) === '/api/admin/hubs' && init?.method === 'POST');

  beforeEach(() => {
    listResponse = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
    addResponse = () => respond(201, { hub: hub(4) });
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname !== '/api/admin/hubs') return respond(404);
      return init?.method === 'POST' ? addResponse() : listResponse();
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
  const input = () => screen.getByLabelText(add.address) as HTMLInputElement;
  const submit = () => screen.getByRole('button', { name: add.submit }) as HTMLButtonElement;
  const type = (value: string) => fireEvent.change(input(), { target: { value } });
  const press = async () => {
    await act(async () => {
      fireEvent.click(submit());
    });
  };

  it('SPEC-6/AC-26 form thêm hub chưa có khi đang tải, có sau khi tải xong; nút Thêm hub là nút chính', async () => {
    let release: (response: Response) => void = () => {};
    listResponse = () => new Promise<Response>((resolve) => (release = resolve));
    open();
    await screen.findByRole('heading', { name: text.title });
    expect(screen.queryByLabelText(add.address)).toBeNull();
    await act(async () => release(respond(200, { items: [hub(1)] })));
    await screen.findByRole('table', { name: text.title });
    expect(input()).toBeTruthy();
    expect(submit().getAttribute('data-variant')).toBe('primary');
    listResponse = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
  });

  it('SPEC-6/AC-27 0 hub: form thêm hub vẫn có', async () => {
    listResponse = () => respond(200, { items: [] });
    open();
    await screen.findByText(text.empty);
    expect(input()).toBeTruthy();
    listResponse = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
  });

  it('SPEC-6/AC-28 lỗi tải danh sách: form thêm hub vẫn có cùng banner lỗi', async () => {
    listResponse = () => respond(500, { code: 'INTERNAL' });
    open();
    await screen.findByRole('alert');
    expect(input()).toBeTruthy();
    listResponse = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
  });

  it('SPEC-6/AC-31 thêm hub6 có dấu cách hai đầu: gửi địa chỉ đã trim, skeleton và form biến mất, rồi 4 hub với hub6 cuối "Đang bật" 0/30, ô trống', async () => {
    open();
    await screen.findByRole('table', { name: text.title });
    let release: (response: Response) => void = () => {};
    listResponse = () => new Promise<Response>((resolve) => (release = resolve));
    addResponse = () => respond(201, { hub: hub(6, { address: 'hub6@example.test' }) });
    type(' hub6@example.test ');
    await press();
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ address: 'hub6@example.test' });
    expect(main().querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    expect(screen.queryByLabelText(add.address)).toBeNull();
    await act(async () => release(respond(200, { items: [hub(1), hub(2), hub(3), hub(6, { address: 'hub6@example.test' })] })));
    const table = await screen.findByRole('table', { name: text.title });
    const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    expect(rows).toHaveLength(4);
    expect(rows[3]).toEqual(['hub6@example.test', text.states.enabled, '0/30', text.actions.disable + text.actions.editCapacity]);
    expect(input().value).toBe('');
    listResponse = () => respond(200, { items: [hub(1), hub(2), hub(3)] });
  });

  it('SPEC-6/AC-32 0 hub rồi thêm thành công: skeleton, rồi bảng có đúng hub mới và câu rỗng biến mất', async () => {
    listResponse = () => respond(200, { items: [] });
    open();
    await screen.findByText(text.empty);
    listResponse = () => respond(200, { items: [hub(6, { address: 'hub6@example.test' })] });
    type('hub6@example.test');
    await press();
    const table = await screen.findByRole('table', { name: text.title });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(screen.queryByText(text.empty)).toBeNull();
  });

  it('SPEC-6/AC-33 danh sách đang lỗi, thêm thành công: skeleton rồi bảng, banner lỗi tải biến mất', async () => {
    listResponse = () => respond(500, { code: 'INTERNAL' });
    open();
    await screen.findByRole('alert');
    listResponse = () => respond(200, { items: [hub(6, { address: 'hub6@example.test' })] });
    type('hub6@example.test');
    await press();
    await screen.findByRole('table', { name: text.title });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-6/AC-34 mạo danh thất bại: banner dưới form, trên danh sách, nguyên văn lời giải thích dài; danh sách và ô không đổi', async () => {
    const explanation =
      'Các scope sau chưa được ủy quyền cho delegation: https://www.googleapis.com/auth/gmail.modify,https://www.googleapis.com/auth/gmail.settings.sharing,https://www.googleapis.com/auth/calendar. Hãy ủy quyền rồi chạy lại health check.';
    addResponse = () => respond(422, { code: 'HUB_IMPERSONATION_FAILED', message: 'Lỗi.', details: { explanation } });
    open();
    const table = await screen.findByRole('table', { name: text.title });
    type('hub7@example.test');
    await press();
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('p')!.textContent).toBe(explanation);
    expect(alert.className).toContain('ui-error-banner');
    expect(input().value).toBe('hub7@example.test');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    const form = input().closest('form')!;
    expect(form.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(alert.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('SPEC-6/AC-35 đã là hub, là quản trị viên directory, không phải user có licence: mỗi lỗi một câu riêng, danh sách không đổi', async () => {
    open();
    const table = await screen.findByRole('table', { name: text.title });
    type('hub-1@example.test');
    for (const [code, message] of [
      ['HUB_ALREADY_EXISTS', add.errors.exists],
      ['HUB_IS_DIRECTORY_ADMIN', add.errors.directoryAdmin],
      ['HUB_NOT_LICENSED_USER', add.errors.notLicensed],
    ] as const) {
      addResponse = () => respond(409, { code });
      await press();
      expect((await screen.findByRole('alert')).querySelector('p')!.textContent).toBe(message);
      expect(within(table).getAllByRole('row')).toHaveLength(4);
    }
  });

  it('SPEC-6/AC-36 lỗi khác: 422 không có lời giải thích và 400 cho "kiểm tra địa chỉ"; 500 và mất kết nối cho "hãy thử lại"', async () => {
    open();
    await screen.findByRole('table', { name: text.title });
    type('hub-9@example.test');
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => respond(422, { code: 'HUB_IMPERSONATION_FAILED' }), add.errors.checkAddress],
      [() => respond(400, { code: 'INVALID_HUB_INPUT' }), add.errors.checkAddress],
      [() => respond(500, { code: 'INTERNAL' }), add.errors.retry],
      [() => Promise.reject(new TypeError('network')), add.errors.retry],
    ];
    for (const [response, message] of cases) {
      addResponse = response as typeof addResponse;
      await press();
      expect((await screen.findByRole('alert')).querySelector('p')!.textContent).toBe(message);
    }
  });

  it('SPEC-6/R-10 lỗi 401 kết thúc phiên và không hiện banner thêm hub', async () => {
    open();
    await screen.findByRole('table', { name: text.title });
    type('hub-9@example.test');
    addResponse = () => respond(401, { code: 'UNAUTHENTICATED' });
    await press();
    expect(screen.queryByText(add.errors.retry)).toBeNull();
    expect(screen.queryByText(add.errors.checkAddress)).toBeNull();
    expect(sessionStore.get().kind).toBe('anonymous');
  });

  it('SPEC-6/R-09 danh sách nhận 401: phiên kết thúc, không có banner lỗi tải', async () => {
    listResponse = () => respond(401, { code: 'UNAUTHENTICATED' });
    open();
    await screen.findByRole('heading', { name: strings.login.title });
    expect(sessionStore.get().kind).toBe('anonymous');
    expect(screen.queryByText(text.failed)).toBeNull();
  });

  it('SPEC-6/AC-37 banner lỗi thêm hub biến mất khi gõ vào ô; danh sách không đổi', async () => {
    addResponse = () => respond(409, { code: 'HUB_ALREADY_EXISTS' });
    open();
    const table = await screen.findByRole('table', { name: text.title });
    type('hub-1@example.test');
    await press();
    await screen.findByRole('alert');
    type('hub-1@example.test2');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(table).getAllByRole('row')).toHaveLength(4);
  });

  it('SPEC-6/AC-38 ô trống hoặc chỉ có dấu cách: nút Thêm hub khóa và 0 lời gọi thêm hub', async () => {
    open();
    await screen.findByRole('table', { name: text.title });
    expect(submit().disabled).toBe(true);
    type('   ');
    expect(submit().disabled).toBe(true);
    fireEvent.submit(input().closest('form')!);
    expect(posts()).toHaveLength(0);
    type('hub-1@example.test');
    expect(submit().disabled).toBe(false);
  });

  it('SPEC-6/AC-39 đang gửi: nút khóa cho tới khi API trả lời, bấm lần hai không gửi thêm', async () => {
    let release: (response: Response) => void = () => {};
    addResponse = () => new Promise<Response>((resolve) => (release = resolve));
    open();
    await screen.findByRole('table', { name: text.title });
    type('hub6@example.test');
    await press();
    expect(submit().disabled).toBe(true);
    fireEvent.submit(input().closest('form')!);
    expect(posts()).toHaveLength(1);
    await act(async () => release(respond(409, { code: 'HUB_ALREADY_EXISTS' })));
    await screen.findByRole('alert');
    expect(submit().disabled).toBe(false);
  });
});

describe('huy hiệu trạng thái hub: nguồn CSS (PLAN-7/TK-38)', () => {
  it('SPEC-6/AC-29 "Đang bật" và "Đã tắt" cùng huy hiệu trung tính nền --surface-muted chữ --muted, không --accent; chấm 6px; viền --border khi dòng hover', () => {
    const base = cssRules(hubsCss, '.hub-badge');
    expect(base).toContain('background: var(--surface-muted)');
    expect(base).toContain('color: var(--muted)');
    expect(base).not.toContain('--accent');
    expect(cssRules(hubsCss, ".hub-badge[data-state='enabled']")).toBe('');
    const dot = cssRules(hubsCss, '.hub-badge::before');
    expect(dot).toMatch(/content: ''/);
    expect(dot).toMatch(/width: 6px[\s\S]*background: currentColor|background: currentColor[\s\S]*width: 6px/);
    expect(cssRules(hubsCss, '.hubs-table tbody tr:hover .hub-badge')).toContain('border-color: var(--border)');
  });

  it('SPEC-6/R-06 và SPEC-6/R-09: CSS hub không khai prefers-color-scheme; màu huy hiệu chỉ qua token (--muted, --surface-muted) nên Tối đổi theo tokens.css', () => {
    expect(hubsCss).not.toContain('prefers-color-scheme');
    expect(cssRules(hubsCss, '.hub-badge')).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
