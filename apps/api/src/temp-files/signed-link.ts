import { createHmac, timingSafeEqual } from 'node:crypto';

// SPEC-3/R-20, DSN-1/RZ-64: link tải ký HMAC, không có bảng. Hạn = tạo + 300 giây; còn dùng khi now < hạn (4 phút 59 giây dùng được, 5 phút 0 giây hết hạn).
export const LINK_TTL_MS = 300_000;

// `exp` (ms) do người gọi tính: tạo + LINK_TTL_MS. Tệp = (messageId, partId của Gmail).
export interface AttachmentLinkClaims {
  aliasId: string;
  messageId: string;
  partId: string;
  exp: number;
}

export type AttachmentLinkVerdict = { kind: 'ok'; claims: AttachmentLinkClaims } | { kind: 'invalid' } | { kind: 'expired'; claims: AttachmentLinkClaims };

const mac = (key: string, body: string): Buffer => createHmac('sha256', key).update(body).digest();

export function signAttachmentLink(key: string, claims: AttachmentLinkClaims): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${mac(key, body).toString('base64url')}`;
}

function parseClaims(body: string): AttachmentLinkClaims | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof value !== 'object' || value === null) return null;
    const { aliasId, messageId, partId, exp } = value as Record<string, unknown>;
    if (typeof aliasId !== 'string' || typeof messageId !== 'string' || typeof partId !== 'string' || typeof exp !== 'number' || !Number.isFinite(exp)) return null;
    return { aliasId, messageId, partId, exp };
  } catch {
    return null;
  }
}

// Như undo-token: chữ ký kiểm trước hạn (token giả luôn là invalid, không lộ "hết hạn"); token hết hạn vẫn mang claims để người gọi kiểm alias
// trước (link của alias khác là 404, không phải 410).
export function verifyAttachmentLink(key: string, token: string, nowMs: number): AttachmentLinkVerdict {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { kind: 'invalid' };
  const [body, signature] = parts as [string, string];
  const given = Buffer.from(signature, 'base64url');
  const expected = mac(key, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { kind: 'invalid' };
  const claims = parseClaims(body);
  if (!claims) return { kind: 'invalid' };
  // SPEC-3/R-20: now < hạn.
  return nowMs < claims.exp ? { kind: 'ok', claims } : { kind: 'expired', claims };
}
