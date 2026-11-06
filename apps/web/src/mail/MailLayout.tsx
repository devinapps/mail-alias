import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { onMailForbidden } from './api';
import { composePath } from './compose-state';
import { Archive, Inbox, type LucideIcon, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { AppNav } from '../ui/AppNav';
import { type MailView, mailStrings, mailViews, viewPath } from './view-route';
import './mail-layout.css';

const viewIcons: Record<MailView, LucideIcon> = { inbox: Inbox, sent: Send, spam: ShieldAlert, trash: Trash2, imported: Archive };

// Khung màn hình mail: tiêu đề, điều hướng năm view, vùng nội dung của view.
// Đường thật của phiên admin là guard (RequireSession role="alias" trong mail-routes) chuyển về /admin trước khi khung này mount.
// 403 của API mail: thông báo admin không có hộp thư (SPEC-3/R-29) chỉ là lưới an toàn phía client khi API từ chối mà phiên vẫn là admin,
// thay cả khung; phiên alias thì đó là lỗi chung, giữ điều hướng và cho thử lại. Cả hai chỉ có hiệu lực tới khi đổi route.
export function MailLayout() {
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

  return (
    <main className="mail-shell">
      <h1 className="mail-title">{strings.inbox.title}</h1>
      {forbidden && isAdmin ? (
        <p role="alert" className="mail-content">
          {mailStrings.adminNoMailbox}
        </p>
      ) : (
        <>
          {/* SPEC-3/AC-53: lối vào tìm thư; đứng ngoài <nav> năm view (T-03). SPEC-5/R-01, R-12: ô nhập ở trên cùng, Enter thì tìm. */}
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
          <nav aria-label={mailStrings.navLabel} className="mail-nav">
            {/* SRC-60#L22: AppNav (Hộp thư, Lịch, Drive) trên cùng thanh bên; SPEC-8/F-06, SPEC-9/F-01: lối vào Lịch, Drive.
                SRC-61#L24: nút Soạn thư ngay dưới mục "Hộp thư", trước năm view (mục con của "Hộp thư").
                Thanh dưới (mobile) ẩn mục "Hộp thư", Soạn thư là nút nổi, Lịch và Drive đứng sau năm view theo thứ tự DOM. */}
            <AppNav>
              <Link to={composePath()} className="mail-compose">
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
            </AppNav>
          </nav>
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
        </>
      )}
    </main>
  );
}
