import { strings } from '../i18n/vi';
import { type ComposeMode, MailApiError, type SendRequest } from './api';

// Trạng thái thuần của màn hình soạn thư (SPEC-3/R-10, R-13..R-15, DSN-1/API-76, API-77).
export const composeStrings = strings.compose;

export const COMPOSE_MODES: readonly ComposeMode[] = ['reply', 'replyAll', 'forward'];

// Thiếu hay lạ thì coi là Reply (không có bản soạn nào bị từ chối chỉ vì ?mode= sai).
export function parseMode(raw: string | null): ComposeMode {
  return COMPOSE_MODES.find((mode) => mode === raw) ?? 'reply';
}

export const composePath = (messageId?: string, mode?: ComposeMode): string =>
  messageId === undefined ? '/mail/compose' : `/mail/compose/${encodeURIComponent(messageId)}?mode=${mode ?? 'reply'}`;

// SPEC-3/R-10: định dạng tối thiểu của một địa chỉ (có phần trước @, tên miền có dấu chấm, không khoảng trắng); server kiểm lại bằng validator chặt hơn.
const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

// Người nhận ngăn cách bằng dấu phẩy hay chấm phẩy; không đặt giới hạn số người nhận (SPEC-3/R-10).
export function parseRecipients(text: string): { addresses: string[]; invalid: string[] } {
  const addresses = text
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return { addresses, invalid: addresses.filter((address) => !ADDRESS.test(address)) };
}

export interface ComposeFields {
  to: string;
  cc: string;
  bcc: string;
}

export interface ComposeErrors {
  to?: string;
  cc?: string;
  bcc?: string;
}

// SPEC-3/R-10: thiếu To hay bất kỳ ô nào có địa chỉ sai thì không gửi và ô đó bị tô lỗi.
export function validateRecipients({ to, cc, bcc }: ComposeFields): ComposeErrors {
  const errors: ComposeErrors = {};
  const toList = parseRecipients(to);
  if (toList.addresses.length === 0) errors.to = composeStrings.noRecipient;
  else if (toList.invalid.length > 0) errors.to = composeStrings.invalidRecipient;
  if (parseRecipients(cc).invalid.length > 0) errors.cc = composeStrings.invalidRecipient;
  if (parseRecipients(bcc).invalid.length > 0) errors.bcc = composeStrings.invalidRecipient;
  return errors;
}

export interface SendInput extends ComposeFields {
  idempotencyKey: string;
  subject: string;
  bodyText: string;
  reply?: { messageId: string; mode: ComposeMode };
  // Chỉ có ở Forward: partId các đính kèm gốc còn giữ (mảng rỗng là bỏ hết).
  forwardAttachmentIds?: string[];
}

// DSN-1/API-76: luôn gửi reply.mode khi có reply; forwardAttachmentIds chỉ đi cùng mode forward.
export function buildSendBody(input: SendInput): SendRequest {
  const body: SendRequest = {
    idempotencyKey: input.idempotencyKey,
    to: parseRecipients(input.to).addresses,
    cc: parseRecipients(input.cc).addresses,
    bcc: parseRecipients(input.bcc).addresses,
    subject: input.subject,
    bodyText: input.bodyText,
  };
  if (input.reply !== undefined) {
    body.reply = { messageId: input.reply.messageId, mode: input.reply.mode };
    if (input.reply.mode === 'forward' && input.forwardAttachmentIds !== undefined) body.forwardAttachmentIds = input.forwardAttachmentIds;
  }
  return body;
}

export interface QuoteData {
  from: string;
  to: string[];
  cc: string[];
  date: string;
  subject: string;
  contentType: 'text' | 'html';
  content: string;
}

export interface ForwardAttachment {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface ComposePrefill {
  to: string[];
  cc: string[];
  subject: string;
  quote: QuoteData;
  attachments: ForwardAttachment[];
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

export function parseComposePrefill(body: unknown): ComposePrefill {
  const data = body as Partial<ComposePrefill> | null;
  const quote = data?.quote;
  if (
    typeof data !== 'object' ||
    data === null ||
    !isStringArray(data.to) ||
    !isStringArray(data.cc) ||
    typeof data.subject !== 'string' ||
    typeof quote !== 'object' ||
    quote === null ||
    typeof quote.content !== 'string' ||
    (quote.contentType !== 'text' && quote.contentType !== 'html')
  ) {
    throw new Error('Phản hồi soạn thư sai hình dạng');
  }
  return { ...data, attachments: Array.isArray(data.attachments) ? data.attachments : [] } as ComposePrefill;
}

// SPEC-3/R-22: nội dung HTML của server đã làm sạch; ở đây vẫn chỉ lấy văn bản thuần (DOMParser không chạy script), nên ô soạn không bao giờ chứa HTML.
function plainText(quote: QuoteData): string {
  if (quote.contentType === 'text') return quote.content;
  const withBreaks = quote.content.replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, '\n');
  return (new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? '').trim();
}

// SPEC-3/R-15: Reply trích từng dòng với "> "; Forward đặt tóm tắt header rồi nội dung gốc bên dưới.
export function quoteBody(mode: ComposeMode, quote: QuoteData): string {
  const text = plainText(quote);
  if (mode !== 'forward') {
    const intro = composeStrings.quoteReply.replace('{date}', quote.date).replace('{from}', quote.from);
    return `\n\n${intro}\n${text
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')}`;
  }
  const lines = [
    composeStrings.quoteForward,
    `${composeStrings.quoteFrom} ${quote.from}`,
    `${composeStrings.quoteDate} ${quote.date}`,
    `${composeStrings.quoteSubject} ${quote.subject}`,
    `${composeStrings.quoteTo} ${quote.to.join(', ')}`,
    ...(quote.cc.length > 0 ? [`${composeStrings.quoteCc} ${quote.cc.join(', ')}`] : []),
  ];
  return `\n\n${lines.join('\n')}\n\n${text}`;
}

// DSN-1/API-76: lỗi gửi thành câu hiện cho người dùng; 409 và 413 rẽ nhánh theo details.reason.
export function sendErrorMessage(error: unknown): string {
  const t = composeStrings.errors;
  if (!(error instanceof MailApiError)) return t.unexpected;
  const reason = error.details?.reason;
  switch (error.status) {
    case 400:
      return t.badRequest;
    case 404:
      return t.notFound;
    case 409:
      return reason === 'ATTACHMENTS_UPLOADING' ? t.uploading : t.unexpected;
    case 413:
      return reason === 'MESSAGE_TOTAL_EXCEEDED' ? t.totalExceeded : t.tooLarge;
    case 422:
      return t.noSendAs;
    case 503:
      return t.unavailable;
    default:
      return t.unexpected;
  }
}
