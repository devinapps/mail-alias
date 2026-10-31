import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { strings } from '../i18n/vi';
import { onMailForbidden } from './api';
import { mailStrings, mailViews, viewPath } from './view-route';

// Khung màn hình mail: tiêu đề, điều hướng năm view, vùng nội dung của view; phiên admin (403 của API mail) thay vùng nội dung bằng thông báo.
export function MailLayout() {
  const [forbidden, setForbidden] = useState(false);
  useEffect(() => onMailForbidden(() => setForbidden(true)), []);

  return (
    <main>
      <h1>{strings.inbox.title}</h1>
      {forbidden ? (
        <p role="alert">{mailStrings.adminNoMailbox}</p>
      ) : (
        <>
          <nav aria-label={mailStrings.navLabel}>
            {mailViews.map((view) => (
              <NavLink key={view} to={viewPath(view)} end>
                {mailStrings.viewLabels[view]}
              </NavLink>
            ))}
          </nav>
          <Outlet />
        </>
      )}
    </main>
  );
}
