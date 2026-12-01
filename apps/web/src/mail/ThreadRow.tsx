import { type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { IconButton } from '../ui/IconButton';
import { MailIcon } from './MailIcon';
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
  // SPEC-5/R-01, R-23: dòng của hội thoại đang mở ở khung đọc (`data-selected`).
  selected?: boolean;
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

export function ThreadRow({ row, view, now, timeZone, busy, selected = false, onAction }: ThreadRowProps) {
  // SPEC-3/R-08: Sent không bao giờ có dấu chưa đọc.
  const showUnread = row.unread && view !== 'sent';
  const navigate = useNavigate();
  // SPEC-3/R-09, SPEC-5/R-01, R-11: bấm bất kỳ chỗ nào của dòng (hoặc Enter khi dòng có tiêu điểm) mở hội thoại; view đi kèm trong ?view= của URL
  // (F5 và link giữ đúng view). Nút thao tác chặn lan sự kiện nên không mở hội thoại.
  const open = () => navigate(conversationPath(row.threadId, undefined, view));
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.key === 'Enter' && event.target === event.currentTarget) open();
  };
  return (
    <li className={showUnread ? 'thread-row thread-row-unread' : 'thread-row'} data-thread-id={row.threadId} data-unread={showUnread} data-selected={selected || undefined} tabIndex={0} onClick={open} onKeyDown={onKeyDown}>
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
      {/* SPEC-5/R-03, SRC-60#L23: tiêu đề đậm + " – " + snippet nhạt chung một dòng, cắt bằng ellipsis (thread-row.css).
          SPEC-5/R-11: tiêu đề không có kiểu link, cùng màu chữ với dòng. */}
      <span className="thread-row-line">
        <span data-testid="subject" className="thread-row-subject">
          {row.subject}
        </span>
        <span className="thread-row-snippet">{' – '}</span>
        <span data-testid="snippet" className="thread-row-snippet">
          {row.snippet}
        </span>
      </span>
      <span data-testid="message-count" className="thread-row-count">
        {row.messageCount}
      </span>
      {/* SPEC-3/R-07, DSN-1/RZ-51: thời gian đã qua và ngày theo múi giờ công ty (TK-17), tính từ thời điểm hub nhận. */}
      <time data-testid="time" dateTime={new Date(row.internalDate).toISOString()} className="thread-row-time">
        {formatMailTime(new Date(row.internalDate).toISOString(), now, timeZone)}
      </time>
      {/* SPEC-3/R-17, R-18, R-26: thao tác theo view (Trash không có xóa vĩnh viễn). */}
      <span className="thread-row-actions" onClick={(event: MouseEvent) => event.stopPropagation()}>
        {actionsForView[view].map((action) => (
          // SPEC-5/R-15: nút icon, tên ở aria-label và title.
          <IconButton key={action} className="thread-row-action" label={actionLabel(action)} icon={<MailIcon name={action} />} disabled={busy} onClick={() => onAction(action, row.threadId)} />
        ))}
      </span>
    </li>
  );
}
