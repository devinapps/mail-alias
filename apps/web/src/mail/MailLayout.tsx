import { type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import { onMailForbidden } from './api';
import { composePath } from './compose-state';
import { Archive, Inbox, type LucideIcon, Plus, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { AppShell } from '../ui/AppShell';
import { FloatingAction } from '../ui/FloatingAction';
import { ViewRow } from '../ui/ViewRow';
import { ThreadListScreen } from './ThreadListScreen';
import { type MailView, mailViews, parseView, viewPath } from './view-route';
import './mail-layout.css';

const viewIcons: Record<MailView, LucideIcon> = { inbox: Inbox, sent: Send, spam: ShieldAlert, trash: Trash2, imported: Archive };

// SPEC-5/R-17: cột menu của Hộp thư: nút "Soạn thư" rồi năm view (cũng dùng ở Đổi mật khẩu và Lịch sử bảo mật).
export function MailMenu() {
  const mailStrings = useStrings().mailView;
  const strings = useStrings();
  return (
    <>
      <Link to={composePath()} className="app-create">
        <Plus size={20} aria-hidden="true" />
        {strings.compose.link}
      </Link>
      {/* SRC-39 nav w1280: mỗi view có icon. */}
      <div role="group" aria-label={strings.inbox.title} className="mail-nav-group">
        {mailViews.map((view) => {
          const Icon = viewIcons[view];
          return (
            <NavLink key={view} to={viewPath(view)} end>
              <Icon size={18} aria-hidden="true" />
              {mailStrings.viewLabels[view]}
            </NavLink>
          );
        })}
      </div>
    </>
  );
}

// SPEC-5/R-22 (RZ-25): dưới 768px nút "Soạn thư" là nút tròn nổi (bấm mở màn soạn thư); AppShell chỉ dựng nó ở dưới 768px.
function MailComposeFab() {
  return <FloatingAction label={useStrings().compose.link} icon={<Plus size={24} aria-hidden="true" />} to={composePath()} />;
}

// SPEC-5/R-22: hàng chọn view của Hộp thư dưới 768px, năm view như sidebar. Tên điều hướng là tên ứng dụng ("Hộp thư"), khác tên điều hướng của sidebar
// ("Các danh sách thư") để hai bố cục có hai landmark riêng (các test e2e của TK-38 đếm 0 điều hướng "Các danh sách thư" ở 375).
function MailViewRow() {
  const strings = useStrings();
  const mailStrings = strings.mailView;
  return <ViewRow label={strings.inbox.title} items={mailViews.map((view) => ({ to: viewPath(view), label: mailStrings.viewLabels[view] }))} />;
}

// SPEC-5/R-01 (SRC-152#L18): view của danh sách khi mở hội thoại: state của link, không có thì ?view= trong URL (tải lại trang chỉ còn URL),
// không có nữa hay view lạ thì Inbox. Dùng cho khung (cột danh sách) và route hội thoại.
export function threadView(state: unknown, search: string): MailView {
  const fromState = (state as { view?: unknown } | null)?.view;
  return parseView(typeof fromState === 'string' ? fromState : (new URLSearchParams(search).get('view') ?? undefined));
}

// SPEC-5/R-01, R-12, R-17: Hộp thư từ 768px là sidebar, cột danh sách rồi khung đọc; dưới 768px một cột.
// 'list': view (cột danh sách; khung đọc là Outlet), 'thread': hội thoại trong khung đọc, 'search': kết quả tìm ở cột danh sách,
// 'page': màn ngoài ba cột (soạn thư, chữ ký) chiếm cả vùng nội dung (ASM-06).
type Kind = 'list' | 'thread' | 'search' | 'page';
function kindOf(pathname: string): Kind {
  if (pathname.startsWith('/mail/thread/')) return 'thread';
  if (pathname === '/mail/search') return 'search';
  return /^\/mail\/(compose|signature)(\/|$)/.test(pathname) ? 'page' : 'list';
}

// Ngưỡng 768px của AppShell (AppShell giữ bản riêng, không xuất ra ngoài).
const WIDE = '(min-width: 768px)';
const wideQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : undefined);
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const query = wideQuery();
      query?.addEventListener('change', notify);
      return () => query?.removeEventListener('change', notify);
    },
    () => wideQuery()?.matches ?? true,
  );
}

