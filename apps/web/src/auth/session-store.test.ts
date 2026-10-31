import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../api/client';
import { logout, restoreSession, sessionStore } from './session-store';

const admin = { address: 'qt@example.test', displayName: 'Quan Tri', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('kho phiên phía trình duyệt', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.clear();
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SPEC-1/AC-08 request nhận 401 xóa địa chỉ, tên hiển thị và vai trò đã lưu', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(401, { code: 'UNAUTHENTICATED' }));

    const response = await apiFetch('/api/mail/threads');

    expect(response.status).toBe(401);
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
  });

  it('SPEC-1/AC-08 request thành công gửi cookie cùng nguồn và không đụng phiên đã lưu', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(200, []));

    await apiFetch('/api/mail/threads');

    expect(fetchMock).toHaveBeenCalledWith('/api/mail/threads', expect.objectContaining({ credentials: 'same-origin' }));
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
  });

  it('SPEC-1/AC-15 đăng xuất chỉ xóa dữ liệu phiên sau khi máy chủ xác nhận 204', async () => {
    sessionStore.set(alias);
    let confirm: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (confirm = resolve)));

    const done = logout();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });

    confirm(respond(204));
    await done;
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
  });

  it('SPEC-1/AC-15 sau đăng xuất storage của trình duyệt không còn địa chỉ, tên hiển thị hay vai trò', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(204));

    await logout();

    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    for (const value of [alias.address, alias.displayName, alias.role]) expect(stored).not.toContain(value);
    expect(JSON.stringify(sessionStore.get())).not.toContain(alias.address);
  });

  it('SPEC-1/AC-15 máy chủ lỗi 500 hay mất kết nối: chưa xác nhận thu hồi nên phiên đã lưu giữ nguyên và lỗi được ném', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValueOnce(respond(500));
    await expect(logout()).rejects.toThrow();
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(logout()).rejects.toThrow();
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
  });

  it('SPEC-1/AC-51 đăng xuất khi phiên đã hết hạn, đã thu hồi hay không có phiên đều kết thúc ở trạng thái chưa đăng nhập', async () => {
    // Máy chủ trả 204 cho cả ba (token hết hạn, token đã thu hồi, không có token).
    for (const before of [{ kind: 'active', session: alias }, { kind: 'active', session: alias }, { kind: 'anonymous' }] as const) {
      if (before.kind === 'active') sessionStore.set(before.session);
      else sessionStore.clear();
      fetchMock.mockResolvedValueOnce(respond(204));
      await expect(logout()).resolves.toBeUndefined();
      expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
    }
  });

  it('SPEC-1/AC-51 đăng xuất nhận 401 vẫn coi là thành công', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(401));
    await expect(logout()).resolves.toBeUndefined();
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
  });

  it('khôi phục phiên sau khi tải lại trang: GET /api/auth/session 200 lưu địa chỉ, tên và vai trò; 401 về chưa đăng nhập', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { ...alias, mustChangePassword: false, resetNotices: [] }));
    await restoreSession();
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });

    fetchMock.mockResolvedValueOnce(respond(401));
    await restoreSession();
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
  });

  it('khôi phục phiên gặp 5xx hay mất kết nối: chưa biết có phiên hay không nên không coi là chưa đăng nhập', async () => {
    fetchMock.mockResolvedValueOnce(respond(503));
    await restoreSession();
    expect(sessionStore.get()).toEqual({ kind: 'unavailable' });

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await restoreSession();
    expect(sessionStore.get()).toEqual({ kind: 'unavailable' });
  });

  it('khôi phục phiên trả lời muộn không ghi đè phiên mới (đăng nhập) hay trạng thái chưa đăng nhập (401, đăng xuất) đặt trong lúc chờ', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const pending = restoreSession();
    sessionStore.set(admin);
    answer(respond(200, { ...alias, mustChangePassword: false, resetNotices: [] }));
    await pending;
    expect(sessionStore.get()).toEqual({ kind: 'active', session: admin });

    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const later = restoreSession();
    sessionStore.clear();
    answer(respond(200, { ...alias, mustChangePassword: false, resetNotices: [] }));
    await later;
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
  });

  it('SPEC-1/R-10 câu "mật khẩu đã cập nhật" chỉ còn tới khi có đăng nhập mới hay một lần xóa phiên khác (401)', () => {
    sessionStore.endAfterPasswordChange();
    expect(sessionStore.passwordUpdated()).toBe(true);
    sessionStore.clear();
    expect(sessionStore.passwordUpdated()).toBe(false);

    sessionStore.endAfterPasswordChange();
    sessionStore.set(alias);
    expect(sessionStore.passwordUpdated()).toBe(false);
  });
});
