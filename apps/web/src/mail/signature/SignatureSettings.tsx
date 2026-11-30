import { type ChangeEvent, type ClipboardEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { strings } from '../../i18n/vi';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import { MailApiError } from '../api';
import { composePath } from '../compose-state';
import { fetchSignature, logoSrc, saveSignature, uploadLogo } from './api';
import { renderSignatureHtml } from './SignatureBlock';
import './signature.css';

const t = strings.signature;

// SPEC-3/R-35: kiểm ở trình duyệt trước khi tải; server kiểm lại bằng nội dung tệp.
const MAX_LOGO_BYTES = 204_800;
const LOGO_TYPES = ['image/png', 'image/jpeg'];

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready' };
type Notice = { kind: 'saved' } | { kind: 'stripped' } | { kind: 'error'; message: string } | { kind: 'logo' };

interface SignatureSettingsProps {
  // Có thì mở trên bản soạn (lớp phủ) và "Quay lại bản soạn" gọi nó; không có thì là trang riêng và nút dẫn tới bản soạn mới.
  onClose?: () => void;
}

// execCommand đã cũ nhưng là cách duy nhất không cần thư viện để định dạng ô contenteditable; thiếu (jsdom) thì bỏ qua.
const exec = (command: string, value?: string) => {
  document.execCommand?.(command, false, value);
};

// SPEC-3/R-33..R-36, SRC-139: trang Cài đặt chữ ký. Ô soạn là contenteditable (không có ô nhập HTML thô); dán từ Gmail hay Outlook đi qua lần lọc client rồi server lọc lại lúc lưu.
export function SignatureSettings({ onClose }: SignatureSettingsProps) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [autoInsert, setAutoInsert] = useState(true);
  const [notice, setNotice] = useState<Notice>();
  const [saving, setSaving] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const initial = useRef('');
  // Lưu vị trí con trỏ để lệnh của thanh công cụ (và hộp thoại chọn tệp) tác động đúng chỗ.
  const range = useRef<Range | null>(null);

  useEffect(() => {
    let current = true;
    setLoad({ status: 'loading' });
    fetchSignature().then(
      (data) => {
        if (!current) return;
        initial.current = renderSignatureHtml(data.html);
        setAutoInsert(data.autoInsert);
        setLoad({ status: 'ready' });
      },
      () => {
        if (current) setLoad({ status: 'error' });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  // Nội dung ban đầu đặt một lần khi ô soạn xuất hiện; sau đó trình duyệt giữ nội dung đang soạn (lưu lỗi không đụng tới nó).
  useEffect(() => {
    if (load.status === 'ready' && editor.current) editor.current.innerHTML = initial.current;
  }, [load.status]);

  const remember = () => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && editor.current?.contains(selection.anchorNode)) range.current = selection.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    editor.current?.focus();
    if (range.current) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range.current);
    }
  };
  const command = (name: string, value?: string) => {
    restore();
    exec(name, value);
    remember();
  };

  const onLink = () => {
    remember();
    const href = window.prompt(t.linkPrompt)?.trim();
    if (href) command('createLink', href);
  };

  const onLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type) || file.size > MAX_LOGO_BYTES) {
      setNotice({ kind: 'logo' });
      return;
    }
    setNotice(undefined);
    try {
      const sha256 = await uploadLogo(file);
      command('insertHTML', `<img src="${logoSrc(sha256)}" alt="Logo">`);
    } catch (error: unknown) {
      setNotice(error instanceof MailApiError && error.status === 400 ? { kind: 'logo' } : { kind: 'error', message: t.saveFailed });
    }
  };

  // Dán: chỉ nhận HTML đã lọc client (không script, style ngoài màu, ảnh ngoài); không có HTML thì để trình duyệt dán chữ thuần.
  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const html = event.clipboardData.getData('text/html');
    if (html === '') return;
    event.preventDefault();
    exec('insertHTML', renderSignatureHtml(html));
  };

  const onSave = () => {
    if (saving || !editor.current) return;
    setSaving(true);
    setNotice(undefined);
    saveSignature(editor.current.innerHTML, autoInsert).then(
      (saved) => {
        setSaving(false);
        if (editor.current) editor.current.innerHTML = renderSignatureHtml(saved.html);
        setNotice({ kind: saved.stripped ? 'stripped' : 'saved' });
      },
      (error: unknown) => {
        setSaving(false);
        setNotice({ kind: 'error', message: error instanceof MailApiError && error.code === 'SIGNATURE_TOO_LONG' ? t.tooLong : t.saveFailed });
      },
    );
  };

  if (load.status === 'loading') {
    return (
      <section className="signature-settings">
        <h2>{t.title}</h2>
        <Skeleton label={t.loading} rows={3} />
      </section>
    );
  }
  if (load.status === 'error') {
    return (
      <section className="signature-settings">
        <h2>{t.title}</h2>
        <ErrorBanner message={t.loadFailed} retryLabel={t.retry} onRetry={() => setAttempt((n) => n + 1)} />
      </section>
    );
  }
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();
  return (
    <section className="signature-settings">
      <h2>{t.title}</h2>
      <div className="signature-card">
        {/* onMouseDown giữ vùng chọn trong ô soạn khi bấm nút. */}
        <div role="toolbar" aria-label={t.title} className="signature-toolbar">
          <Button onMouseDown={keep} onClick={() => command('bold')}>
            {t.bold}
          </Button>
          <Button onMouseDown={keep} onClick={() => command('italic')}>
            {t.italic}
          </Button>
          <Button
            onMouseDown={() => remember()}
            onClick={() => {
              remember();
              colorInput.current?.click();
            }}
          >
            {t.color}
          </Button>
          <Button onMouseDown={keep} onClick={onLink}>
            {t.link}
          </Button>
          <Button
            onMouseDown={() => remember()}
            onClick={() => {
              remember();
              logoInput.current?.click();
            }}
          >
            {t.insertLogo}
          </Button>
        </div>
        <input ref={colorInput} type="color" className="ui-visually-hidden" aria-label={t.colorPicker} tabIndex={-1} onChange={(event) => command('foreColor', event.target.value)} />
        <input ref={logoInput} type="file" accept="image/png,image/jpeg" className="ui-visually-hidden" aria-label={t.logoInput} tabIndex={-1} onChange={(event) => void onLogo(event)} />
        <div
          ref={editor}
          role="textbox"
          aria-multiline="true"
          aria-label={t.editorLabel}
          contentEditable
          suppressContentEditableWarning
          data-placeholder={t.placeholder}
          className="signature-editor"
          onBlur={remember}
          onKeyUp={remember}
          onMouseUp={remember}
          onPaste={onPaste}
        />
        <p className="signature-hint">{t.logoHint}</p>
        <label className="signature-auto">
          <input type="checkbox" checked={autoInsert} onChange={(event) => setAutoInsert(event.target.checked)} />
          {t.autoInsert}
        </label>
        {notice?.kind === 'error' && <ErrorBanner message={notice.message} />}
        {notice?.kind === 'logo' && <p role="alert" className="signature-error">{t.logoInvalid}</p>}
        {notice?.kind === 'saved' && <p role="status">{t.saved}</p>}
        {notice?.kind === 'stripped' && <p role="status">{t.stripped}</p>}
        <div className="signature-actions">
          <Button variant="primary" onClick={onSave} disabled={saving}>
            {t.save}
          </Button>
          {onClose === undefined ? (
            <Link to={composePath()}>{t.backToCompose}</Link>
          ) : (
            <Button onClick={onClose}>{t.backToCompose}</Button>
          )}
        </div>
      </div>
    </section>
  );
}
