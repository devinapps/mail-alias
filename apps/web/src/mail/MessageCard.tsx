import { type Card, conversationStrings, formatSize } from './conversation-state';
import { MessageBody } from './MessageBody';
import { formatMailTime } from './time-format';

interface MessageCardProps {
  card: Card;
  now: Date;
  timeZone: string;
  onToggle: () => void;
  onRetryBody: () => void;
}

// SPEC-3/R-09: thẻ thu gọn có người gửi, thời gian, snippet; thẻ mở rộng thêm From, To, Cc, ngày, nội dung và đính kèm; thư alias gửi gắn "Sent".
// Nội dung do MessageBody hiện (TK-20): văn bản thuần chỉ là chuỗi (React tự thoát ký tự, không dựng HTML), HTML đã làm sạch qua DOMPurify lần hai.
export function MessageCard({ card, now, timeZone, onToggle, onRetryBody }: MessageCardProps) {
  const attachments = card.attachments ?? [];
  return (
    <article>
      <button type="button" data-testid="toggle" aria-expanded={card.open} onClick={onToggle}>
        <span data-testid="sender">{card.sender.name}</span>
        {card.sent && <> <strong>{conversationStrings.sent}</strong></>}{' '}
        {!card.open && <span data-testid="snippet">{card.snippet}</span>}{' '}
        {/* SPEC-3/R-07: thời gian hub nhận, theo múi giờ công ty (TK-17). */}
        <time data-testid="time" dateTime={new Date(card.internalDate).toISOString()}>
          {formatMailTime(new Date(card.internalDate).toISOString(), now, timeZone)}
        </time>
      </button>
      {card.open && (
        <div>
          <p data-testid="from">
            {conversationStrings.from} {card.sender.name} ({card.sender.address})
          </p>
          {card.to !== undefined && (
            <p data-testid="to">
              {conversationStrings.to} {card.to.join(', ')}
            </p>
          )}
          {card.cc !== undefined && card.cc.length > 0 && (
            <p data-testid="cc">
              {conversationStrings.cc} {card.cc.join(', ')}
            </p>
          )}
          {card.date !== undefined && card.date !== '' && (
            <p data-testid="date">
              {conversationStrings.date} {card.date}
            </p>
          )}
          {card.body === 'loading' && <p>{conversationStrings.loading}</p>}
          {card.body === 'error' && (
            <div role="alert">
              <p>{conversationStrings.bodyError}</p>
              <button type="button" onClick={onRetryBody}>
                {conversationStrings.tryAgain}
              </button>
            </div>
          )}
          {card.body === 'ready' && (
            <>
              <MessageBody content={card.content ?? ''} contentType={card.contentType} />
              {attachments.length > 0 && (
                // SPEC-3/R-20: mỗi đính kèm hiện tên, kích thước và kiểu (tải về thuộc TK-43).
                <ul aria-label={conversationStrings.attachments}>
                  {attachments.map((attachment) => (
                    <li key={attachment.id}>
                      {attachment.name}, {formatSize(attachment.size)}, {attachment.mimeType}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}
