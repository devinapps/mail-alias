import { describe, expect, it } from 'vitest';
import { setSessionCookie } from '../../src/common/session-cookie';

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
