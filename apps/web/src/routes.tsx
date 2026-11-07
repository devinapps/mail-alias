import { Link, type RouteObject } from 'react-router';
import { AccountsPage } from './admin/accounts/AccountsPage';
import { AdminLayout } from './admin/AdminLayout';
import { HubsPage } from './admin/hubs/HubsPage';
import { AuditPage } from './admin/AuditPage';
import { ChangePasswordPage } from './auth/ChangePasswordPage';
import { LoginPage } from './auth/LoginPage';
import { HomeRedirect, RedirectIfSignedIn, RequireSession } from './auth/RequireSession';
import { SecurityHistoryPage } from './auth/SecurityHistoryPage';
import { useStrings } from './i18n';

// Chỗ giữ chỗ: Inbox thật do PLAN của mail.
const InboxPage = () => <h1>{useStrings().inbox.title}</h1>;
export function AdminPage() {
  const strings = useStrings();
  return (
    <main className="admin-home">
      <h1>{strings.admin.title}</h1>
      <div className="admin-cards">
        <Link className="admin-card" to="/admin/accounts">
          {strings.admin.accountsLink}
        </Link>
        <Link className="admin-card" to="/admin/hubs">
          {strings.admin.hubsLink}
        </Link>
        <Link className="admin-card" to="/admin/audit">
          {strings.admin.auditLink}
        </Link>
      </div>
    </main>
  );
}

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
  {
    element: <RequireSession role="admin" />,
    children: [
      {
        element: <AdminLayout />,
        children: [
          { path: '/admin', element: <AdminPage /> },
          { path: '/admin/audit', element: <AuditPage /> },
          { path: '/admin/accounts', element: <AccountsPage /> },
          { path: '/admin/hubs', element: <HubsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <HomeRedirect /> },
];
