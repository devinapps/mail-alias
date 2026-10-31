import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
import { sessionStore } from './session-store';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
// 09:30 và 09:31 giờ Việt Nam ngày 01/11/2026 = 02:30 và 02:31 UTC.
const entries = [
  { kind: 'login', actor: 'an@example.test', at: '2026-11-01T02:31:00.000Z', sourceIp: '203.0.113.7' },
  { kind: 'password_reset', actor: 'admin@inapps.net', at: '2026-11-01T02:30:00.000Z', sourceIp: '198.51.100.9' },
];

describe('lịch sử bảo mật', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let page: (url: string) => Response = () => json(entries);

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/me/security-history')) return page(url);
      return new Response(null, { status: 401 });
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = (path = '/security-history', session: Parameters<typeof sessionStore.set>[0] = alias) => {
    sessionStore.set(session);
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };

  it('SPEC-1/AC-53 lịch sử hiện lần đặt lại lúc 09:30 và lần đăng nhập lúc 09:31 kèm địa chỉ nguồn', async () => {
    open();

    const table = await screen.findByRole('table', { name: strings.securityHistory.title });
    const rows = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
    expect(rows).toEqual([
      [strings.securityHistory.kinds.login, 'an@example.test', '09:31 01/11/2026', '203.0.113.7'],
      [strings.securityHistory.kinds.password_reset, 'admin@inapps.net', '09:30 01/11/2026', '198.51.100.9'],
    ]);
  });

  it('SPEC-1/R-15 trang chỉ đọc: không có nút hay ô nhập nào để sửa, xóa hay đóng', async () => {
    open();
    const table = await screen.findByRole('table', { name: strings.securityHistory.title });
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
    expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method !== undefined && init.method !== 'GET');
    expect(writes).toHaveLength(0);
  });

  it('SPEC-1/R-14 tài khoản phải đổi mật khẩu vẫn mở được lịch sử bảo mật', async () => {
    const router = open('/security-history', { ...alias, mustChangePassword: true });
    await screen.findByRole('table', { name: strings.securityHistory.title });
    expect(router.state.location.pathname).toBe('/security-history');
  });

  it('SPEC-1/P-08 trang đầy thì có nút xem thêm lấy trang kế bằng offset; hết thì không còn nút', async () => {
    const first = Array.from({ length: 50 }, (_, i) => ({ ...entries[0], at: `2026-11-01T02:${String(i).padStart(2, '0')}:00.000Z` }));
    page = (url) => (url.includes('offset=50') ? json([entries[1]]) : json(first));
    open();
    await screen.findByRole('table', { name: strings.securityHistory.title });
    expect(screen.getAllByRole('row')).toHaveLength(51);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.securityHistory.more }));
    });
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(52));
    expect(screen.queryByRole('button', { name: strings.securityHistory.more })).toBeNull();
    page = () => json(entries);
  });

  it('lỗi máy chủ hiện câu tiếng Việt, không để trang trống', async () => {
    page = () => json({ code: 'INTERNAL' }, 500);
    open();
    expect((await screen.findByRole('alert')).textContent).toContain(strings.securityHistory.failed);

    page = () => json(entries);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.securityHistory.retry }));
    });
    expect(await screen.findByRole('table', { name: strings.securityHistory.title })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-1/R-15 kiểu bản ghi lạ hiện nhãn tiếng Việt chung, không lộ mã của máy chủ', async () => {
    page = () => json([{ ...entries[0], kind: 'password_change' }]);
    open();
    const table = await screen.findByRole('table', { name: strings.securityHistory.title });
    expect(table.textContent).toContain(strings.securityHistory.otherKind);
    expect(table.textContent).not.toContain('password_change');
    page = () => json(entries);
  });
});
