import { CRLF, sanitizeHeaderValue } from './encode-header';

// SPEC-4/R-08, SPEC-4/AC-87, DSN-1/RZ-95: tên đính kèm theo RFC 2231 (Content-Disposition filename*), UTF-8.
// Cùng thuật toán với mail/mime-builder.ts.

const FALLBACK_NAME = 'attachment';
const FALLBACK_TYPE = 'application/octet-stream';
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

// Tên tệp: bỏ ký tự điều khiển (tên chứa CR LF tới trên một dòng) rồi lấy phần sau dấu / hoặc \ cuối.
export function sanitizeFilename(name: string): string {
  const base = sanitizeHeaderValue(name).split(/[\\/]/).pop()!.trim();
  return base === '' || base === '.' || base === '..' ? FALLBACK_NAME : base;
}

export function contentTypeOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return (dot < 0 ? undefined : CONTENT_TYPES[filename.slice(dot + 1).toLowerCase()]) ?? FALLBACK_TYPE;
}

// attr-char giữ nguyên, còn lại %XX theo UTF-8; chia chunk theo ký tự để mỗi dòng ngắn.
const ATTR_CHAR = /[A-Za-z0-9!#$&+\-.^_`|~]/;
export function filenameParams(filename: string): string[] {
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

// Dòng Content-Disposition đầy đủ; tên được làm sạch trước khi mã hóa.
export function contentDisposition(filename: string): string {
  return `Content-Disposition: attachment;${CRLF} ${filenameParams(sanitizeFilename(filename)).join(`;${CRLF} `)}`;
}
