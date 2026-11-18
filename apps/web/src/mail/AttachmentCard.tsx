import { useState } from 'react';
import { useStrings } from '../i18n';
import { Button } from '../ui/Button';
import { attachmentLink } from './api';
import { type AttachmentData, formatSize } from './conversation-state';

// SPEC-5/R-14: bốn loại biểu tượng (ASM-03) theo kiểu MIME, nhãn theo ngôn ngữ (SRC-77); kiểu đầy đủ nằm trong title để vẫn đọc được (SPEC-3/R-20).
type FileKind = 'pdf' | 'image' | 'doc' | 'other';
const kindOf = (mimeType: string | null): FileKind => {
  if (mimeType === null) return 'other';
  const type = mimeType.toLowerCase();
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('text/') || /word|excel|spreadsheet|presentation|powerpoint|opendocument|rtf|csv|google-apps/.test(type)) return 'doc';
  return 'other';
};

// Trình duyệt tải qua link ký (Content-Disposition: attachment, PLAN-4/TK-43), không rời trang.
function startDownload(url: string, name: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

// SPEC-5/R-14, SPEC-3/R-20: thẻ tệp; bấm "Tải về" hay bấm thẻ đều tải; lỗi thì dòng lỗi trong thẻ.
export function AttachmentCard({ messageId, attachment }: { messageId: string; attachment: AttachmentData }) {
  const conversationStrings = useStrings().conversation;
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const kind = kindOf(attachment.mimeType);
  const download = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      startDownload(await attachmentLink(messageId, attachment.id), attachment.name);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="attachment-card" data-testid="attachment-card" onClick={() => void download()}>
      <span className="attachment-icon" data-kind={kind} title={attachment.mimeType} aria-label={attachment.mimeType}>
        {conversationStrings.kinds[kind]}
      </span>
      <span className="attachment-meta">
        <span className="attachment-name">{attachment.name}</span>
        <span className="attachment-size">{formatSize(attachment.size)}</span>
      </span>
      <Button
        className="attachment-download"
        disabled={busy}
        onClick={(event) => {
          event.stopPropagation();
          void download();
        }}
      >
        {conversationStrings.download}
      </Button>
      {failed && (
        <p role="alert" className="attachment-error">
          {conversationStrings.downloadError}
        </p>
      )}
    </div>
  );
}

export interface LinkAttachment {
  title: string;
  mimeType: string | null;
  url: string;
}

// SPEC-8/R-27, SPEC-5/R-20: tệp Google gắn vào lời mời; bấm nút, tên hay cả thẻ mở link trong tab mới không referrer; app không tải nội dung.
export function LinkAttachmentCard({ file }: { file: LinkAttachment }) {
  const conversationStrings = useStrings().conversation;
  const kind = kindOf(file.mimeType);
  return (
    <a className="attachment-card" data-testid="link-attachment-card" href={file.url} target="_blank" rel="noopener noreferrer">
      <span className="attachment-icon" data-kind={kind} title={file.mimeType ?? undefined} aria-label={file.mimeType ?? undefined}>
        {conversationStrings.kinds[kind]}
      </span>
      <span className="attachment-meta">
        <span className="attachment-name">{file.title}</span>
      </span>
      <span className="ui-button attachment-download" data-variant="secondary">
        {conversationStrings.open}
      </span>
    </a>
  );
}

// SPEC-5/R-20 (2.0.0), SPEC-8/R-25: chip tệp Google trong cột phải của thẻ lời mời; tên dài cắt bằng dấu ba chấm; mở tab mới không referrer.
export function LinkChip({ file }: { file: LinkAttachment }) {
  const conversationStrings = useStrings().conversation;
  const kind = kindOf(file.mimeType);
  return (
    <a className="link-chip" data-testid="link-chip" href={file.url} target="_blank" rel="noopener noreferrer" title={file.title}>
      <span className="link-chip-icon" data-kind={kind} aria-hidden="true">
        {conversationStrings.kinds[kind]}
      </span>
      <span className="link-chip-name">{file.title}</span>
    </a>
  );
}