// SPEC-3/AC-53, SPEC-5/R-12, R-17: ô "Tìm thư" ở thanh trên, ngoài cột menu; Enter thì tìm.
// Ô giữ từ khóa khi đang xem kết quả (từ 768px), sang view khác thì trống. Dưới 768px ô nằm trong thanh tìm phủ thanh trên, dựng lại mỗi lần mở:
// ASM-07 chỉ nói ô trên cùng ở 375 không hiện từ khóa; mặc định bảo thủ (chờ owner xác nhận): ô trống khi mở lại, từ khóa chỉ ở tiêu đề kết quả.
function MailSearchBox() {
  const strings = useStrings();
  const wide = useWide();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const shown = wide && pathname === '/mail/search' ? (new URLSearchParams(search).get('q') ?? '') : '';
  const [query, setQuery] = useState(shown);
  useEffect(() => setQuery(shown), [shown, pathname, search]);
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed === '') return;
    navigate(`/mail/search?${new URLSearchParams({ q: trimmed }).toString()}`);
  };
  return (
    <form role="search" className="mail-search" data-testid="mail-search" onSubmit={submitSearch}>
      <input
        type="search"
        aria-label={strings.mailSearch.link}
        placeholder={strings.mailSearch.link}
        maxLength={strings.mailSearch.maxLength + 1}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </form>
  );
}

// SPEC-5/R-17: Đổi mật khẩu và Lịch sử bảo mật của alias nằm trong khung ba cột với menu của Hộp thư, thanh trên không có ô tìm.
// Phiên bị buộc đổi mật khẩu (chỉ có thanh trên) và admin (khung quản trị riêng) giữ thanh phiên của guard.
export function MailFrame({ children }: { children: ReactNode }) {
  const mailStrings = useStrings().mailView;
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  if (state.kind !== 'active' || state.session.role !== 'alias' || state.session.mustChangePassword) return children;
  return (
    <AppShell menuLabel={mailStrings.navLabel} menu={<MailMenu />} bottomActions={<MailComposeFab />}>
      {children}
    </AppShell>
  );
}

