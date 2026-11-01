import { useState } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AccountsPage } from './admin/accounts/AccountsPage';
import { RequireSession } from './auth/RequireSession';
import { mailRoutes } from './mail/mail-routes';
import { routes } from './routes';

// PLAN-3/TK-24: routes.tsx ngoài Files của task nên route admin tài khoản đăng ký ở đây, cùng guard vai trò admin.
const adminAccountRoutes = [{ element: <RequireSession role="admin" />, children: [{ path: '/admin/accounts', element: <AccountsPage /> }] }];

export function App() {
  // Route mail đứng trước để `/inbox` là khung mail, không phải chỗ giữ chỗ của routes.tsx.
  const [router] = useState(() => createBrowserRouter([...mailRoutes, ...adminAccountRoutes, ...routes]));
  return <RouterProvider router={router} />;
}
