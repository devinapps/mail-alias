import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type ComposeMode, fetchComposePrefill, MailApiError, sendMail } from './api';
import {
  buildSendBody,
  type ComposeErrors,
  type ComposePrefill,
  checkAddFile,
  composeStrings,
  hasUnfinishedUploads,
  parseComposePrefill,
  quoteBody,
  sendErrorMessage,
  uploadErrorMessage,
  type UploadItem,
  validateRecipients,
} from './compose-state';
import { formatSize } from './conversation-state';
import { Button } from '../ui/Button';
import { RecipientField } from './RecipientField';
import './compose.css';
import { createDraft, createUpload, deleteUpload, fetchUploadOffset, sendChunks } from './upload-client';
import { UploadList } from './UploadList';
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
  // Tệp đính kèm tải lên (SPEC-3/R-19). `itemsRef` giữ bản mới nhất cho các vòng tải bất đồng bộ; `removed` báo vòng tải của tệp đã gỡ dừng lại.
  const [items, setItems] = useState<UploadItem[]>([]);
  const [uploadNotice, setUploadNotice] = useState<string>();
  const itemsRef = useRef<UploadItem[]>([]);
  const removed = useRef(new Set<string>());
  const draft = useRef<Promise<string> | undefined>(undefined);
  const nextKey = useRef(0);

  const updateItems = (change: (current: UploadItem[]) => UploadItem[]) => {
    itemsRef.current = change(itemsRef.current);
    setItems(itemsRef.current);
  };
  const patchItem = (key: string, patch: Partial<UploadItem>) =>
    updateItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  // Mới tải thì tạo upload rồi gửi từ offset 0; tải tiếp thì HEAD lấy offset server đã nhận rồi PATCH từ đó (không bắt đầu lại).
  const runUpload = async (key: string) => {
    const item = itemsRef.current.find((candidate) => candidate.key === key);
    if (item === undefined) return;
    patchItem(key, { status: 'uploading', error: undefined });
    try {
      let { uploadId } = item;
      let offset: number;
      if (uploadId === undefined) {
        draft.current ??= createDraft();
        const created = await createUpload(await draft.current, item.file).catch((error: unknown) => {
          if (!(error instanceof MailApiError)) draft.current = undefined;
          throw error;
        });
        ({ uploadId, offset } = created);
        if (!removed.current.has(key)) patchItem(key, { uploadId, offset });
      } else {
        offset = await fetchUploadOffset(uploadId);
        patchItem(key, { offset });
      }
      const stopped = () => removed.current.has(key);
      await sendChunks(uploadId, item.file, offset, (done) => patchItem(key, { offset: done }), stopped);
      if (stopped()) {
        await deleteUpload(uploadId).catch(() => undefined);
        return;
      }
      patchItem(key, { status: 'done', offset: item.size });
    } catch (error: unknown) {
      patchItem(key, { status: 'failed', error: uploadErrorMessage(error) });
    }
  };

  const addFiles = (files: FileList | null) => {
    setUploadNotice(undefined);
    for (const file of Array.from(files ?? [])) {
      const problem = checkAddFile(itemsRef.current, file.size);
      if (problem !== undefined) {
        setUploadNotice(problem);
        continue;
      }
      const key = String(nextKey.current++);
      updateItems((current) => [...current, { key, file, name: file.name, size: file.size, offset: 0, status: 'uploading' }]);
      void runUpload(key);
    }
  };

  const removeItem = (key: string) => {
    const item = itemsRef.current.find((candidate) => candidate.key === key);
    removed.current.add(key);
    updateItems((current) => current.filter((candidate) => candidate.key !== key));
    if (item?.uploadId !== undefined) void deleteUpload(item.uploadId).catch(() => undefined);
  };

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
    // SPEC-3/R-19, SPEC-3/AC-41: còn tệp đang tải hay lỗi thì không gọi sendMail.
    if (hasUnfinishedUploads(itemsRef.current)) {
      setSendError(t.errors.uploading);
      return;
    }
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
      uploadIds: itemsRef.current.flatMap((item) => (item.uploadId === undefined ? [] : [item.uploadId])),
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
    <section className="compose-card">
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
        <fieldset>
          <legend>{t.uploads.legend}</legend>
          <label>
            {t.uploads.choose}
            <input type="file" multiple onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
          </label>
          {uploadNotice !== undefined && <p role="alert">{uploadNotice}</p>}
          <UploadList items={items} onRemove={removeItem} onResume={(key) => void runUpload(key)} />
        </fieldset>
        {sendError !== undefined && <p role="alert">{sendError}</p>}
        <Button type="submit" variant="primary" disabled={phase === 'sending'} aria-busy={phase === 'sending'}>
          {phase === 'failed' ? t.retry : t.send}
        </Button>
      </form>
    </section>
  );
}
