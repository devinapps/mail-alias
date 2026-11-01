import { createHmac, timingSafeEqual } from 'node:crypto';

// SPEC-3/R-17, DSN-1/RZ-61: Undo token là token ký HMAC, không có bảng. Hạn 10 giây tính ở server; đúng giây thứ 10 còn dùng được.
export const UNDO_TTL_MS = 10_000;

// `at` là thời điểm (ms) của lần xóa, cũng là entered_view_at của các thư vừa vào Trash: Undo chỉ đưa lại đúng các thư của lần xóa đó.
export interface UndoPayload {
  aliasId: string;
  threadId: string;
  at: number;
}

export type UndoVerdict = { kind: 'ok'; payload: UndoPayload } | { kind: 'invalid' } | { kind: 'expired'; payload: UndoPayload };

const mac = (key: string, body: string): Buffer => createHmac('sha256', key).update(body).digest();

export function signUndoToken(key: string, payload: UndoPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${mac(key, body).toString('base64url')}`;
}

function parsePayload(body: string): UndoPayload | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof value !== 'object' || value === null) return null;
    const { aliasId, threadId, at } = value as Record<string, unknown>;
    if (typeof aliasId !== 'string' || typeof threadId !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return null;
    return { aliasId, threadId, at };
  } catch {
    return null;
  }
}

// Token hết hạn vẫn mang payload để người gọi kiểm alias trước (token của alias khác là 404, không phải 410).
// Chữ ký kiểm trước hạn: token giả hay sai khóa luôn là invalid, không lộ rằng nó "hết hạn".
export function verifyUndoToken(key: string, token: string, nowMs: number): UndoVerdict {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { kind: 'invalid' };
  const [body, signature] = parts as [string, string];
  const given = Buffer.from(signature, 'base64url');
  const expected = mac(key, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { kind: 'invalid' };
  const payload = parsePayload(body);
  if (!payload) return { kind: 'invalid' };
  return nowMs - payload.at > UNDO_TTL_MS ? { kind: 'expired', payload } : { kind: 'ok', payload };
}
