import { describe, expect, it } from 'vitest';
import { ClientIpResolver, normalizeIp, sourceKeyOf } from '../../src/auth/client-ip';

const resolver = new ClientIpResolver();
const request = (headers: Record<string, unknown>, remote?: string) => ({ headers, ip: remote, socket: { remoteAddress: remote } });

describe('IP nguồn của client (SPEC-1/R-12, DSN-1/API-01)', () => {
  it('SPEC-1/AC-76 IP lấy từ X-Forwarded-For do proxy tin cậy đặt: hai client sau cùng một proxy là hai nguồn khác nhau', () => {
    const proxy = '172.18.0.2';
    expect(resolver.resolve(request({ 'x-forwarded-for': '198.51.100.7' }, proxy))).toBe('198.51.100.7');
    expect(resolver.resolve(request({ 'x-forwarded-for': '198.51.100.8' }, proxy))).toBe('198.51.100.8');
  });

  it('DSN-1/API-01 chỉ tin mục CUỐI của X-Forwarded-For (mục do proxy tin cậy thêm), không tin mục client tự gửi ở đầu', () => {
    expect(resolver.resolve(request({ 'x-forwarded-for': '6.6.6.6, 7.7.7.7,  198.51.100.7 ' }, '172.18.0.2'))).toBe('198.51.100.7');
    expect(resolver.resolve(request({ 'x-forwarded-for': ['6.6.6.6', '198.51.100.9'] }, '172.18.0.2'))).toBe('198.51.100.9');
  });

  it('DSN-1/API-01 không có header thì dùng địa chỉ kết nối; header hỏng hoặc rỗng cũng vậy (không bao giờ tin chuỗi không phải IP)', () => {
    expect(resolver.resolve(request({}, '::ffff:127.0.0.1'))).toBe('127.0.0.1');
    expect(resolver.resolve(request({ 'x-forwarded-for': '' }, '203.0.113.5'))).toBe('203.0.113.5');
    expect(resolver.resolve(request({ 'x-forwarded-for': 'khong-phai-ip' }, '203.0.113.5'))).toBe('203.0.113.5');
    expect(resolver.resolve(request({ 'x-forwarded-for': '198.51.100.7, <script>' }, '203.0.113.5'))).toBe('203.0.113.5');
    expect(resolver.resolve(request({}, undefined))).toBeNull();
  });

  it('SPEC-1/AC-77 IPv6 rút về dải /64: cùng /64 cùng khóa, /64 khác thì khác', () => {
    expect(sourceKeyOf('2001:db8:1:1::1')).toBe('2001:db8:1:1::/64');
    expect(sourceKeyOf('2001:db8:1:1::2')).toBe(sourceKeyOf('2001:db8:1:1::3'));
    expect(sourceKeyOf('2001:DB8:1:1:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:1::/64');
    expect(sourceKeyOf('2001:db8:1:2::1')).not.toBe(sourceKeyOf('2001:db8:1:1::1'));
    expect(sourceKeyOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(sourceKeyOf('::1')).toBe('0:0:0:0::/64');
    expect(sourceKeyOf('64:ff9b::1.2.3.4')).toBe('64:ff9b:0:0::/64');
  });

  it('SPEC-1/R-12 IPv4 là chính nó; IPv4 viết dạng IPv6 (::ffff:a.b.c.d, cả dạng hex) về IPv4; zone id bị bỏ; không phải IP là null', () => {
    expect(sourceKeyOf('203.0.113.10')).toBe('203.0.113.10');
    expect(normalizeIp('::ffff:203.0.113.10')).toBe('203.0.113.10');
    expect(normalizeIp('::ffff:cb00:710a')).toBe('203.0.113.10');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80::1');
    expect(normalizeIp('2001:db8:1:1::1')).toBe('2001:db8:1:1::1');
    for (const bad of ['', '   ', 'abc', '1.2.3', '1.2.3.4.5', '999.1.1.1', ':::', null, undefined]) expect(normalizeIp(bad), String(bad)).toBeNull();
    expect(sourceKeyOf(normalizeIp('::ffff:203.0.113.10')!)).toBe('203.0.113.10');
  });
});
