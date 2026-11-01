import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { onMailForbidden } from './api';
import { composePath } from './compose-state';
import { mailStrings, mailViews, viewPath } from './view-route';
import './mail-layout.css';

// Khung màn hình mail: tiêu đề, điều hướng năm view, vùng nội dung của view.
// Đường thật của phiên admin là guard (RequireSession role="alias" trong mail-routes) chuyển về /admin trước khi khung này mount.
// 403 của API mail: thông báo admin không có hộp thư (SPEC-3/R-29) chỉ là lưới an toàn phía client khi API từ chối mà phiên vẫn là admin,
// thay cả khung; phiên alias thì đó là lỗi chung, giữ điều hướng và cho thử lại. Cả hai chỉ có hiệu lực tới khi đổi route.
export function MailLayout() {
  const [forbidden, setForbidden] = useState(false);
  const { key } = useLocation();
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
          {/* SPEC-3/AC-53: lối vào màn hình tìm; đứng ngoài <nav> năm view (T-03). SPEC-5/R-01: dạng ô tìm kiếm ở trên cùng. */}
          <Link to="/mail/search" className="mail-search" data-testid="mail-search">
            {strings.mailSearch.link}
          </Link>
          <nav aria-label={mailStrings.navLabel} className="mail-nav">
            {mailViews.map((view) => (
              <NavLink key={view} to={viewPath(view)} end>
                {mailStrings.viewLabels[view]}
              </NavLink>
            ))}
          </nav>
          <Link to={composePath()} className="mail-compose">
            {strings.compose.link}
          </Link>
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
