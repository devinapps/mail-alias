import type { GmailMessage, GmailPayload } from '../google/gmail-mail.types';
import { sanitizeHtml } from './html-sanitizer';
import { decodeSnippet } from './snippet-text';

// SPEC-3/R-21, DSN-1/RZ-65: nội dung của một thư. `text` là văn bản thuần (trình duyệt chỉ hiện dạng text); `html` là HTML ĐÃ làm sạch (R-22),
// không bao giờ là mã HTML thô. Trình duyệt dựa vào `contentType` để biết cách hiện.
export interface MessageContent {
  contentType: 'text' | 'html';
  content: string;
}

// Part là đính kèm khi có tên tệp hoặc attachmentId, ở mọi độ sâu của cấu trúc (SPEC-3/R-20); nội dung của nó không bao giờ thành nội dung thư.
export const isAttachment = (part: GmailPayload): boolean => (part.filename ?? '') !== '' || (part.body?.attachmentId ?? '') !== '';

// Giải mã theo charset khai báo ở header Content-Type của part; thiếu hay không nhận ra thì UTF-8.
function decode(part: GmailPayload, data: string): string {
  const bytes = Buffer.from(data, 'base64url');
  const contentType = part.headers?.find((header) => header.name.toLowerCase() === 'content-type')?.value ?? '';
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType)?.[1];
  if (charset) {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      // Nhãn charset không có thật: rơi xuống UTF-8.
    }
  }
  return bytes.toString('utf8');
}

// Duyệt đệ quy theo thứ tự thư, bỏ qua đính kèm (cả cây con của nó), trả kết quả đầu tiên `pick` chấp nhận.
function find(part: GmailPayload, mimeType: string, pick: (content: string) => string | undefined): string | undefined {
  if (isAttachment(part)) return undefined;
  if ((part.mimeType ?? '').toLowerCase() === mimeType && part.body?.data !== undefined) {
    const picked = pick(decode(part, part.body.data));
    if (picked !== undefined) return picked;
  }
  for (const child of part.parts ?? []) {
    const found = find(child, mimeType, pick);
    if (found !== undefined) return found;
  }
  return undefined;
}

// Văn bản thuần rỗng hay chỉ có ký tự trắng tính là không có (SPEC-3/R-21): trim() phủ dấu cách, tab, xuống dòng và dấu cách không ngắt.
const nonBlank = (text: string): string | undefined => (text.trim() === '' ? undefined : text);

// HTML đã làm sạch mà không còn chữ nào (chỉ ảnh, script...): bỏ qua để thử phần HTML kế tiếp (SPEC-3/R-21, SRC-45#L25).
const cleanHtml = (raw: string): string | undefined => {
  const clean = sanitizeHtml(raw);
  return clean.replace(/<[^>]*>/g, '').trim() === '' ? undefined : clean;
};

// Bảng quyết định R-21 (SPEC-3 1.0.0, DSN-1/RZ-65): phần HTML đầu tiên còn chữ sau khi làm sạch; không phần nào còn chữ thì phần HTML
// đầu tiên dù trắng (SRC-45#L18); không có HTML thì phần văn bản thuần đầu tiên có chữ; không có nữa thì snippet của Google.
export function selectContent(message: GmailMessage): MessageContent {
  const payload = message.payload;
  const html = payload ? (find(payload, 'text/html', cleanHtml) ?? find(payload, 'text/html', sanitizeHtml)) : undefined;
  if (html !== undefined) return { contentType: 'html', content: html };
  const text = payload ? find(payload, 'text/plain', nonBlank) : undefined;
  if (text !== undefined) return { contentType: 'text', content: text };
  return { contentType: 'text', content: decodeSnippet(message.snippet) };
}
