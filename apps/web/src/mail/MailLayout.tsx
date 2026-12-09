import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import { onMailForbidden } from './api';
import { composePath } from './compose-state';
import { conversationPath } from './conversation-state';
import { Archive, Inbox, type LucideIcon, Plus, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { AppShell } from '../ui/AppShell';
import { FloatingAction } from '../ui/FloatingAction';
import { ViewRow } from '../ui/ViewRow';
import { ThreadListScreen } from './ThreadListScreen';
import { useThreadActions } from './thread-actions-state';
import { type MailView, mailViews, parseView, viewPath } from './view-route';
import './mail-layout.css';

const viewIcons: Record<MailView, LucideIcon> = { inbox: Inbox, sent: Send, spam: ShieldAlert, trash: Trash2, imported: Archive };

// SPEC-5/R-17: cột menu của Hộp thư: nút "Soạn thư" rồi năm view (cũng dùng ở Đổi mật khẩu và Lịch sử bảo mật).
export function MailMenu() {
  const mailStrings = useStrings().mailView;
  const strings = useStrings();
  const { pathname, search } = useLocation();
  // SPEC-5/R-01: đang đọc thư (/mail/thread/...) thì cột danh sách ở view trong ?view= và mục của view đó đang chọn.
  const readerView = pathname.startsWith('/mail/thread/') ? threadView(search) : undefined;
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
          const content = (
            <>
              <span className="mail-nav-icon">
                <Icon size={16} aria-hidden="true" />
              </span>
              {mailStrings.viewLabels[view]}
            </>
          );
          return readerView === undefined ? (
            <NavLink key={view} to={viewPath(view)} end>
              {content}
            </NavLink>
          ) : (
            <Link key={view} to={viewPath(view)} aria-current={view === readerView ? 'page' : undefined}>
              {content}
            </Link>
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

// SPEC-5/R-01 (SRC-152#L18): view của danh sách khi mở hội thoại là ?view= trong URL (F5 và link giữ đúng view); thiếu, rỗng hay không khớp từng ký tự
// với một trong năm view thì Inbox (ASM-11). Dùng cho khung (cột danh sách) và route hội thoại.
export function threadView(search: string): MailView {
  return parseView(new URLSearchParams(search).get('view') ?? undefined);
}

// Id hội thoại của route /mail/thread/:threadId (id đi qua URL ở dạng mã hóa).
function threadIdOf(pathname: string): string | undefined {
  const raw = /^\/mail\/thread\/([^/]+)/.exec(pathname)?.[1];
  if (raw === undefined) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// Cái MailLayout trao cho route hội thoại (khung đọc): thao tác dùng chung với danh sách và báo đã đọc xong để danh sách làm mới.
export interface MailOutletContext {
  actions: ReturnType<typeof useThreadActions>;
  onRead: () => void;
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
  const navigate = useNavigate();
  const [forbidden, setForbidden] = useState(false);
  const { key, pathname, search } = useLocation();
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const isAdmin = state.kind === 'active' && state.session.role === 'admin';

  useEffect(() => {
    setForbidden(false);
    return onMailForbidden(() => setForbidden(true));
  }, [key]);

  const kind = kindOf(pathname);
  // SPEC-5/R-01, R-22: dưới 768px mở thư thì khung đọc phủ toàn màn hình; cột danh sách vẫn dựng (giữ trang đã tải, chỉ ẩn bằng CSS).
  const reading = kind === 'thread';
  const view = kind === 'thread' ? threadView(search) : parseView(/^\/mail\/([^/]+)$/.exec(pathname)?.[1]);
  // SPEC-5/R-01, R-23: hội thoại đang mở (dòng của nó được chọn khi có trong danh sách).
  const openThreadId = reading ? threadIdOf(pathname) : undefined;
  const openThread = useRef<{ id?: string; path: string }>({ path: '' });
  if (reading) openThread.current = { id: openThreadId, path: `${pathname}${search}` };

  // SPEC-5/R-01, ASM-11: thao tác từ khung đọc (xóa, Restore, Not spam, Move to Inbox) đưa route về danh sách của view đang xem bằng thay thế để F5 và Back không
  // mở lại thư; Undo sau khi xóa hiện ở danh sách (đổi route này không tính là rời màn hình của SPEC-3/R-17) và bấm thì mở lại hội thoại.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const reopen = useRef<{ threadId: string; path: string } | null>(null);
  const actions = useThreadActions(view, {
    onMoved: (threadId, action) => {
      setRemoved((set) => new Set(set).add(threadId));
      if (openThread.current.id !== threadId || !reading) return;
      if (action === 'trash') reopen.current = { threadId, path: openThread.current.path };
      navigate(viewPath(view), { replace: true });
    },
    onUndone: (threadId) => {
      setRemoved((set) => {
        const next = new Set(set);
        next.delete(threadId);
        return next;
      });
      const back = reopen.current;
      reopen.current = null;
      if (back?.threadId === threadId) navigate(conversationPath(threadId, new URLSearchParams(back.path.split('?')[1] ?? '').get('focus') ?? undefined, view));
    },
  });
  // Đổi view hay rời danh sách (tìm thư, soạn thư, chữ ký) là rời màn hình: Undo mất (SPEC-3/R-17).
  const showsList = kind === 'list' || kind === 'thread';
  const { dismissUndo } = actions;
  useEffect(() => {
    dismissUndo();
    setRemoved(new Set());
    reopen.current = null;
  }, [view, showsList, dismissUndo]);

  // Rời hội thoại về danh sách (hay đọc xong thư) thì làm mới tại chỗ để dòng vừa đọc mất dấu chưa đọc, Mark unread hiện lại dấu và hội thoại đã chuyển đi không còn
  // (SPEC-3/R-16, AC-30). Danh sách vẫn dựng nên các trang Load more đã tải còn đó, không skeleton và không nhấp nháy (SPEC-5/R-19, R-23).
  const [refreshSignal, setRefreshSignal] = useState(0);
  const refreshList = useCallback(() => setRefreshSignal((n) => n + 1), []);
  const outletContext: MailOutletContext = { actions, onRead: refreshList };
  const [wasReading, setWasReading] = useState(reading);
  const [restoreRun, setRestoreRun] = useState(0);
  const lastThread = useRef<string | undefined>(undefined);
  if (reading && openThreadId !== undefined) lastThread.current = openThreadId;
  if (wasReading !== reading) {
    setWasReading(reading);
    if (!reading) {
      setRefreshSignal((n) => n + 1);
      setRestoreRun((n) => n + 1);
    }
  }
  // SPEC-5/AC-55: quay lại từ thư thì tiêu điểm về dòng của hội thoại vừa đọc (theo id hội thoại, không theo vị trí: dòng mới chèn lên đầu không làm lệch),
  // chỉ khi tiêu điểm chưa đi đâu khác (ví dụ vừa bấm view ở sidebar). Dòng chưa có thì chờ tới khi người dùng thao tác.
  const listPane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const pane = listPane.current;
    const id = lastThread.current;
    if (restoreRun === 0 || pane === null || id === undefined) return;
    const restore = () => {
      const row = Array.from(pane.querySelectorAll<HTMLElement>('li.thread-row')).find((item) => item.dataset.threadId === id);
      if (row === undefined) return false;
      if (document.activeElement === null || document.activeElement === document.body) row.focus();
      return true;
    };
    if (restore()) return;
    const stop = () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', stop, true);
      document.removeEventListener('keydown', stop, true);
    };
    const observer = new MutationObserver(() => restore() && stop());
    observer.observe(pane, { childList: true, subtree: true });
    document.addEventListener('pointerdown', stop, true);
    document.addEventListener('keydown', stop, true);
    return stop;
  }, [restoreRun]);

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
            <div ref={listPane} className="mail-list-pane">
              {kind === 'search' ? (
                <Outlet />
              ) : (
                <>
                  <h2 className="ui-visually-hidden">{mailStrings.viewLabels[view]}</h2>
                  {/* key: mỗi view có trạng thái danh sách riêng, không khung hình nào hiện dòng của view cũ; mở hay rời hội thoại không dựng lại danh sách. */}
                  <ThreadListScreen key={view} view={view} selectedThreadId={openThreadId} refreshSignal={refreshSignal} shared={{ actions, removed }} />
                </>
              )}
            </div>
            {/* SPEC-5/R-23: khung đọc từ 768px (dưới 768px ẩn bằng CSS): hội thoại đang mở (bốn trạng thái do ConversationScreen), hoặc "Chọn một thư để đọc" khi chưa chọn thư. */}
            <div className="mail-reader-pane">
              {kind === 'thread' ? (
                <Outlet context={outletContext} />
              ) : (
                <>
                  {kind === 'list' && <Outlet />}
                  <div className="reader-empty">
                    {/* SPEC-5/AC-119, SRC-158 nav w1280: hình minh họa phong bì, chỉ trang trí. */}
                    <svg viewBox="0 0 96 72" width="96" height="72" aria-hidden="true" focusable="false">
                      <g data-envelope="">
                        <rect x="8" y="12" width="80" height="52" rx="8" />
                        <path d="M10 18l38 28 38-28" />
                      </g>
                    </svg>
                    <h2>{strings.conversation.selectPrompt}</h2>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </AppShell>
  );
}
