import { SESSION_COOKIE } from '../auth/session-cookie';

interface HeaderWriter {
  setHeader(name: string, value: string | string[]): unknown;
}

// SPEC-4/R-15, DSN-1/RZ-91: cookie phiên HttpOnly để script của trang không đọc được token; SameSite=Strict, Path=/.
// Secure luôn bật, chỉ tắt khi môi trường không phải HTTPS gọi rõ `secure: false`.
export function setSessionCookie(response: HeaderWriter, token: string, expiresAt: Date, options: { secure?: boolean } = {}): void {
  const attributes = ['Path=/', 'HttpOnly', ...(options.secure === false ? [] : ['Secure']), 'SameSite=Strict'];
  response.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; Expires=${expiresAt.toUTCString()}; ${attributes.join('; ')}`);
}
