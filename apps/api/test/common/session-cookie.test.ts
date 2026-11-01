import { describe, expect, it } from 'vitest';
import { clearedSessionCookie, clearSessionCookie, sessionCookie, setSessionCookie } from '../../src/common/session-cookie';

const fakeResponse = () => {
  const headers: Record<string, string | string[]> = {};
  return { headers, setHeader: (name: string, value: string | string[]) => void (headers[name] = value) };
};

describe('setSessionCookie', () => {
  it('SPEC-4/AC-80: cookie phiên mang HttpOnly, Secure, SameSite=Strict, Path=/ để script của trang không đọc được token', () => {
    const response = fakeResponse();
    setSessionCookie(response, 'tok-abc', new Date('2030-01-02T03:04:05Z'));
    const cookie = String(response.headers['Set-Cookie']);
    expect(cookie).toContain('=tok-abc');
    expect(cookie).toContain('Expires=Wed, 02 Jan 2030 03:04:05 GMT');
    const attributes = cookie.split(';').map((part) => part.trim());
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']));
  });

  it('SPEC-4/AC-80: môi trường không phải HTTPS (secure=false) bỏ Secure nhưng giữ HttpOnly, SameSite=Strict, Path=/', () => {
    const response = fakeResponse();
    setSessionCookie(response, 'tok-abc', new Date('2030-01-02T03:04:05Z'), { secure: false });
    const attributes = String(response.headers['Set-Cookie']).split(';').map((part) => part.trim());
    expect(attributes).not.toContain('Secure');
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'SameSite=Strict', 'Path=/']));
  });
});

const attributesOf = (cookie: string): string[] => cookie.split(';').slice(2).map((part) => part.trim());

describe('một nguồn thuộc tính cookie phiên', () => {
  const expiresAt = new Date('2030-01-02T03:04:05Z');

  it('SPEC-4/AC-80: sessionCookie, clearedSessionCookie và setSessionCookie cho cùng bộ thuộc tính, không thể lệch', () => {
    const response = fakeResponse();
    setSessionCookie(response, 'tok-abc', expiresAt);
    const built = attributesOf(sessionCookie('tok-abc', expiresAt));
    expect(built).toEqual(['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']);
    expect(attributesOf(String(response.headers['Set-Cookie']))).toEqual(built);
    expect(attributesOf(clearedSessionCookie())).toEqual(built);
  });

  it('SPEC-4/AC-80: secure=false bỏ Secure ở cả ba hàm, phần còn lại giữ nguyên', () => {
    const response = fakeResponse();
    setSessionCookie(response, 'tok-abc', expiresAt, { secure: false });
    const expected = ['Path=/', 'HttpOnly', 'SameSite=Strict'];
    expect(attributesOf(sessionCookie('tok-abc', expiresAt, { secure: false }))).toEqual(expected);
    expect(attributesOf(String(response.headers['Set-Cookie']))).toEqual(expected);
    expect(attributesOf(clearedSessionCookie({ secure: false }))).toEqual(expected);
  });

  it('SPEC-4/AC-80: clearSessionCookie ghi header xóa đúng cookie đã đặt lúc đăng nhập', () => {
    const response = fakeResponse();
    clearSessionCookie(response);
    expect(response.headers['Set-Cookie']).toBe(clearedSessionCookie());
    expect(String(response.headers['Set-Cookie'])).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  });
});
