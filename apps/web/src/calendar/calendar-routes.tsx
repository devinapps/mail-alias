import type { RouteObject } from 'react-router';
import { RequireSession } from '../auth/RequireSession';
import { CalendarScreen } from './CalendarScreen';

// DSN-2/CMP-09: màn hình lịch của alias ở /calendar; ?view=day|week|month&date=YYYY-MM-DD giữ view và ngày đang chọn,
// ?new=<giờ bắt đầu> và ?event=<id> do form và chi tiết sự kiện (PLAN-9/TK-19) đọc.
export const calendarRoutes: RouteObject[] = [
  {
    element: <RequireSession role="alias" />,
    children: [{ path: '/calendar', element: <CalendarScreen /> }],
  },
];
