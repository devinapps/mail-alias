import type { RouteObject } from 'react-router';
import { HomeRedirect, RedirectIfSignedIn, RequireSession } from './auth/RequireSession';
import { strings } from './i18n/vi';

// Chỗ giữ chỗ: trang đăng nhập thật do PLAN-2/TK-21, Inbox thật do PLAN của mail.
const LoginPage = () => <h1>{strings.login.title}</h1>;
const InboxPage = () => <h1>{strings.inbox.title}</h1>;
const AdminPage = () => <h1>{strings.admin.title}</h1>;

export const routes: RouteObject[] = [
  {
    path: '/login',
    element: (
      <RedirectIfSignedIn>
        <LoginPage />
      </RedirectIfSignedIn>
    ),
  },
  { element: <RequireSession role="alias" />, children: [{ path: '/inbox', element: <InboxPage /> }] },
  { element: <RequireSession role="admin" />, children: [{ path: '/admin', element: <AdminPage /> }] },
  { path: '*', element: <HomeRedirect /> },
];
