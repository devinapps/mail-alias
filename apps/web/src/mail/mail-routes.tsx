import { Navigate, type RouteObject, useParams } from 'react-router';
import { RequireSession } from '../auth/RequireSession';
import { MailLayout } from './MailLayout';
import { mailStrings, parseView, viewPath } from './view-route';

// Chỗ của màn hình danh sách (TK-18): hiện tên view đang mở.
function ViewScreen() {
  const { view } = useParams();
  const parsed = parseView(view);
  // SPEC-3/R-03, DSN-1/RZ-47: tên view lạ trở về Inbox; `/mail/inbox` cũng về `/inbox` để mỗi view có đúng một địa chỉ.
  if (view !== undefined && parsed === 'inbox') return <Navigate to={viewPath('inbox')} replace />;
  return <h2>{mailStrings.viewLabels[parsed]}</h2>;
}

// App.tsx đặt các route này trước `routes` để `/inbox` dùng khung mail thay cho chỗ giữ chỗ trong routes.tsx (react-router lấy route khớp đầu tiên khi cùng điểm).
export const mailRoutes: RouteObject[] = [
  {
    element: <RequireSession role="alias" />,
    children: [
      {
        element: <MailLayout />,
        children: [
          { path: '/inbox', element: <ViewScreen /> },
          { path: '/mail/:view?', element: <ViewScreen /> },
        ],
      },
    ],
  },
];
