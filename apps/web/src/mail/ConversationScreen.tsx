import { type ReactNode, useEffect, useReducer, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useStrings } from '../i18n';
import { MailApiError } from './api';
import { loadCompanyTimezone } from './company-config';
import {
  conversationReducer,
  fetchMessageBody,
  fetchThreadDetail,
  initialConversationState,
  markThreadRead,
  markThreadUnread,
  parseMessageBody,
  parseThreadDetail,
} from './conversation-state';
import { InvitationCard, invitationOf, type Invitation } from './InvitationCard';
import { MessageCard } from './MessageCard';
import { actionLabel, actionsForView, useThreadActions } from './thread-actions-state';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { MailIcon } from './MailIcon';
import { ErrorBanner } from '../ui/ErrorBanner';
import { ShellNotices } from '../ui/AppShell';
import { Skeleton } from '../ui/Skeleton';
import './conversation.css';
import { viewPath, type MailView } from './view-route';

interface ConversationScreenProps {
  threadId: string;
  // Id thư của link: thư đó mở rộng (SPEC-3/R-09).
  focus?: string;
  // View của danh sách đã mở hội thoại: gửi kèm API-61 (hội thoại chỉ dựng từ thư của view này) và Mark unread đưa về đó để thấy dấu chưa đọc (mặc định Inbox).
  view?: MailView;
  // Thao tác (xóa, Restore, Not spam, Move to Inbox) dùng chung với danh sách do MailLayout giữ: sau khi xóa từ khung đọc, Undo hiện ở danh sách (SPEC-5/R-01, ASM-11).
  actions?: ReturnType<typeof useThreadActions>;
  // Đánh dấu đã đọc xong (SPEC-3/R-16): danh sách làm mới để dòng mất dấu chưa đọc.
  onRead?: () => void;
  // SPEC-5/R-01 (AC-157): hội thoại mở không có ?focus= thì báo id thư mới nhất của view đang xem (thư cuối của API-61) để route ghi vào ?focus=.
  onNewest?: (messageId: string) => void;
  // Đồng hồ được truyền vào để test cố định "bây giờ"; mặc định là giờ máy.
  now?: () => Date;
}

const systemNow = () => new Date();