// Khung màn hình mail trong AppShell: tiêu đề, vùng nội dung của view; cột menu là MailMenu.
// Đường thật của phiên admin là guard (RequireSession role="alias" trong mail-routes) chuyển về /admin trước khi khung này mount.
// 403 của API mail: thông báo admin không có hộp thư (SPEC-3/R-29) chỉ là lưới an toàn phía client khi API từ chối mà phiên vẫn là admin,
// thay cả khung; phiên alias thì đó là lỗi chung, giữ điều hướng và cho thử lại. Cả hai chỉ có hiệu lực tới khi đổi route.
export function MailLayout() {
  const mailStrings = useStrings().mailView;
  const strings = useStrings();
  const [forbidden, setForbidden] = useState(false);
  const { key, pathname, search, state: locationState } = useLocation();
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const isAdmin = state.kind === 'active' && state.session.role === 'admin';

  useEffect(() => {
    setForbidden(false);
    return onMailForbidden(() => setForbidden(true));
  }, [key]);

  const kind = kindOf(pathname);
  // SPEC-5/R-01, R-22: dưới 768px mở thư thì khung đọc phủ toàn màn hình; cột danh sách vẫn dựng (giữ trang đã tải, chỉ ẩn bằng CSS).
  const reading = kind === 'thread';
  const view = kind === 'thread' ? threadView(locationState, search) : parseView(/^\/mail\/([^/]+)$/.exec(pathname)?.[1]);

  // Rời hội thoại về danh sách thì dựng lại danh sách để dòng vừa đọc mất dấu chưa đọc và hội thoại đã chuyển đi không còn (SPEC-3/R-16, AC-30).
  // Danh sách đang hiện khi đọc (từ 768px) chưa tự cập nhật theo thư vừa mở, phần đó thuộc PLAN-6/TK-39.
  const [wasReading, setWasReading] = useState(reading);
  const [listRun, setListRun] = useState(0);
  if (wasReading !== reading) {
    setWasReading(reading);
    if (!reading) setListRun((n) => n + 1);
  }
  // SPEC-5/AC-55: quay lại từ thư thì tiêu điểm về dòng vừa mở. Danh sách dựng lại nên nhớ vị trí dòng và trả tiêu điểm khi dòng đó có mặt trở lại;
  // chỉ khi tiêu điểm chưa đi đâu khác (ví dụ vừa bấm view ở sidebar).
  const listPane = useRef<HTMLDivElement>(null);
  const lastRowIndex = useRef(-1);
  const rememberRow = (event: MouseEvent | KeyboardEvent) => {
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter') return;
    const row = (event.target as Element).closest('li.thread-row');
    if (row?.parentElement) lastRowIndex.current = Array.from(row.parentElement.children).indexOf(row);
  };
  useEffect(() => {
    const pane = listPane.current;
    const index = lastRowIndex.current;
    if (listRun === 0 || pane === null || index < 0) return;
    lastRowIndex.current = -1;
    const restore = () => {
      const row = pane.querySelectorAll<HTMLElement>('li.thread-row')[index];
      if (row === undefined) return false;
      if (document.activeElement === null || document.activeElement === document.body) row.focus();
      return true;
    };
    if (restore()) return;
    const observer = new MutationObserver(() => restore() && observer.disconnect());
    observer.observe(pane, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [listRun]);

  // SPEC-3/R-29: thông báo admin không có hộp thư thay cả khung (không có cột icon, cột menu hay nút Soạn thư).
  if (forbidden && isAdmin)
    return (
      <main className="mail-shell">
        <h1 className="mail-title app-title">{strings.inbox.title}</h1>
        <p role="alert" className="mail-content">
          {mailStrings.adminNoMailbox}
        </p>
      </main>
    );

  return (
    <AppShell
      menuLabel={mailStrings.navLabel}
      menu={<MailMenu />}
      search={<MailSearchBox />}
      // SPEC-5/R-22: hàng chọn view ở danh sách (ẩn khi đọc thư; màn soạn thư và chữ ký không có); nút Soạn thư nổi; thanh dưới và nút nổi ẩn khi đọc thư và ở /mail/compose.
      viewRow={kind === 'list' || kind === 'search' ? <MailViewRow /> : undefined}
      bottomActions={<MailComposeFab />}
      hideBottom={reading || /^\/mail\/compose(\/|$)/.test(pathname)}
    >
      <main className="mail-shell">
        {/* SRC-75: không hiện tiêu đề phía trên danh sách; giữ cho trình đọc màn hình. */}
        <h1 className="ui-visually-hidden">{strings.inbox.title}</h1>
        {forbidden ? (
          <div role="alert" className="mail-content">
            <p>{mailStrings.forbiddenGeneric}</p>
            <button type="button" onClick={() => setForbidden(false)}>
              {mailStrings.retry}
            </button>
          </div>
        ) : kind === 'page' ? (
          <div className="mail-content">
            <Outlet />
          </div>
        ) : (
          <div className="mail-split" data-reading={reading}>
            <div ref={listPane} className="mail-list-pane" onClickCapture={rememberRow} onKeyDownCapture={rememberRow}>
              {kind === 'search' ? (
                <Outlet />
              ) : (
                <>
                  <h2 className="ui-visually-hidden">{mailStrings.viewLabels[view]}</h2>
                  {/* key: mỗi view (và mỗi lần quay về từ hội thoại) có trạng thái danh sách riêng, không khung hình nào hiện dòng của view cũ. */}
                  <ThreadListScreen key={`${view}:${listRun}`} view={view} />
                </>
              )}
            </div>
            <div className="mail-reader-pane">{kind === 'search' ? null : <Outlet />}</div>
          </div>
        )}
      </main>
    </AppShell>
  );
}
