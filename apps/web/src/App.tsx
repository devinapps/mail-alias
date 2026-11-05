import { useState } from 'react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { calendarRoutes } from './calendar/calendar-routes';
import { mailRoutes } from './mail/mail-routes';
import { routes } from './routes';

export function App() {
  // Route mail đứng trước để `/inbox` là khung mail, không phải chỗ giữ chỗ của routes.tsx.
  const [router] = useState(() => createBrowserRouter([...mailRoutes, ...calendarRoutes, ...routes]));
  return <RouterProvider router={router} />;
}
