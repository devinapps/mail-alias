import { apiFetch, onUnauthorized } from '../api/client';
import { currentStrings } from '../i18n';

export type Role = 'alias' | 'admin';

// DSN-1/API-03: câu đã dựng sẵn bằng tiếng Việt theo múi giờ công ty.
export interface ResetNotice {
  adminAddress: string;
  at: string;
  text: string;
}

export interface Session {
  address: string;
  displayName: string;
  role: Role;
  mustChangePassword: boolean;
  resetNotices: readonly ResetNotice[];
}

// `unknown`: chưa hỏi máy chủ (vừa tải trang); `anonymous`: máy chủ xác nhận không có phiên (401); `unavailable`: hỏi mà không có câu trả lời
// dùng được (mất kết nối, 5xx), chưa biết có phiên hay không nên không đẩy người dùng ra đăng nhập.
export type SessionState = { kind: 'unknown' } | { kind: 'anonymous' } | { kind: 'unavailable' } | { kind: 'active'; session: Session };

type Listener = () => void;

// DSN-1/RZ-09: dữ liệu phiên chỉ nằm trong bộ nhớ của trang (không localStorage hay sessionStorage), nên xóa khỏi đây là xóa hết.
function createSessionStore() {
  let state: SessionState = { kind: 'unknown' };
  let passwordUpdated = false;
  const listeners = new Set<Listener>();
  const update = (next: SessionState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    set: (session: Session) => {
      passwordUpdated = false;
      update({ kind: 'active', session });
    },
    clear: () => {
      passwordUpdated = false;
      update({ kind: 'anonymous' });
    },
    // SPEC-1/R-10: đổi mật khẩu xong, máy chủ đã thu hồi mọi phiên; trang đăng nhập hiện câu "Mật khẩu đã được cập nhật" tới lần đăng nhập kế.
    endAfterPasswordChange: () => {
      passwordUpdated = true;
      update({ kind: 'anonymous' });
    },
    passwordUpdated: () => passwordUpdated,
    markUnavailable: () => update({ kind: 'unavailable' }),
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

// Sau khi tải lại trang bộ nhớ trống: hỏi máy chủ phiên hiện tại (DSN-1/API-03). Chỉ 401 nghĩa là chưa đăng nhập (apiFetch đã xóa kho); lỗi khác
// là `unavailable`. Kết quả đến muộn không ghi đè trạng thái mà request khác (đăng nhập, 401) đã đặt trong lúc chờ.
export function restoreSession(): Promise<void> {
  restoring ??= (async () => {
    sessionStore.reset();
    try {
      const response = await apiFetch('/api/auth/session');
      if (!response.ok) {
        if (sessionStore.get().kind === 'unknown') sessionStore.markUnavailable();
        return;
      }
      const { address, displayName, role, mustChangePassword, resetNotices } = (await response.json()) as Session;
      if (sessionStore.get().kind === 'unknown') sessionStore.set({ address, displayName, role, mustChangePassword, resetNotices });
    } catch {
      if (sessionStore.get().kind === 'unknown') sessionStore.markUnavailable();
    } finally {
      restoring = undefined;
    }
  })();
  return restoring;
}

// SPEC-1/R-09, SPEC-1/R-06: chỉ xóa dữ liệu phiên sau khi máy chủ xác nhận (204; 401 cũng là "không còn phiên"). Lỗi khác ném ra, phiên giữ nguyên.
export async function logout(): Promise<void> {
  const response = await apiFetch('/api/auth/logout', { method: 'POST' });
  if (response.status !== 204 && response.status !== 401) throw new Error(currentStrings().logout.failedStatus(response.status));
  sessionStore.clear();
}
