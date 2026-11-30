import { Navigate, type RouteObject, useLocation, useParams, useSearchParams } from 'react-router';
import { RequireSession } from '../auth/RequireSession';
import { parseMode } from './compose-state';
import { ComposeScreen } from './ComposeScreen';
import { ConversationScreen } from './ConversationScreen';
import { MailLayout } from './MailLayout';
import { SearchScreen } from './SearchScreen';
import { SignatureSettings } from './signature/SignatureSettings';
import { ThreadListScreen } from './ThreadListScreen';
import { mailStrings, parseView, viewPath } from './view-route';

// Vùng nội dung của view đang mở: tên view và danh sách hội thoại (TK-18).
function ViewScreen() {
  const { view } = useParams();
  const parsed = parseView(view);
  // SPEC-3/R-03, DSN-1/RZ-47: tên view lạ trở về Inbox; `/mail/inbox` cũng về `/inbox` để mỗi view có đúng một địa chỉ.
  if (view !== undefined && parsed === 'inbox') return <Navigate to={viewPath('inbox')} replace />;
  return (
    <>
      <h2 className="ui-visually-hidden">{mailStrings.viewLabels[parsed]}</h2>
      {/* key: mỗi view có trạng thái danh sách riêng, không khung hình nào hiện dòng của view cũ. */}
      <ThreadListScreen key={parsed} view={parsed} />
    </>
  );
}

// Hội thoại ở /mail/thread/:threadId, ?focus=<id thư> mở rộng chính thư đó (SPEC-3/R-09, DSN-1/RZ-53). Đường này dài hơn `/mail/:view?` nên không trùng tên view nào.
function ConversationRoute() {
  const { threadId = '' } = useParams();
  const [search] = useSearchParams();
  const { state } = useLocation() as { state: { view?: unknown } | null };
  const focus = search.get('focus') ?? undefined;
  // View của danh sách đã mở hội thoại: state của link, không có thì ?view= trong URL (tải lại trang chỉ còn URL), không có nữa hay view lạ thì Inbox.
  const view = parseView(typeof state?.view === 'string' ? state.view : (search.get('view') ?? undefined));
  // key: mỗi hội thoại hay link thư mới có trạng thái riêng.
  return <ConversationScreen key={`${threadId}?${view}&${focus ?? ''}`} threadId={threadId} focus={focus} view={view} />;
}

// DSN-1/API-77: Reply, Reply all, Forward ở /mail/compose/:messageId?mode=; thư mới ở /mail/compose.
function ComposeRoute() {
  const { messageId } = useParams();
  const [search] = useSearchParams();
  const mode = parseMode(search.get('mode'));
  // key: mỗi thư gốc hay mode mới là một bản soạn mới (idempotencyKey mới).
  return <ComposeScreen key={`${messageId ?? ''}?${mode}`} messageId={messageId} mode={mode} />;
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
          { path: '/mail/thread/:threadId', element: <ConversationRoute /> },
          // Đứng trước `/mail/:view?` để `search` không bị coi là tên view (parseView sẽ đưa về Inbox).
          { path: '/mail/search', element: <SearchScreen /> },
          // SPEC-3/R-33: Cài đặt → Chữ ký, mở từ menu tài khoản; đứng trước `/mail/:view?`.
          { path: '/mail/signature', element: <SignatureSettings /> },
          { path: '/mail/compose/:messageId?', element: <ComposeRoute /> },
          { path: '/mail/:view?', element: <ViewScreen /> },
        ],
      },
    ],
  },
];
