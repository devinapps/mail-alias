import { Link } from 'react-router';
import { Button } from '../ui/Button';
import { conversationPath } from './conversation-state';
import { actionLabel, actionsForView, type ThreadAction } from './thread-actions-state';
import { formatMailTime } from './time-format';
import { threadListStrings, type ThreadRowData } from './thread-list-state';
import type { MailView } from './view-route';
import './thread-row.css';

interface ThreadRowProps {
  row: ThreadRowData;
  view: MailView;
  now: Date;
  timeZone: string;
  busy: boolean;
  onAction: (action: ThreadAction, threadId: string) => void;
}

// SPEC-3/R-07, R-08: Sent hiện "To:" và người nhận (ba người đầu rồi "+N"), các view còn lại hiện tối đa ba tên người gửi rồi "+N".
// Server đã đếm mỗi người một lần và đổi chính alias thành "tôi" (SPEC-3/R-07), web chỉ ghép chữ.
function participants(row: ThreadRowData, view: MailView): string {
  if (view === 'sent') {
    const more = row.moreRecipients ?? 0;
    return `${threadListStrings.to} ${(row.recipients ?? []).join(', ')}${more > 0 ? ` +${more}` : ''}`;
  }
  return `${row.senders.map((sender) => sender.name).join(', ')}${row.moreSenders > 0 ? ` +${row.moreSenders}` : ''}`;
}

export function ThreadRow({ row, view, now, timeZone, busy, onAction }: ThreadRowProps) {
  // SPEC-3/R-08: Sent không bao giờ có dấu chưa đọc.
  const showUnread = row.unread && view !== 'sent';
  return (
    <li className="thread-row" data-unread={showUnread}>
      {showUnread ? (
        <span role="img" aria-label={threadListStrings.unread} className="thread-row-dot">
          ●
        </span>
      ) : (
        <span aria-hidden="true" className="thread-row-dot" />
      )}
      {/* SPEC-5/R-03: người gửi một dòng, tối đa ba tên rồi "+N". */}
      <span data-testid="senders" className="thread-row-senders">
        {participants(row, view)}
      </span>
      {/* SPEC-3/R-09: mở hội thoại; view đang xem đi kèm trong state để Mark unread quay về đúng danh sách. */}
      <span data-testid="subject" className="thread-row-subject">
        <Link to={conversationPath(row.threadId, undefined, view)} state={{ view }}>
          {row.subject}
        </Link>
      </span>
      {/* SPEC-5/R-03: tiêu đề và snippet cắt ở một dòng (thread-row.css). */}
      <span data-testid="snippet" className="thread-row-snippet">
        {row.snippet}
      </span>
      <span data-testid="message-count" className="thread-row-count">
        {row.messageCount}
      </span>
      {/* SPEC-3/R-07, DSN-1/RZ-51: thời gian đã qua và ngày theo múi giờ công ty (TK-17), tính từ thời điểm hub nhận. */}
      <time data-testid="time" dateTime={new Date(row.internalDate).toISOString()} className="thread-row-time">
        {formatMailTime(new Date(row.internalDate).toISOString(), now, timeZone)}
      </time>
      {/* SPEC-3/R-17, R-18, R-26: thao tác theo view (Trash không có xóa vĩnh viễn). */}
      <span className="thread-row-actions">
        {actionsForView[view].map((action) => (
          <Button key={action} className="thread-row-action" disabled={busy} onClick={() => onAction(action, row.threadId)}>
            {actionLabel(action)}
          </Button>
        ))}
      </span>
    </li>
  );
}
