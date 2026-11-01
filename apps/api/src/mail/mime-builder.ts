import { randomBytes } from 'node:crypto';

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

const CRLF = '\r\n';
// SPEC-3/T-08: U+0000..U+001F, U+007F..U+009F, U+2028, U+2029.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const SOFT_LIMIT = 76;
const WORD_BYTES = 45; // =?UTF-8?B?...?= tối đa 75 ký tự: 63 ký tự base64 = 45 byte.

// SPEC-3/R-24: kiểu tệp giới hạn ở bảng đã biết, ngoài bảng thì kiểu chung.
const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const FALLBACK_TYPE = 'application/octet-stream';
const FALLBACK_NAME = 'attachment';

const clean = (value: string): string => value.replace(CONTROL, '');

// Tên tệp: bỏ ký tự điều khiển (tên chứa CR LF tới trên một dòng) rồi lấy phần sau dấu / hoặc \ cuối.
export function sanitizeFilename(name: string): string {
  const base = clean(name).split(/[\\/]/).pop()!.trim();
  return base === '' || base === '.' || base === '..' ? FALLBACK_NAME : base;
}

export function contentTypeOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return (dot < 0 ? undefined : CONTENT_TYPES[filename.slice(dot + 1).toLowerCase()]) ?? FALLBACK_TYPE;
}

// Gấp header: mỗi token không bị cắt, dòng nối tiếp bắt đầu bằng một khoảng trắng, dòng dưới 76 ký tự khi có thể.
function fold(name: string, tokens: string[]): string {
  const lines: string[] = [];
  let line = `${name}:`;
  for (const token of tokens) {
    if (line.length + 1 + token.length > SOFT_LIMIT && line.trim().length > name.length + 1) {
      lines.push(line);
      line = ` ${token}`;
    } else line += ` ${token}`;
  }
  lines.push(line);
  return lines.join(CRLF);
}

// RFC 2047: các encoded-word UTF-8 base64, cắt theo ký tự để không tách một chuỗi UTF-8.
function encodedWords(text: string): string[] {
  const words: string[] = [];
  let chunk = '';
  for (const char of text) {
    if (chunk !== '' && Buffer.byteLength(chunk + char) > WORD_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk !== '') words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`);
}

const isPlainText = (text: string): boolean => /^[\x20-\x7e]*$/.test(text) && !text.split(' ').some((token) => token.length > 70);

function textHeader(name: string, value: string): string {
  const text = clean(value);
  return fold(name, isPlainText(text) ? text.split(' ').filter((t) => t !== '') : encodedWords(text));
}

function fromHeader(displayName: string, address: string): string {
  const name = clean(displayName).trim();
  const addr = `<${clean(address)}>`;
  if (name === '') return fold('From', [addr]);
  if (!/^[\x20-\x7e]*$/.test(name)) return fold('From', [...encodedWords(name), addr]);
  const phrase = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]*$/.test(name) ? name : `"${name.replace(/[\\"]/g, '\\$&')}"`;
  return fold('From', [...phrase.split(' ').filter((t) => t !== ''), addr]);
}

function addressList(name: string, addresses: string[]): string {
  return fold(name, addresses.map((address, index) => `${clean(address)}${index < addresses.length - 1 ? ',' : ''}`));
}

const wrapBase64 = (content: Uint8Array): string => (Buffer.from(content).toString('base64').match(/.{1,76}/g) ?? []).join(CRLF);

const boundary = (): string => `=_${randomBytes(16).toString('hex')}`;

// RFC 2231: attr-char giữ nguyên, còn lại %XX theo UTF-8; chia chunk theo ký tự để mỗi dòng ngắn.
const ATTR_CHAR = /[A-Za-z0-9!#$&+\-.^_`|~]/;
function filenameParams(filename: string): string[] {
  if (/^[\x20-\x7e]*$/.test(filename) && filename.length <= 60) return [`filename="${filename.replace(/[\\"]/g, '\\$&')}"`];
  const chunks: string[] = [];
  let current = '';
  for (const char of filename) {
    const encoded = ATTR_CHAR.test(char) ? char : [...Buffer.from(char, 'utf8')].map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join('');
    if (current !== '' && current.length + encoded.length > 60) {
      chunks.push(current);
      current = '';
    }
    current += encoded;
  }
  chunks.push(current);
  return chunks.map((chunk, index) => `filename*${index}*=${index === 0 ? "UTF-8''" : ''}${chunk}`);
}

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
    fromHeader(input.from.displayName, input.from.address),
    // SPEC-3/R-11: Reply-To là địa chỉ alias.
    fold('Reply-To', [clean(input.from.address)]),
    addressList('To', input.to),
  ];
  if (input.cc !== undefined && input.cc.length > 0) headers.push(addressList('Cc', input.cc));
  if (input.bcc !== undefined && input.bcc.length > 0) headers.push(addressList('Bcc', input.bcc));
  headers.push(textHeader('Subject', input.subject), `Date: ${(input.date ?? new Date()).toUTCString()}`, 'MIME-Version: 1.0');
  if (input.inReplyTo !== undefined) headers.push(fold('In-Reply-To', [clean(input.inReplyTo)]));
  if (input.references !== undefined && input.references.length > 0) headers.push(fold('References', input.references.map(clean)));

  const body = bodyEntity(input.text, input.html);
  const attachments = input.attachments ?? [];
  if (attachments.length === 0) return `${headers.join(CRLF)}${CRLF}${body}${CRLF}`;
  const edge = boundary();
  const mixed = [`--${edge}`, body, ...attachments.flatMap((attachment) => [`--${edge}`, attachmentEntity(attachment)]), `--${edge}--`].join(CRLF);
  return `${headers.join(CRLF)}${CRLF}Content-Type: multipart/mixed; boundary="${edge}"${CRLF}${CRLF}${mixed}${CRLF}`;
}
