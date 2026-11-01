interface HeaderWriter {
  setHeader(name: string, value: string | string[]): unknown;
}

// DSN-1/DM-08: token chỉ ra client trong cookie phiên (HttpOnly, Secure, SameSite Strict). Tên cookie do người làm đặt vì
// spec không nêu; client không đọc được cookie HttpOnly nên tên không quan sát được từ giao diện.
export const SESSION_COOKIE = 'mailalias_session';

interface CookieOptions {
  secure?: boolean;
}

// SPEC-4/R-15, DSN-1/RZ-91: nơi duy nhất định nghĩa thuộc tính cookie phiên; HttpOnly để script của trang không đọc được token,
// SameSite=Strict, Path=/. Secure luôn bật, chỉ tắt khi môi trường không phải HTTPS gọi rõ `secure: false`.
const attributes = (options: CookieOptions): string =>
  ['Path=/', 'HttpOnly', ...(options.secure === false ? [] : ['Secure']), 'SameSite=Strict'].join('; ');

export const sessionCookie = (token: string, expiresAt: Date, options: CookieOptions = {}): string =>
  `${SESSION_COOKIE}=${token}; Expires=${expiresAt.toUTCString()}; ${attributes(options)}`;

export const clearedSessionCookie = (options: CookieOptions = {}): string => sessionCookie('', new Date(0), options);

export function setSessionCookie(response: HeaderWriter, token: string, expiresAt: Date, options: CookieOptions = {}): void {
  response.setHeader('Set-Cookie', sessionCookie(token, expiresAt, options));
}

export function clearSessionCookie(response: HeaderWriter, options: CookieOptions = {}): void {
  response.setHeader('Set-Cookie', clearedSessionCookie(options));
}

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
