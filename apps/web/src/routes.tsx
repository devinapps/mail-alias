import { Link, type RouteObject } from 'react-router';
import { AccountsPage } from './admin/accounts/AccountsPage';
import { AuditPage } from './admin/AuditPage';
import { ChangePasswordPage } from './auth/ChangePasswordPage';
import { LoginPage } from './auth/LoginPage';
import { HomeRedirect, RedirectIfSignedIn, RequireSession } from './auth/RequireSession';
import { SecurityHistoryPage } from './auth/SecurityHistoryPage';
import { strings } from './i18n/vi';

// Chỗ giữ chỗ: Inbox thật do PLAN của mail.
const InboxPage = () => <h1>{strings.inbox.title}</h1>;
export const AdminPage = () => (
  <>
    <h1>{strings.admin.title}</h1>
    <Link to="/admin/audit">{strings.admin.auditLink}</Link>
    <Link to="/admin/accounts">{strings.admin.accountsLink}</Link>
  </>
);

export const routes: RouteObject[] = [
  {
    path: '/login',
    element: (
      <RedirectIfSignedIn>
        <LoginPage />
      </RedirectIfSignedIn>
    ),
  },
  {
    element: <RequireSession />,
    children: [
      { path: '/change-password', element: <ChangePasswordPage /> },
      { path: '/security-history', element: <SecurityHistoryPage /> },
    ],
  },
  { element: <RequireSession role="alias" />, children: [{ path: '/inbox', element: <InboxPage /> }] },
  { element: <RequireSession role="admin" />, children: [
      { path: '/admin', element: <AdminPage /> },
      { path: '/admin/audit', element: <AuditPage /> },
      { path: '/admin/accounts', element: <AccountsPage /> },
    ],
  },
  { path: '*', element: <HomeRedirect /> },
];
