import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import { onMailForbidden } from './api';
import { composePath } from './compose-state';
import { Archive, Inbox, type LucideIcon, Plus, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { AppShell } from '../ui/AppShell';
import { type MailView, mailViews, viewPath } from './view-route';
import './mail-layout.css';

const viewIcons: Record<MailView, LucideIcon> = { inbox: Inbox, sent: Send, spam: ShieldAlert, trash: Trash2, imported: Archive };

// SPEC-5/R-17: cột menu của Hộp thư: nút "Soạn thư" rồi năm view (cũng dùng ở Đổi mật khẩu và Lịch sử bảo mật).
export function MailMenu() {
  const mailStrings = useStrings().mailView;
  const strings = useStrings();
  return (
    <>
      <Link to={composePath()} className="app-create">
        <Plus size={20} aria-hidden="true" />
        {strings.compose.link}
      </Link>
      {/* SRC-39 nav w1280: mỗi view có icon. */}
      <div role="group" aria-label={strings.inbox.title} className="mail-nav-group">
        {mailViews.map((view) => {
          const Icon = viewIcons[view];
          return (
            <NavLink key={view} to={viewPath(view)} end>
              <Icon size={18} aria-hidden="true" />
              {mailStrings.viewLabels[view]}
            </NavLink>
          );
        })}
      </div>
    </>
  );
}

// SPEC-5/R-17: Đổi mật khẩu và Lịch sử bảo mật của alias nằm trong khung ba cột với menu của Hộp thư, thanh trên không có ô tìm.
// Phiên bị buộc đổi mật khẩu (chỉ có thanh trên) và admin (khung quản trị riêng) giữ thanh phiên của guard.
export function MailFrame({ children }: { children: ReactNode }) {
  const mailStrings = useStrings().mailView;
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  if (state.kind !== 'active' || state.session.role !== 'alias' || state.session.mustChangePassword) return children;
  return (
    <AppShell menuLabel={mailStrings.navLabel} menu={<MailMenu />}>
      {children}
    </AppShell>
  );
}

// Khung màn hình mail trong AppShell: tiêu đề, vùng nội dung của view; cột menu là MailMenu.
// Đường thật của phiên admin là guard (RequireSession role="alias" trong mail-routes) chuyển về /admin trước khi khung này mount.
// 403 của API mail: thông báo admin không có hộp thư (SPEC-3/R-29) chỉ là lưới an toàn phía client khi API từ chối mà phiên vẫn là admin,
// thay cả khung; phiên alias thì đó là lỗi chung, giữ điều hướng và cho thử lại. Cả hai chỉ có hiệu lực tới khi đổi route.
export function MailLayout() {
  const mailStrings = useStrings().mailView;
  const strings = useStrings();
  const [forbidden, setForbidden] = useState(false);
  const { key, pathname, search } = useLocation();
  const navigate = useNavigate();
  // SPEC-5/R-12: ô tìm giữ từ khóa khi đang xem kết quả; sang view khác thì trống.
  const [query, setQuery] = useState('');
  useEffect(() => {
    setQuery(pathname === '/mail/search' ? (new URLSearchParams(search).get('q') ?? '') : '');
  }, [pathname, search]);
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed === '') return;
    navigate(`/mail/search?${new URLSearchParams({ q: trimmed }).toString()}`);
  };
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const isAdmin = state.kind === 'active' && state.session.role === 'admin';

  useEffect(() => {
    setForbidden(false);
    return onMailForbidden(() => setForbidden(true));
  }, [key]);

  // SPEC-3/R-29: thông báo admin không có hộp thư thay cả khung (không có cột icon, cột menu hay nút Soạn thư).
  if (forbidden && isAdmin)
    return (
      <main className="mail-shell">
        <h1 className="mail-title app-title">{strings.inbox.title}</h1>
        <p role="alert" className="mail-content">
          {mailStrings.adminNoMailbox}
        </p>
      </main>
    );

  return (
    <AppShell
      menuLabel={mailStrings.navLabel}
      menu={<MailMenu />}
      search={
        // SPEC-3/AC-53, SPEC-5/R-12, R-17: ô "Tìm thư" ở thanh trên, ngoài cột menu; Enter thì tìm.
        <form role="search" className="mail-search" data-testid="mail-search" onSubmit={submitSearch}>
          <input
            type="search"
            aria-label={strings.mailSearch.link}
            placeholder={strings.mailSearch.link}
            maxLength={strings.mailSearch.maxLength + 1}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
      }
    >
      <main className="mail-shell">
        {/* SRC-75: không hiện tiêu đề phía trên danh sách; giữ cho trình đọc màn hình. */}
        <h1 className="ui-visually-hidden">{strings.inbox.title}</h1>
        <div className="mail-content">
          {forbidden ? (
            <div role="alert">
              <p>{mailStrings.forbiddenGeneric}</p>
              <button type="button" onClick={() => setForbidden(false)}>
                {mailStrings.retry}
              </button>
            </div>
          ) : (
            <Outlet />
          )}
        </div>
      </main>
    </AppShell>
  );
}
