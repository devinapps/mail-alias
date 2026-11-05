import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dialDigits, meetLink } from '../../src/calendar/meet-link';

// Tệp mẫu độc dùng chung với test web (DSN-2/RZ-17).
const samples = JSON.parse(readFileSync(join(__dirname, 'meet-link-samples.json'), 'utf8')) as {
  rejected: string[];
  accepted: { input: string; link: string }[];
  dial: { number: string; pin: string; digits: { number: string; pin: string } }[];
};

describe('meet-link (api)', () => {
  it('SPEC-8/AC-51 link javascript:, data:, http:, host meet.google.com.evil.com, link Meet trong trang khác, host có user-info đều bị từ chối', () => {
    for (const input of samples.rejected) expect(meetLink(input), input).toBeNull();
  });

  it('SPEC-8/AC-52 https://meet.google.com/abc-defg-hij?authuser=1 cho link Join https://meet.google.com/abc-defg-hij', () => {
    expect(meetLink('https://meet.google.com/abc-defg-hij?authuser=1')).toBe('https://meet.google.com/abc-defg-hij');
    for (const s of samples.accepted) expect(meetLink(s.input), s.input).toBe(s.link);
  });

  it('SPEC-8/AC-78 số "+84 28 1234 abc" và PIN "12#3" chỉ giữ chữ số', () => {
    expect(dialDigits('+84 28 1234 abc', '12#3')).toEqual({ number: '84281234', pin: '123' });
    for (const s of samples.dial) expect(dialDigits(s.number, s.pin)).toEqual(s.digits);
  });
});
