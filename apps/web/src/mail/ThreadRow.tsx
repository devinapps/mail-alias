import { Fragment, type KeyboardEvent, type MouseEvent } from 'react';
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
// SPEC-5/R-03 (ASM-08): mỗi tên là một phần tử riêng để bị cắt riêng bằng dấu ba chấm; "To:", "+N" và số thư "(N)" không bao giờ bị cắt (thread-row.css).
function participants(row: ThreadRowData, view: MailView): { names: string[]; more: number } {
  if (view === 'sent') return { names: row.recipients ?? [], more: row.moreRecipients ?? 0 };
  return { names: row.senders.map((sender) => sender.name), more: row.moreSenders };
}

// SPEC-5/R-03 (ASM-08): địa chỉ để chọn tông là địa chỉ người gửi đầu tiên (Sent: người nhận đầu tiên), đã đổi sang chữ nhỏ; chữ cái là chữ cái Unicode
// đầu của tên hiển thị, không có thì của địa chỉ, không có chữ cái nào thì "?". Địa chỉ người gửi chưa có trong dữ liệu API thì băm tên (xem báo cáo TK-43).
const firstLetter = (text: string) => text.match(/\p{L}\p{M}*/u)?.[0];
export function avatarOf(row: ThreadRowData, view: MailView): { letter: string; tone: number } {
  const first = view === 'sent' ? undefined : row.senders[0];
  const name = first?.name ?? '';
  const address = view === 'sent' ? (row.recipients?.[0] ?? '') : (first?.address ?? first?.name ?? '');
  let hash = 0;
  for (const ch of address.toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return { letter: firstLetter(name) ?? firstLetter(address) ?? '?', tone: hash % 5 };
}

export function ThreadRow({ row, view, now, timeZone, busy, selected = false, onAction }: ThreadRowProps) {
  // SPEC-3/R-08: Sent không bao giờ có dấu chưa đọc.
  const showUnread = row.unread && view !== 'sent';
  const navigate = useNavigate();
  // SPEC-3/R-09, SPEC-5/R-01, R-11: bấm bất kỳ chỗ nào của dòng (hoặc Enter khi dòng có tiêu điểm) mở hội thoại; view đi kèm trong ?view= của URL
  // (F5 và link giữ đúng view); `resolveFocus` nhờ route ghi ?focus= là id thư mới nhất sau khi hội thoại tải xong (SPEC-5/AC-157). Nút thao tác chặn lan sự kiện nên không mở hội thoại.
  const open = () => navigate(conversationPath(row.threadId, undefined, view), { state: { resolveFocus: true } });
  const { names, more } = participants(row, view);
  const avatar = avatarOf(row, view);
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.key === 'Enter' && event.target === event.currentTarget) open();
  };
  return (
    <li className={showUnread ? 'thread-row thread-row-unread' : 'thread-row'} data-thread-id={row.threadId} data-unread={showUnread} data-selected={selected || undefined} tabIndex={0} onClick={open} onKeyDown={onKeyDown}>
      {/* SPEC-5/R-03 (SRC-158#L50, ASM-08): avatar tròn 44px ở đầu thẻ, trước chấm chưa đọc; trang trí nên ẩn với trình đọc màn hình. */}
      <span aria-hidden="true" className="thread-row-avatar" data-tone={avatar.tone}>
        {avatar.letter}
      </span>
      {/* SPEC-5/R-03 (SRC-152#L27): chấm chưa đọc 6px đứng đầu dòng, trước người gửi; thư đã đọc không có chấm (chỗ trống giữ thẳng hàng). */}
      {showUnread ? <span role="img" aria-label={threadListStrings.unread} className="thread-row-dot" /> : <span aria-hidden="true" className="thread-row-dot-spacer" />}
      {/* SPEC-5/R-03: người gửi và số thư chung một cột, tối đa ba tên rồi "+N", số thư "(N)" ngay sau (chỉ hội thoại từ 2 thư, SRC-152#L27). */}
      <span data-testid="senders" className="thread-row-senders thread-row-senders-parts">
        {view === 'sent' && <span className="thread-row-to">{threadListStrings.to} </span>}
        {names.map((name, index) => (
          // Khóa là vị trí vì tên có thể trùng nhau trong một hội thoại.
          <Fragment key={index}>
            <span className="thread-row-name">{name}</span>
            {index < names.length - 1 && <span className="thread-row-sep">, </span>}
          </Fragment>
        ))}
        {more > 0 && <span className="thread-row-more"> +{more}</span>}
        {row.messageCount >= 2 && (
          <span data-testid="message-count" className="thread-row-count">
            {' '}({row.messageCount})
          </span>
        )}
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
