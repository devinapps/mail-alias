// DSN-1/DM-08: token chỉ ra client trong cookie phiên (HttpOnly, Secure, SameSite Strict). Tên cookie do người làm đặt vì
// spec không nêu; client không đọc được cookie HttpOnly nên tên không quan sát được từ giao diện.
export const SESSION_COOKIE = 'mailalias_session';

const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';

export const sessionCookie = (token: string, expiresAt: Date): string =>
  `${SESSION_COOKIE}=${token}; Expires=${expiresAt.toUTCString()}; ${ATTRIBUTES}`;

export const clearedSessionCookie = (): string => `${SESSION_COOKIE}=; Expires=${new Date(0).toUTCString()}; ${ATTRIBUTES}`;

// SPEC-1/R-07: chỉ đọc cookie phiên của app; header Authorization và cookie khác (SSO) không bao giờ được xét.
export function readSessionToken(request: object): string | undefined {
  const header = (request as { headers?: { cookie?: unknown } }).headers?.cookie;
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator !== -1 && part.slice(0, separator).trim() === SESSION_COOKIE) return part.slice(separator + 1).trim();
  }
  return undefined;
}
