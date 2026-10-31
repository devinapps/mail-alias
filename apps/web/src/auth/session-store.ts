import { apiFetch, onUnauthorized } from '../api/client';

export type Role = 'alias' | 'admin';

export interface Session {
  address: string;
  displayName: string;
  role: Role;
}

// `unknown`: chưa hỏi máy chủ (vừa tải trang); `anonymous`: máy chủ xác nhận không có phiên.
export type SessionState = { kind: 'unknown' } | { kind: 'anonymous' } | { kind: 'active'; session: Session };

type Listener = () => void;

// DSN-1/RZ-09: dữ liệu phiên chỉ nằm trong bộ nhớ của trang (không localStorage hay sessionStorage), nên xóa khỏi đây là xóa hết.
function createSessionStore() {
  let state: SessionState = { kind: 'unknown' };
  const listeners = new Set<Listener>();
  const update = (next: SessionState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    set: (session: Session) => update({ kind: 'active', session }),
    clear: () => update({ kind: 'anonymous' }),
    reset: () => update({ kind: 'unknown' }),
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const sessionStore = createSessionStore();

// SPEC-1/R-05: 401 ở bất kỳ request nào xóa địa chỉ, tên hiển thị và vai trò đã lưu.
onUnauthorized(() => sessionStore.clear());

let restoring: Promise<void> | undefined;

// Sau khi tải lại trang bộ nhớ trống: hỏi máy chủ phiên hiện tại (DSN-1/API-03). Lỗi mạng coi như chưa đăng nhập.
export function restoreSession(): Promise<void> {
  restoring ??= (async () => {
    try {
      const response = await apiFetch('/api/auth/session');
      if (!response.ok) return sessionStore.clear();
      const { address, displayName, role } = (await response.json()) as Session;
      sessionStore.set({ address, displayName, role });
    } catch {
      sessionStore.clear();
    } finally {
      restoring = undefined;
    }
  })();
  return restoring;
}

// SPEC-1/R-09, SPEC-1/R-06: chỉ xóa dữ liệu phiên sau khi máy chủ xác nhận (204; 401 cũng là "không còn phiên"). Lỗi khác ném ra, phiên giữ nguyên.
export async function logout(): Promise<void> {
  const response = await apiFetch('/api/auth/logout', { method: 'POST' });
  if (response.status !== 204 && response.status !== 401) throw new Error(`Đăng xuất thất bại (${response.status})`);
  sessionStore.clear();
}
