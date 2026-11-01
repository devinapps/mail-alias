import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { maskAddress, maskAddressesIn } from './address-mask';
import { createLogger } from './logger';

// PLAN-4/TK-60, SPEC-3/R-29, DSN-1/RZ-73: địa chỉ người gửi, người nhận chỉ vào log dạng che l***@domain.
const LAN = 'lan@company-domain';
const MINH = 'minh@company-domain';

function capture(): { raw: () => string; stream: Writable } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  return { stream, raw: () => chunks.join('') };
}

describe('che địa chỉ trong log (PLAN-4/TK-60)', () => {
  it('SPEC-3/AC-117: maskAddress giữ chữ đầu và miền, che phần còn lại của tên', () => {
    expect(maskAddress(LAN)).toBe('l***@company-domain');
    expect(maskAddress(MINH)).toBe('m***@company-domain');
  });

  it('SPEC-3/AC-117: maskAddressesIn che mọi địa chỉ trong chuỗi, kể cả dạng "Tên <địa chỉ>" và danh sách', () => {
    expect(maskAddressesIn(`Lan <${LAN}>, ${MINH}; x.y+tag@mail.example.invalid`)).toBe(
      'Lan <l***@company-domain>, m***@company-domain; x***@mail.example.invalid',
    );
    expect(maskAddressesIn('không có địa chỉ')).toBe('không có địa chỉ');
  });

  it('SPEC-3/AC-117: che hai lần không đổi kết quả', () => {
    const once = maskAddressesIn(`${LAN} ${MINH}`);
    expect(maskAddressesIn(once)).toBe(once);
  });

  it('SPEC-3/AC-117: logger che địa chỉ trong msg, trường chuỗi, mảng, object lồng và bindings của child', () => {
    const out = capture();
    const logger = createLogger({ stream: out.stream });
    logger.child({ actor: LAN }).info({ sender: LAN, recipients: [MINH], nested: { peer: `Minh <${MINH}>` } }, `gửi từ ${LAN} tới ${MINH}`);

    const raw = out.raw();
    expect(raw).not.toContain(LAN);
    expect(raw).not.toContain(MINH);
    expect(raw).toContain('l***@company-domain');
    expect(raw).toContain('m***@company-domain');
  });

  it('SPEC-3/AC-117: không đổi việc che mật khẩu trong URL userinfo và token', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info({ url: 'https://svc:ZZ-Pass-91!@host.example.invalid/x?token=abc' }, 'call');
    const raw = out.raw();
    expect(raw).not.toContain('ZZ-Pass-91!');
    expect(raw).not.toContain('token=abc');
    expect(raw).toContain('host.example.invalid');
  });
});