// SPEC-3/R-09, R-16, DSN-1/RZ-53, RZ-60: hội thoại của alias từ cũ tới mới; API-61 xong thì gọi API-63 (đánh dấu đã đọc), lỗi thì không đổi và lần mở sau gọi lại.
export function ConversationScreen({ threadId, focus, view = 'inbox', actions: shared, onRead, onNewest, now = systemNow }: ConversationScreenProps) {
  const strings = useStrings();
  const conversationStrings = strings.conversation;
  const backLabel = strings.nav.back;
  const [state, dispatch] = useReducer(conversationReducer, initialConversationState);
  const [timeZone, setTimeZone] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [unreadFailed, setUnreadFailed] = useState(false);
  const [marking, setMarking] = useState(false);
  // SPEC-8/R-25, DSN-2/API-11: lời mời theo id thư, từ chi tiết hội thoại hay nội dung thư mở sau.
  const [invitations, setInvitations] = useState<Record<string, Invitation>>({});
  const addInvitation = (raw: unknown) => {
    const found = invitationOf(raw);
    if (found !== undefined) setInvitations((current) => ({ ...current, [found.messageId]: found }));
  };
  const navigate = useNavigate();
  // Không có thao tác dùng chung (màn hình dựng riêng, không trong MailLayout) thì tự giữ, không chuyển route.
  const own = useThreadActions(view, { onMoved: () => undefined, onUndone: () => undefined });
  const actions = shared ?? own;
  const readNotice = useRef(onRead);
  readNotice.current = onRead;
  const newestNotice = useRef(onNewest);
  newestNotice.current = onNewest;
  // Tăng mỗi khi đổi hội thoại hoặc tải lại, để kết quả của lần cũ đến muộn bị bỏ.
  const generation = useRef(0);
  // Lời gọi đánh dấu đã đọc đang chạy (không bao giờ từ chối): Mark unread chờ nó để thứ tự ghi không đảo.
  const readCall = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const mine = ++generation.current;
    dispatch({ type: 'retry' });
    setUnreadFailed(false);
    setInvitations({});
    Promise.all([fetchThreadDetail(threadId, view, focus).then((raw) => ({ raw, detail: parseThreadDetail(raw) })), loadCompanyTimezone()]).then(
      ([{ raw, detail }, zone]) => {
        if (generation.current !== mine) return;
        addInvitation(raw);
        setTimeZone(zone);
        dispatch({ type: 'loaded', detail });
        // SPEC-5/R-01 (AC-157): thư cuối của hội thoại (từ cũ tới mới) là thư mới nhất của view.
        if (focus === undefined) newestNotice.current?.(detail.messages[detail.messages.length - 1]!.id);
        // SPEC-3/R-16: lỗi ghi bị bỏ qua, hội thoại vẫn hiện và lần mở sau gọi lại.
        readCall.current = markThreadRead(threadId).then(
          () => {
            if (generation.current === mine) readNotice.current?.();
          },
          () => undefined,
        );
      },
      (error: unknown) => {
        if (generation.current !== mine) return;
        // SPEC-3/R-04, DSN-1/RZ-53: mọi 404 là cùng một câu; 5xx, mạng hay phản hồi sai hình dạng là "Try again".
        dispatch(error instanceof MailApiError && error.status === 404 ? { type: 'notFound' } : { type: 'failed' });
      },
    );
    return () => {
      generation.current++;
    };
  }, [threadId, view, focus, attempt]);

  const loadBody = (id: string) => {
    const mine = generation.current;
    fetchMessageBody(id)
      .then((raw) => {
        const body = parseMessageBody(raw);
        if (generation.current === mine) addInvitation(raw);
        return body;
      })
      .then(
        (body) => generation.current === mine && dispatch({ type: 'bodyLoaded', body }),
        () => generation.current === mine && dispatch({ type: 'bodyFailed', id }),
      );
  };

  const markUnread = () => {
    const mine = generation.current;
    setMarking(true);
    setUnreadFailed(false);
    readCall.current
      .then(() => markThreadUnread(threadId))
      .then(
        () => {
          // Người dùng đã rời hội thoại (cleanup tăng generation): không kéo họ về danh sách.
          // SPEC-5/R-01 (ASM-11): thay thế route thư bằng route danh sách của view, để Back và F5 không mở lại thư (SPEC-3/R-16 sẽ đánh dấu đã đọc lại).
          if (generation.current === mine) navigate(viewPath(view), { replace: true });
        },
        () => {
          if (generation.current !== mine) return;
          setUnreadFailed(true);
          setMarking(false);
        },
      );
  };

  // PLAN-6/TK-33: dưới 768px khung đọc phủ toàn màn hình và thanh dưới ẩn, nên mọi trạng thái đều có nút quay lại (thanh thao tác đầy đủ chỉ khi đã có hội thoại).
  const back = (
    <IconButton className="conversation-back" label={backLabel} icon={<ArrowLeft aria-hidden="true" size={18} />} onClick={() => navigate(viewPath(view))} />
  );
  const placeholder = (content: ReactNode) => (
    <section className="conversation">
      <div className="conversation-bar">{back}</div>
      <ShellNotices />
      <div className="conversation-body">{content}</div>
    </section>
  );
  // SPEC-5/R-23: skeleton ba khối trong khung đọc.
  if (state.status === 'loading' || (state.status === 'ready' && timeZone === undefined)) return placeholder(<Skeleton label={conversationStrings.loading} rows={3} />);
  if (state.status === 'notFound') return placeholder(<ErrorBanner message={conversationStrings.notAvailable} />);
  if (state.status === 'error') {
    // SPEC-5/R-07: cùng banner lỗi với danh sách.
    return placeholder(<ErrorBanner message={conversationStrings.loadError} retryLabel={conversationStrings.tryAgain} onRetry={() => setAttempt((n) => n + 1)} />);
  }
  const current = now();
  return (
    <section className="conversation">
      {/* PLAN-6/TK-33, SPEC-5/R-15, SRC-152#L24: thanh thao tác riêng. Dưới 768px cao 52px ngay dưới thanh trên của shell: nút quay lại bên trái,
          tiêu đề cắt một dòng ở giữa, các nút icon theo view bên phải. Từ 768px các nút icon ở đầu khung đọc, tiêu đề bên dưới, không cần nút quay lại. */}
      <div className="conversation-bar">
        {back}
        <h2 className="conversation-subject">{state.subject === '' ? conversationStrings.noSubject : state.subject}</h2>
        <div className="conversation-toolbar">
          {/* SPEC-5/R-15: thanh thao tác dùng nút icon. */}
          <IconButton label={conversationStrings.markUnread} icon={<MailIcon name="markUnread" />} disabled={marking} onClick={markUnread} />
          {/* SPEC-3/R-17, R-18, R-26: thao tác theo view; sau khi xóa hay Restore, MailLayout đưa khung đọc về route danh sách và Undo hiện ở danh sách. */}
          {actionsForView[view].map((action) => (
            <IconButton key={action} label={actionLabel(action)} icon={<MailIcon name={action} />} disabled={actions.busy} onClick={() => void actions.perform(action, threadId)} />
          ))}
        </div>
      </div>
      <ShellNotices />
      <div className="conversation-body">
        {unreadFailed && <p role="alert">{conversationStrings.markUnreadError}</p>}
        {actions.error !== undefined && <p role="alert">{actions.error}</p>}
        {state.cards.map((card) => (
          <div key={card.id}>
          <MessageCard
            key={card.id}
            card={card}
            now={current}
            timeZone={timeZone ?? ''}
            header={
              invitations[card.id] !== undefined ? (
                <InvitationCard invitation={invitations[card.id]!} timeZone={timeZone ?? ''} onSynced={() => void fetchMessageBody(card.id).then(addInvitation, () => undefined)} />
              ) : undefined
            }
            onToggle={() => {
              dispatch({ type: 'toggle', id: card.id });
              if (!card.open && (card.body === 'idle' || card.body === 'error')) loadBody(card.id);
            }}
            onRetryBody={() => {
              dispatch({ type: 'bodyRetry', id: card.id });
              loadBody(card.id);
            }}
          />
          </div>
        ))}
      </div>
    </section>
  );
}
