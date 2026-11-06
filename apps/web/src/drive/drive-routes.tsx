import type { RouteObject } from 'react-router';
import { RequireSession } from '../auth/RequireSession';
import { DriveScreen } from './DriveScreen';

// SPEC-9/F-01: Drive của alias ở /drive; ?view=folder|recent|starred|trash&folder=<id>&q=<từ tìm> giữ trạng thái.
export const driveRoutes: RouteObject[] = [
  {
    element: <RequireSession role="alias" />,
    children: [{ path: '/drive', element: <DriveScreen /> }],
  },
];
