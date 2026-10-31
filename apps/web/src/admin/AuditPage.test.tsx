import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { routes } from '../routes';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const admin = { address: 'qt@example.test', displayName: 'Quan Tri', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const text = strings.admin.audit;
// 23:30 ngày 26/10/2026 giờ Việt Nam = 16:30 UTC cùng ngày.
const aEntry = { actor: 'qt@example.test', target: 'a@example.test', at: '2026-10-26T16:30:00.000Z', sourceIp: '203.0.113.7', action: 'password_reset', result: 'success' };

describe('nhật ký audit', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let reply: (url: string) => Response = () => json([aEntry]);

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/admin/audit')) return reply(url);
      return new Response(null, { status: 401 });
    });
    reply = () => json([aEntry]);
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = (session: Parameters<typeof sessionStore.set>[0] = admin) => {
    sessionStore.set(session);
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin/audit'] })} />);
  };

  const requested = () => fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.startsWith('/api/admin/audit'));

  it('SPEC-1/AC-40 lọc theo alias A và ngày 26/10/2026: gửi đúng account, from, to và chỉ hiện bản ghi 23:30 trả về', async () => {
    reply = (url) => (url.includes('account=a%40example.test') ? json([aEntry]) : json([aEntry, { ...aEntry, at: '2026-10-26T18:00:00.000Z', actor: 'b@example.test' }]));
    open();
    await screen.findByRole('table', { name: text.title });

    fireEvent.change(screen.getByLabelText(text.account), { target: { value: 'a@example.test' } });
    fireEvent.change(screen.getByLabelText(text.from), { target: { value: '2026-10-26' } });
    fireEvent.change(screen.getByLabelText(text.to), { target: { value: '2026-10-26' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));

    await waitFor(() => expect(requested().at(-1)).toBe('/api/admin/audit?limit=50&offset=0&account=a%40example.test&from=2026-10-26&to=2026-10-26'));
    const table = screen.getByRole('table', { name: text.title });
    const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    expect(rows).toEqual([['23:30 26/10/2026', 'qt@example.test', 'a@example.test', text.actions.password_reset, text.results.success, '203.0.113.7']]);
  });

  it('SPEC-1/AC-40 nhật ký chỉ đọc: bảng không có nút hay ô nhập, và trang không gửi PUT, PATCH, DELETE hay POST nào', async () => {
    open();
    const table = await screen.findByRole('table', { name: text.title });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await waitFor(() => expect(requested()).toHaveLength(2));

    expect(within(table).queryAllByRole('button')).toHaveLength(0);
    expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method !== undefined && init.method !== 'GET');
    expect(writes).toEqual([]);
  });

  it('SPEC-1/R-19 kiểu sự kiện hay kết quả web chưa có nhãn hiện nhãn chung, không lộ mã tiếng Anh của máy chủ', async () => {
    reply = () => json([{ ...aEntry, action: 'something_new', result: 'weird' }]);
    open();

    const table = await screen.findByRole('table', { name: text.title });

    expect(within(table).getByText(text.otherAction)).not.toBeNull();
    expect(within(table).getByText(text.otherResult)).not.toBeNull();
    expect(table.textContent).not.toContain('something_new');
    expect(table.textContent).not.toContain('weird');
  });

  it('SPEC-1/R-19 tải lỗi lần đầu hiện thông báo và nút thử lại gọi lại với cùng bộ lọc', async () => {
    reply = () => new Response(null, { status: 500 });
    open();
    expect((await screen.findByRole('alert')).textContent).toContain(text.failed);

    reply = () => json([aEntry]);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: text.retry })));

    expect(await screen.findByRole('table', { name: text.title })).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-1/R-19 đủ một trang thì có "Xem thêm" lấy trang kế bằng offset', async () => {
    const page = Array.from({ length: 50 }, (_, index) => ({ ...aEntry, at: new Date(Date.UTC(2026, 9, 26, 16, 30) - index * 60_000).toISOString() }));
    reply = (url) => (url.includes('offset=0') ? json(page) : json([{ ...aEntry, actor: 'last@example.test' }]));
    open();
    await screen.findByRole('table', { name: text.title });

    fireEvent.click(screen.getByRole('button', { name: text.more }));

    expect(await screen.findByText('last@example.test')).not.toBeNull();
    expect(requested().at(-1)).toBe('/api/admin/audit?limit=50&offset=50');
    expect(screen.queryByRole('button', { name: text.more })).toBeNull();
  });

  it('SPEC-1/R-16 alias không vào được trang nhật ký và không gọi API audit', async () => {
    open(alias);

    await waitFor(() => expect(screen.queryByRole('table')).toBeNull());

    expect(screen.queryByRole('heading', { name: text.title })).toBeNull();
    expect(requested()).toEqual([]);
  });

  it('SPEC-1/R-19 đổi bộ lọc mà tải lỗi: bản ghi của bộ lọc cũ biến mất, có thông báo và nút thử lại', async () => {
    open();
    await screen.findByRole('table', { name: text.title });

    reply = () => new Response(null, { status: 500 });
    fireEvent.change(screen.getByLabelText(text.account), { target: { value: 'b@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('button', { name: text.retry })).not.toBeNull();
  });

  it('SPEC-1/R-19 ngày bắt đầu sau ngày kết thúc: báo khoảng ngày không hợp lệ và không gửi request lọc', async () => {
    open();
    await screen.findByRole('table', { name: text.title });
    const before = requested().length;

    fireEvent.change(screen.getByLabelText(text.from), { target: { value: '2026-10-27' } });
    fireEvent.change(screen.getByLabelText(text.to), { target: { value: '2026-10-26' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));

    expect((await screen.findByRole('alert')).textContent).toContain(text.invalidRange);
    expect(requested()).toHaveLength(before);
  });

  it('SPEC-1/R-19 nhãn khớp giá trị máy chủ ghi: đăng nhập thành công, đăng xuất, khóa đăng nhập hiện chữ tiếng Việt', async () => {
    reply = () =>
      json([
        { ...aEntry, action: 'login', result: 'success' },
        { ...aEntry, action: 'logout', result: 'success' },
        { ...aEntry, action: 'login_locked', result: 'locked' },
      ]);
    open();

    const table = await screen.findByRole('table', { name: text.title });

    expect(table.textContent).not.toContain(text.otherAction);
    expect(table.textContent).not.toContain(text.otherResult);
  });
});
