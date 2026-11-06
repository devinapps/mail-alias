import { createHmac, timingSafeEqual } from 'node:crypto';

// DSN-3/RZ-10: link ký HMAC 300 giây theo cùng cách với link tải đính kèm (DSN-1/CMP-12, temp-files/signed-link.ts), claims riêng của Drive.
export const DRIVE_LINK_TTL_MS = 300_000;
export const DRIVE_LINK_MAX_IDS = 100;
export const DRIVE_LINK_MODES = ['download', 'export', 'archive', 'preview'] as const;
export type DriveLinkMode = (typeof DRIVE_LINK_MODES)[number];

export interface DriveLinkClaims {
  aliasId: string;
  fileIds: string[];
  mode: DriveLinkMode;
  exp: number;
}

export type DriveLinkVerdict = { kind: 'ok'; claims: DriveLinkClaims } | { kind: 'invalid' } | { kind: 'expired'; claims: DriveLinkClaims };

const mac = (key: string, body: string): Buffer => createHmac('sha256', key).update(body).digest();

export function signDriveLink(key: string, claims: DriveLinkClaims): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${mac(key, body).toString('base64url')}`;
}

function parseClaims(body: string): DriveLinkClaims | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof value !== 'object' || value === null) return null;
    const { aliasId, fileIds, mode, exp } = value as Record<string, unknown>;
    if (typeof aliasId !== 'string' || typeof exp !== 'number' || !Number.isFinite(exp)) return null;
    if (!DRIVE_LINK_MODES.includes(mode as DriveLinkMode)) return null;
    if (!Array.isArray(fileIds) || fileIds.length === 0 || fileIds.length > DRIVE_LINK_MAX_IDS || !fileIds.every((id) => typeof id === 'string')) return null;
    return { aliasId, fileIds: fileIds as string[], mode: mode as DriveLinkMode, exp };
  } catch {
    return null;
  }
}

// Chữ ký kiểm trước hạn (token giả luôn invalid); token hết hạn vẫn mang claims để người gọi kiểm alias trước (alias khác là 404, không phải 410).
export function verifyDriveLink(key: string, token: string, nowMs: number): DriveLinkVerdict {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { kind: 'invalid' };
  const [body, signature] = parts as [string, string];
  const given = Buffer.from(signature, 'base64url');
  const expected = mac(key, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { kind: 'invalid' };
  const claims = parseClaims(body);
  if (!claims) return { kind: 'invalid' };
  return nowMs < claims.exp ? { kind: 'ok', claims } : { kind: 'expired', claims };
}
