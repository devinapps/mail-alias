import { Calendar, HardDrive, Mail, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import './ui.css';

// SPEC-5/R-17 (SRC-149#L61): bộ chuyển ứng dụng ở thanh trên, icon lucide 18px với nhãn bên phải, tên khi di chuột; mục đang mở nền accent-soft.
// Không có landmark riêng: AppShell đặt nó trong <nav> của mình.
const apps: ReadonlyArray<{ to: string; key: 'mail' | 'calendar' | 'drive'; Icon: LucideIcon; prefixes: readonly string[] }> = [
  // SPEC-5/AC-130: Đổi mật khẩu và Lịch sử bảo mật của alias nằm trong khung Thư nên mục Thư là mục đang mở ở hai trang này (nhánh admin ở dưới tách riêng, ASM-37).
  { to: '/inbox', key: 'mail', Icon: Mail, prefixes: ['/inbox', '/mail', '/change-password', '/security-history'] },
  { to: '/calendar', key: 'calendar', Icon: Calendar, prefixes: ['/calendar'] },
  { to: '/drive', key: 'drive', Icon: HardDrive, prefixes: ['/drive'] },
];

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

// SPEC-6/R-01 (ASM-37): Đổi mật khẩu và Lịch sử bảo mật của admin nằm trong khung quản trị nên "Quản trị" vẫn là mục đang mở ở hai trang này.
const adminFrame = (pathname: string) => within(pathname, '/admin') || within(pathname, '/change-password') || within(pathname, '/security-history');

// SPEC-6/R-01 (ASM-28): chú thích UI-64 của ba mục mờ. `open` là phần hiện do bấm, chạm hay focus ở thanh dưới; rê chuột và focus ở bộ chuyển ứng dụng do CSS lo.
// Khi đang hiện: nhấn Esc, focus rời ba mục, đổi trang hay bấm ra ngoài thì tắt; cú bấm đầu tiên vào mọi phần tử ngoài thanh trên chỉ tắt, không kích hoạt gì.
const DISABLED = '.app-nav-item-disabled, .app-nav-note';
const POPUP = '[role="dialog"], [aria-modal="true"], dialog[open]';
function useAdminNote(pathname: string) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const swallow = useRef(false);
  const set = (value: boolean) => {
    openRef.current = value;
    setOpen(value);
  };
  useEffect(() => {
    if (openRef.current) {
      openRef.current = false;
      setOpen(false);
    }
  }, [pathname]);
  useEffect(() => {
    // pointerdown báo trước cho click (focus có thể làm tắt dòng trước khi click tới): cú bấm này là cú bấm chỉ để tắt dòng.
    const down = (event: Event) => {
      const target = event.target as Element;
      swallow.current = false;
      // SPEC-6/R-01: chính dòng chú thích cũng là "phần tử" mà cú bấm đầu chỉ tắt; chỉ ba mục mờ được bỏ qua.
      if (!openRef.current || target.closest?.('.app-nav-item-disabled')) return;
      if (target.closest?.('.session-bar')) set(false);
      else swallow.current = true;
    };
    // SPEC-6/R-01 (ASM-28): chặn mặc định của mousedown để cú bấm đầu không đưa focus vào ô nhập (bàn phím di động) hay mở <select>.
    const mouseDown = (event: Event) => {
      if (swallow.current) event.preventDefault();
    };
    // Chạm để cuộn bị huỷ: cờ không được treo sang lần bấm sau.
    const cancel = () => {
      swallow.current = false;
    };
    const click = (event: Event) => {
      if (!swallow.current) return;
      swallow.current = false;
      event.preventDefault();
      event.stopPropagation();
      set(false);
    };
    const key = (event: KeyboardEvent) => {
      swallow.current = false;
      if (event.key === 'Escape') set(false);
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('mousedown', mouseDown, true);
    document.addEventListener('pointercancel', cancel, true);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('mousedown', mouseDown, true);
      document.removeEventListener('pointercancel', cancel, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  return {
    open,
    show: () => {
      if (!document.querySelector(POPUP)) set(true);
    },
    hide: () => set(false),
  };
}

export function AppNav() {
  const { pathname } = useLocation();
  const labels = useStrings().nav;
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const isAdmin = state.kind === 'active' && state.session.role === 'admin';
  const hintId = useId();
  const note = useAdminNote(pathname);

  // SPEC-6/R-01: phiên admin thấy cả bốn icon; Hộp thư, Lịch, Drive mờ, không mở trang nào, vẫn nhận focus, chú thích UI-64 khi rê chuột, focus, chạm hay bấm.
  if (isAdmin) {
    return (
      <div className="app-nav">
        {apps.map(({ to, key, Icon }) => (
          <span
            key={to}
            role="link"
            tabIndex={0}
            aria-disabled="true"
            aria-describedby={hintId}
            className="app-nav-item app-nav-item-disabled"
            onClick={note.show}
            // Ở thanh dưới focus bàn phím hiện dòng; focus sang mục mờ khác thì dòng giữ, sang chỗ khác thì tắt (ở bộ chuyển ứng dụng CSS lo).
            onFocus={(event) => event.currentTarget.closest('.app-bottom-nav') && note.show()}
            onBlur={(event) => {
              const next = event.relatedTarget as Element | null;
              if (next && !next.closest(DISABLED)) note.hide();
            }}
          >
            <span className="app-nav-icon">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span className="app-nav-label">{labels[key]}</span>
          </span>
        ))}
        <span id={hintId} role="tooltip" className="app-nav-note" data-open={note.open || undefined}>
          {labels.adminNoApps}
        </span>
        {/* SPEC-6/R-12: mục "Quản trị" mở /admin/accounts; là mục đang mở khi ở khung quản trị. */}
        <Link to="/admin/accounts" title={labels.admin} className="app-nav-item" aria-current={adminFrame(pathname) ? 'page' : undefined}>
          <span className="app-nav-icon">
            <ShieldCheck size={18} aria-hidden="true" />
          </span>
          <span className="app-nav-label">{labels.admin}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="app-nav">
      {apps.map(({ to, key, Icon, prefixes }) => (
        <Link key={to} to={to} title={labels[key]} className="app-nav-item" aria-current={prefixes.some((prefix) => within(pathname, prefix)) ? 'page' : undefined}>
          <span className="app-nav-icon">
            <Icon size={18} aria-hidden="true" />
          </span>
          <span className="app-nav-label">{labels[key]}</span>
        </Link>
      ))}
    </div>
  );
}
