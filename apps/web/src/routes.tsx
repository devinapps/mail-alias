import { Navigate, type RouteObject } from 'react-router';
import { AccountsPage } from './admin/accounts/AccountsPage';
import { AdminLayout } from './admin/AdminLayout';
import { AnnouncementsPage } from './admin/announcements/AnnouncementsPage';
import { ConversionsPage } from './admin/conversions/ConversionsPage';
import { HubsPage } from './admin/hubs/HubsPage';
import { ReconciliationPage } from './admin/reconciliation/ReconciliationPage';
import { UpgradesPage } from './admin/upgrades/UpgradesPage';
import { AuditPage } from './admin/AuditPage';
import { ChangePasswordPage } from './auth/ChangePasswordPage';
import { LoginPage } from './auth/LoginPage';
import { HomeRedirect, RedirectIfSignedIn, RequireSession } from './auth/RequireSession';
import { SecurityHistoryPage } from './auth/SecurityHistoryPage';
import { useStrings } from './i18n';

// Chỗ giữ chỗ: Inbox thật do PLAN của mail.
const InboxPage = () => <h1>{useStrings().inbox.title}</h1>;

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
          // SPEC-6/R-12: /admin chuyển thẳng tới /admin/accounts, không có trang chủ hay thẻ.
          { path: '/admin', element: <Navigate to="/admin/accounts" replace /> },
          { path: '/admin/audit', element: <AuditPage /> },
          { path: '/admin/accounts', element: <AccountsPage /> },
          { path: '/admin/hubs', element: <HubsPage /> },
          { path: '/admin/upgrades', element: <UpgradesPage /> },
          { path: '/admin/conversions', element: <ConversionsPage /> },
          { path: '/admin/announcements', element: <AnnouncementsPage /> },
          { path: '/admin/reconciliation', element: <ReconciliationPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <HomeRedirect /> },
];
