import { randomBytes } from 'node:crypto';
import { contentTypeOf, filenameParams, sanitizeFilename } from '../common/mime/encode-filename';
import { logoPath } from './signature/logo';
import { CRLF, encodeAddressHeader, encodeAddressList, encodeTextHeader, foldHeader, sanitizeHeaderValue } from '../common/mime/encode-header';

// SPEC-3/R-11, SPEC-3/R-24, DSN-1/RZ-55, DSN-1/RZ-68, DSN-1/RZ-95: dựng thư RFC 5322 gửi qua hub.
// Bộ dựng chỉ nhận địa chỉ alias nên địa chỉ hub không thể lọt vào From hay Reply-To.

export interface MimeAttachment {
  filename: string;
  content: Uint8Array;
}

// Phần ảnh inline (logo chữ ký) đi cùng html trong multipart/related.
export interface MimeInline {
  contentId: string;
  contentType: string;
  content: Uint8Array;
}

export const logoContentId = (sha256: string): string => `logo-${sha256}@mail-alias`;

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
  inline?: MimeInline;
  date?: Date;
}

const wrapBase64 = (content: Uint8Array): string => (Buffer.from(content).toString('base64').match(/.{1,76}/g) ?? []).join(CRLF);

const boundary = (): string => `=_${randomBytes(16).toString('hex')}`;

const entity = (headers: string[], body: string): string => `${headers.join(CRLF)}${CRLF}${CRLF}${body}`;

function bodyEntity(text: string | undefined, html: string | undefined, inline: MimeInline | undefined): string {
  const textPart = (type: string, content: string): string =>
    entity([`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64'], wrapBase64(Buffer.from(content, 'utf8')));
  if (html === undefined) return textPart('text/plain', text ?? '');
  // SPEC-3/R-35, DSN-1/RZ-103: logo là phần inline trong multipart/related cùng phần HTML; không logo thì không có lớp related.
  let htmlEntity = textPart('text/html', html);
  if (inline !== undefined) {
    const related = boundary();
    const image = entity(
      [`Content-Type: ${inline.contentType}`, 'Content-Transfer-Encoding: base64', `Content-ID: <${inline.contentId}>`, 'Content-Disposition: inline'],
      wrapBase64(inline.content),
    );
    htmlEntity = entity([`Content-Type: multipart/related; boundary="${related}"`], [`--${related}`, htmlEntity, `--${related}`, image, `--${related}--`].join(CRLF));
  }
  if (text === undefined) return htmlEntity;
  const edge = boundary();
  return entity([`Content-Type: multipart/alternative; boundary="${edge}"`], [`--${edge}`, textPart('text/plain', text), `--${edge}`, htmlEntity, `--${edge}--`].join(CRLF));
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Mỗi dòng một <br>; CRLF coi như một dấu xuống dòng.
const htmlLines = (text: string): string => escapeHtml(text).split(/\r?\n/).join('<br>');
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (text: string): string =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined) return ENTITIES[name.toLowerCase()] ?? match;
    const code = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

// HTML chữ ký đã lọc (signature-sanitizer) thành chữ: link "chữ (URL)", logo thành alt, khối thành dòng.
function signatureText(html: string): string {
  const attribute = (tag: string, name: string): string => decodeEntities(new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((value) => value !== undefined) ?? '');
  return decodeEntities(
    html
      .replace(/<img\b[^>]*>/gi, (tag) => escapeHtml(attribute(tag, 'alt')))
      .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_all, attributes: string, label: string) => {
        const href = attribute(`<a ${attributes}>`, 'href');
        const visible = label.replace(/<[^>]*>/g, '');
        return href === '' || decodeEntities(visible) === href ? visible : `${visible} (${escapeHtml(href)})`;
      })
      .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6]|blockquote|pre|ul|ol|table)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  ).trim();
}

// SPEC-3/R-36, DSN-1/RZ-104: thân, chữ ký, phần trích theo thứ tự đó. Phần HTML escape thân và phần trích, giữ chữ ký đã lọc;
// src logo (đường dẫn API-103) đổi thành cid: của phần inline (RZ-103).
export function composeSignedBody(body: string, quote: string | undefined, signatureHtml: string, logoSha256: string | null): { text: string; html: string } {
  const text = [body, signatureText(signatureHtml), ...(quote === undefined || quote === '' ? [] : [quote])].filter((section) => section !== '').join('\n\n');
  const signature = logoSha256 === null ? signatureHtml : signatureHtml.split(`src="${logoPath(logoSha256)}"`).join(`src="cid:${logoContentId(logoSha256)}"`);
  const html = [`<div>${htmlLines(body)}</div>`, `<div>${signature}</div>`, ...(quote === undefined || quote === '' ? [] : [`<div>${htmlLines(quote)}</div>`])].join('');
  return { text, html };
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

  const body = bodyEntity(input.text, input.html, input.inline);
  const attachments = input.attachments ?? [];
  if (attachments.length === 0) return `${headers.join(CRLF)}${CRLF}${body}${CRLF}`;
  const edge = boundary();
  const mixed = [`--${edge}`, body, ...attachments.flatMap((attachment) => [`--${edge}`, attachmentEntity(attachment)]), `--${edge}--`].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}Content-Type: multipart/mixed; boundary="${edge}"${CRLF}${CRLF}${mixed}${CRLF}`;
}
