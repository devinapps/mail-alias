import { Link } from 'react-router';
import { conversationPath } from './conversation-state';
import { actionLabel, actionsForView, type ThreadAction } from './thread-actions-state';
import { formatMailTime } from './time-format';
import { threadListStrings, type ThreadRowData } from './thread-list-state';
import type { MailView } from './view-route';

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
    <li>
      {showUnread && <span role="img" aria-label={threadListStrings.unread} style={{ fontWeight: 'bold' }}>●</span>}{' '}
      <span data-testid="senders" style={showUnread ? { fontWeight: 'bold' } : undefined}>
        {participants(row, view)}
      </span>{' '}
      {/* SPEC-3/R-09: mở hội thoại; view đang xem đi kèm trong state để Mark unread quay về đúng danh sách. */}
      <span data-testid="subject">
        <Link to={conversationPath(row.threadId, undefined, view)} state={{ view }}>
          {row.subject}
        </Link>
      </span>{' '}
      <span data-testid="snippet">{row.snippet}</span>{' '}
      <span data-testid="message-count">{row.messageCount}</span>{' '}
      {/* SPEC-3/R-07, DSN-1/RZ-51: thời gian đã qua và ngày theo múi giờ công ty (TK-17), tính từ thời điểm hub nhận. */}
      <time data-testid="time" dateTime={row.internalDate}>
        {formatMailTime(row.internalDate, now, timeZone)}
      </time>
      {/* SPEC-3/R-17, R-18, R-26: thao tác theo view (Trash không có xóa vĩnh viễn). */}
      {actionsForView[view].map((action) => (
        <button key={action} type="button" disabled={busy} onClick={() => onAction(action, row.threadId)}>
          {actionLabel(action)}
        </button>
      ))}
    </li>
  );
}
