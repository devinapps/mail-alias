import { useEffect, useState } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { calendarRoutes } from './calendar/calendar-routes';
import { driveRoutes } from './drive/drive-routes';
import { mailRoutes } from './mail/mail-routes';
import { routes } from './routes';
import { startThemeColor } from './ui/theme-color';

export function App() {
  // Route mail đứng trước để `/inbox` là khung mail, không phải chỗ giữ chỗ của routes.tsx.
  const [router] = useState(() => createBrowserRouter([...mailRoutes, ...calendarRoutes, ...driveRoutes, ...routes]));
  // PLAN-11/TK-03, SPEC-12/R-04: thẻ theme-color theo giao diện đang áp dụng và route.
  useEffect(() => startThemeColor(router), [router]);
  return <RouterProvider router={router} />;
}
