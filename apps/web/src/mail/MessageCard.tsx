import { useNavigate } from 'react-router';
import { Button } from '../ui/Button';
import { composePath, composeStrings } from './compose-state';
import { type Card, conversationStrings } from './conversation-state';
import { useState, type ReactNode } from 'react';
import { useStrings } from '../i18n';
import { AttachmentCard } from './AttachmentCard';
import { MessageBody } from './MessageBody';
import { formatMailTime } from './time-format';
import { ErrorBanner } from '../ui/ErrorBanner';
import './conversation.css';

interface MessageCardProps {
  card: Card;
  now: Date;
  timeZone: string;
  onToggle: () => void;
  onRetryBody: () => void;
  // SPEC-8/R-25: thẻ lời mời ở đầu thư, trên nội dung.
  header?: ReactNode;
}

// SPEC-3/R-09: thẻ thu gọn có người gửi, thời gian, snippet; thẻ mở rộng thêm From, To, Cc, ngày, nội dung và đính kèm; thư alias gửi gắn "Sent".
// Nội dung do MessageBody hiện (TK-20): văn bản thuần chỉ là chuỗi (React tự thoát ký tự, không dựng HTML), HTML đã làm sạch qua DOMPurify lần hai.
export function MessageCard({ card, now, timeZone, onToggle, onRetryBody, header }: MessageCardProps) {
  // SPEC-5/R-20 (2.0.0): khu Đính kèm chỉ có đính kèm thật; tệp Google của lời mời là chip trong thẻ lời mời.
  const attachments = card.attachments ?? [];
  const total = attachments.length;
  const navigate = useNavigate();
  const invitationStrings = useStrings().invitation;
  // SPEC-8/R-25 2.0.0 (SRC-98, SRC-99): thư có thẻ lời mời thu gọn nội dung gốc mặc định, mỗi thư riêng, không lưu; nội dung rỗng thì không có nút.
  const [showOriginal, setShowOriginal] = useState(false);
  const collapsible = header !== undefined && card.body === 'ready' && (card.content ?? '').trim() !== '';
  return (
    <article className="message-card" data-open={card.open}>
      <button type="button" data-testid="toggle" className="message-card-toggle" aria-expanded={card.open} onClick={onToggle}>
        <span data-testid="sender">{card.sender.name}</span>
        {card.sent && <> <strong>{conversationStrings.sent}</strong></>}{' '}
        {!card.open && <span data-testid="snippet">{card.snippet}</span>}{' '}
        {/* SPEC-3/R-07: thời gian hub nhận, theo múi giờ công ty (TK-17). */}
        <time data-testid="time" dateTime={new Date(card.internalDate).toISOString()}>
          {formatMailTime(new Date(card.internalDate).toISOString(), now, timeZone)}
        </time>
      </button>
      {card.open && (
        <div className="message-card-body">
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
          {header}
          {card.body === 'loading' && <p>{conversationStrings.loading}</p>}
          {card.body === 'error' && (
            <ErrorBanner message={conversationStrings.bodyError} retryLabel={conversationStrings.tryAgain} onRetry={onRetryBody} />
          )}
          {collapsible && (
            <button type="button" className="original-toggle" aria-expanded={showOriginal} onClick={() => setShowOriginal((open) => !open)}>
              {showOriginal ? invitationStrings.hideOriginal : invitationStrings.showOriginal}
            </button>
          )}
          {card.body === 'ready' && (!collapsible || showOriginal) && <MessageBody content={card.content ?? ''} contentType={card.contentType} />}
          {/* SPEC-5/R-16: phần cuối (đính kèm rồi nút) tách khỏi nội dung bằng đường kẻ và lề. */}
          <div className="message-card-footer">
            {card.body === 'ready' && total > 0 && (
              // SPEC-3/R-20, SPEC-5/R-14: tiêu đề "Đính kèm (N)" và lưới thẻ tệp có nút Tải về.
              <section className="attachments">
                <h3 className="attachments-title">{conversationStrings.attachmentsTitle(total)}</h3>
                <ul aria-label={conversationStrings.attachments} className="attachments-grid">
                  {attachments.map((attachment) => (
                    <li key={attachment.id}>
                      <AttachmentCard messageId={card.id} attachment={attachment} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {/* SPEC-3/R-13..R-15, SPEC-5/R-13: Reply (nút chính), Reply all, Forward của chính thư này, ở cuối thư. */}
            <div className="message-card-actions">
              <Button variant="primary" onClick={() => navigate(composePath(card.id, 'reply'))}>
                {composeStrings.reply}
              </Button>
              <Button onClick={() => navigate(composePath(card.id, 'replyAll'))}>{composeStrings.replyAll}</Button>
              <Button onClick={() => navigate(composePath(card.id, 'forward'))}>{composeStrings.forward}</Button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
