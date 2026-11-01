import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type ComposeMode, fetchComposePrefill, MailApiError, sendMail } from './api';
import {
  buildSendBody,
  type ComposeErrors,
  type ComposePrefill,
  composeStrings,
  parseComposePrefill,
  quoteBody,
  sendErrorMessage,
  validateRecipients,
} from './compose-state';
import { formatSize } from './conversation-state';
import { RecipientField } from './RecipientField';
import { viewPath } from './view-route';

const t = composeStrings;

interface ComposeScreenProps {
  // Có messageId thì là Reply, Reply all hay Forward của thư đó (DSN-1/API-77); không có thì là thư mới.
  messageId?: string;
  mode?: ComposeMode;
}

type Load = { status: 'loading' } | { status: 'notFound' } | { status: 'error' } | { status: 'ready' };

type Phase = 'editing' | 'sending' | 'failed' | 'sent';

// SPEC-3/R-10, R-13..R-15: màn hình soạn thư. `idempotencyKey` sinh một lần cho bản soạn này và giữ nguyên khi Retry (DSN-1/RZ-54) nên gửi lại không thành thư thứ hai;
// bấm Send khi đang gửi bị bỏ qua. Gửi xong hiện "Message sent".
export function ComposeScreen({ messageId, mode = 'reply' }: ComposeScreenProps) {
  const [load, setLoad] = useState<Load>(messageId === undefined ? { status: 'ready' } : { status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  // Đính kèm gốc (Forward) và những cái còn giữ, mặc định giữ hết (SPEC-3/R-15).
  const [attachments, setAttachments] = useState<ComposePrefill['attachments']>([]);
  const [kept, setKept] = useState<string[]>([]);
  const [errors, setErrors] = useState<ComposeErrors>({});
  const [phase, setPhase] = useState<Phase>('editing');
  const [sendError, setSendError] = useState<string>();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const inFlight = useRef(false);

  useEffect(() => {
    if (messageId === undefined) return;
    let current = true;
    setLoad({ status: 'loading' });
    fetchComposePrefill(messageId, mode)
      .then(parseComposePrefill)
      .then(
        (prefill) => {
          if (!current) return;
          setTo(prefill.to.join(', '));
          setCc(prefill.cc.join(', '));
          setSubject(prefill.subject);
          setBodyText(quoteBody(mode, prefill.quote));
          setAttachments(prefill.attachments);
          setKept(prefill.attachments.map((attachment) => attachment.id));
          setLoad({ status: 'ready' });
        },
        (error: unknown) => {
          if (current) setLoad(error instanceof MailApiError && error.status === 404 ? { status: 'notFound' } : { status: 'error' });
        },
      );
    return () => {
      current = false;
    };
  }, [messageId, mode, attempt]);

  const submit = () => {
    // Bấm lần hai khi lần một chưa xong: bỏ qua (SPEC-3/AC-21).
    if (inFlight.current || phase === 'sent') return;
    const found = validateRecipients({ to, cc, bcc });
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    inFlight.current = true;
    setPhase('sending');
    setSendError(undefined);
    const request = buildSendBody({
      idempotencyKey,
      to,
      cc,
      bcc,
      subject,
      bodyText,
      ...(messageId === undefined ? {} : { reply: { messageId, mode } }),
      ...(messageId !== undefined && mode === 'forward' ? { forwardAttachmentIds: kept } : {}),
    });
    sendMail(request).then(
      () => {
        inFlight.current = false;
        setPhase('sent');
      },
      (error: unknown) => {
        inFlight.current = false;
        setSendError(sendErrorMessage(error));
        setPhase('failed');
      },
    );
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // SPEC-3/R-10: Ctrl hay Cmd+Enter gửi thư.
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  };

  if (load.status === 'loading') return <p>{t.loading}</p>;
  if (load.status === 'notFound') return <p role="alert">{t.notAvailable}</p>;
  if (load.status === 'error') {
    return (
      <div role="alert">
        <p>{t.loadFailed}</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)}>
          {t.tryAgain}
        </button>
      </div>
    );
  }
  if (phase === 'sent') {
    return (
      <section>
        <p role="status">{t.sent}</p>
        <Link to={viewPath('inbox')}>{t.backToInbox}</Link>
      </section>
    );
  }
  return (
    <section>
      <h2>{t.title}</h2>
      <form noValidate onSubmit={onSubmit} onKeyDown={onKeyDown}>
        <RecipientField label={t.to} value={to} error={errors.to} onChange={setTo} />
        <RecipientField label={t.cc} value={cc} error={errors.cc} onChange={setCc} />
        <RecipientField label={t.bcc} value={bcc} error={errors.bcc} onChange={setBcc} />
        <div>
          <label htmlFor="compose-subject">{t.subject}</label>
          <input id="compose-subject" type="text" value={subject} onChange={(event) => setSubject(event.target.value)} />
        </div>
        <div>
          <label htmlFor="compose-body">{t.body}</label>
          <textarea id="compose-body" rows={12} value={bodyText} onChange={(event) => setBodyText(event.target.value)} />
        </div>
        {attachments.length > 0 && (
          <fieldset>
            <legend>{t.forwardAttachments}</legend>
            {attachments.map((attachment) => (
              <label key={attachment.id}>
                <input
                  type="checkbox"
                  checked={kept.includes(attachment.id)}
                  onChange={(event) => setKept((ids) => (event.target.checked ? [...ids, attachment.id] : ids.filter((id) => id !== attachment.id)))}
                />
                {attachment.name}, {formatSize(attachment.size)}
              </label>
            ))}
          </fieldset>
        )}
        {sendError !== undefined && <p role="alert">{sendError}</p>}
        <button type="submit" disabled={phase === 'sending'} aria-busy={phase === 'sending'}>
          {phase === 'failed' ? t.retry : t.send}
        </button>
      </form>
    </section>
  );
}
