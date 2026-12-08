import { useRef } from 'react';
import { Navigate, type RouteObject, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import { RequireSession } from '../auth/RequireSession';
import { parseMode } from './compose-state';
import { ComposeScreen } from './ComposeScreen';
import { ConversationScreen } from './ConversationScreen';
import { MailLayout, type MailOutletContext, threadView } from './MailLayout';
import { SearchScreen } from './SearchScreen';
import { SignatureSettings } from './signature/SignatureSettings';
import { conversationPath } from './conversation-state';
import { parseView, viewPath } from './view-route';

// Cột danh sách của view đang mở do MailLayout dựng (giữ danh sách khi mở thư); route chỉ chuẩn hóa địa chỉ view.
function ViewScreen() {
  const { view } = useParams();
  const { pathname } = useLocation();
  // SPEC-5/R-01: /mail không phải địa chỉ view; về /inbox để Inbox được chọn ở sidebar và hàng chọn view (SPEC-5/AC-01, AC-02, DSN-1/RZ-47).
  if (/^\/mail\/?$/.test(pathname)) return <Navigate to={viewPath('inbox')} replace />;
  // SPEC-3/R-03, DSN-1/RZ-47: tên view lạ trở về Inbox; `/mail/inbox` cũng về `/inbox` để mỗi view có đúng một địa chỉ.
  if (view !== undefined && parseView(view) === 'inbox') return <Navigate to={viewPath('inbox')} replace />;
  return null;
}

// Hội thoại ở /mail/thread/:threadId, ?focus=<id thư> mở rộng chính thư đó (SPEC-3/R-09, DSN-1/RZ-53), ?view=<view> là view của cột danh sách (SPEC-5/R-01, SRC-152#L18). Đường này dài hơn `/mail/:view?` nên không trùng tên view nào.
function ConversationRoute() {
  const { threadId = '' } = useParams();
  const [params] = useSearchParams();
  const { search, state } = useLocation();
  const navigate = useNavigate();
  const { actions, onRead } = useOutletContext<MailOutletContext>();
  const urlFocus = params.get('focus') ?? undefined;
  const view = threadView(search);
  // SPEC-5/R-01 (AC-157): bấm dòng thì sau khi hội thoại tải xong, ?focus= được ghi bằng thay thế là id thư mới nhất của view. Giá trị tự ghi không đổi khóa hay
  // tải lại hội thoại (ConversationScreen vẫn coi như chưa có focus); link và F5 mang focus thì dùng như cũ.
  const written = useRef<string | undefined>(undefined);
  const key = `${threadId}?${view}&`;
  const own = written.current === `${key}${urlFocus}`;
  const focus = own ? undefined : urlFocus;
  const resolveFocus = (state as { resolveFocus?: boolean } | null)?.resolveFocus === true;
  const onNewest = resolveFocus && urlFocus === undefined
    ? (messageId: string) => {
        written.current = `${key}${messageId}`;
        navigate(conversationPath(threadId, messageId, view), { replace: true, state });
      }
    : undefined;
  // key: mỗi hội thoại hay link thư mới có trạng thái riêng.
  return <ConversationScreen key={`${key}${focus ?? ''}`} threadId={threadId} focus={focus} view={view} actions={actions} onRead={onRead} onNewest={onNewest} />;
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
