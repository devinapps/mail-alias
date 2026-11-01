import { randomBytes } from 'node:crypto';
import { contentTypeOf, filenameParams, sanitizeFilename } from '../common/mime/encode-filename';
import { CRLF, encodeAddressHeader, encodeAddressList, encodeTextHeader, foldHeader, sanitizeHeaderValue } from '../common/mime/encode-header';

// SPEC-3/R-11, SPEC-3/R-24, DSN-1/RZ-55, DSN-1/RZ-68, DSN-1/RZ-95: dựng thư RFC 5322 gửi qua hub.
// Bộ dựng chỉ nhận địa chỉ alias nên địa chỉ hub không thể lọt vào From hay Reply-To.

export interface MimeAttachment {
  filename: string;
  content: Uint8Array;
}

export interface MimeInput {
  from: { displayName: string; address: string };
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: MimeAttachment[];
  date?: Date;
}

const wrapBase64 = (content: Uint8Array): string => (Buffer.from(content).toString('base64').match(/.{1,76}/g) ?? []).join(CRLF);

const boundary = (): string => `=_${randomBytes(16).toString('hex')}`;

const entity = (headers: string[], body: string): string => `${headers.join(CRLF)}${CRLF}${CRLF}${body}`;

function bodyEntity(text: string | undefined, html: string | undefined): string {
  const textPart = (type: string, content: string): string =>
    entity([`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64'], wrapBase64(Buffer.from(content, 'utf8')));
  if (html === undefined) return textPart('text/plain', text ?? '');
  if (text === undefined) return textPart('text/html', html);
  const edge = boundary();
  return entity(
    [`Content-Type: multipart/alternative; boundary="${edge}"`],
    [`--${edge}`, textPart('text/plain', text), `--${edge}`, textPart('text/html', html), `--${edge}--`].join(CRLF),
  );
}

function attachmentEntity(attachment: MimeAttachment): string {
  const filename = sanitizeFilename(attachment.filename);
  return entity(
    [
      `Content-Type: ${contentTypeOf(filename)}`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment;${CRLF} ${filenameParams(filename).join(`;${CRLF} `)}`,
    ],
    wrapBase64(attachment.content),
  );
}

// Trả thư dạng văn bản CRLF, mọi dòng dưới 998 ký tự, sẵn để gửi qua users.messages.send.
export function buildMimeMessage(input: MimeInput): string {
  const headers = [
    encodeAddressHeader('From', input.from.displayName, input.from.address),
    // SPEC-3/R-11: Reply-To là địa chỉ alias.
    foldHeader('Reply-To', [sanitizeHeaderValue(input.from.address)]),
    encodeAddressList('To', input.to),
  ];
  if (input.cc !== undefined && input.cc.length > 0) headers.push(encodeAddressList('Cc', input.cc));
  if (input.bcc !== undefined && input.bcc.length > 0) headers.push(encodeAddressList('Bcc', input.bcc));
  headers.push(encodeTextHeader('Subject', input.subject), `Date: ${(input.date ?? new Date()).toUTCString()}`, 'MIME-Version: 1.0');
  if (input.inReplyTo !== undefined) headers.push(foldHeader('In-Reply-To', [sanitizeHeaderValue(input.inReplyTo)]));
  if (input.references !== undefined && input.references.length > 0) headers.push(foldHeader('References', input.references.map(sanitizeHeaderValue)));

  const body = bodyEntity(input.text, input.html);
  const attachments = input.attachments ?? [];
  if (attachments.length === 0) return `${headers.join(CRLF)}${CRLF}${body}${CRLF}`;
  const edge = boundary();
  const mixed = [`--${edge}`, body, ...attachments.flatMap((attachment) => [`--${edge}`, attachmentEntity(attachment)]), `--${edge}--`].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}Content-Type: multipart/mixed; boundary="${edge}"${CRLF}${CRLF}${mixed}${CRLF}`;
}
