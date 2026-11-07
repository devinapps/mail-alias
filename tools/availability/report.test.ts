import { describe, expect, it } from 'vitest';
import { monthlyReport } from './report.mjs';

// Tháng 11/2026 có 30 ngày (43 200 phút). Kết quả kiểm theo phút: chỉ liệt kê phút lỗi, phút vắng là đạt.
const MONTH = '2026-11';
const failed = (startIso: string, minutes: number) =>
  Array.from({ length: minutes }, (_, i) => ({
    at: new Date(Date.parse(startIso) + i * 60_000).toISOString(),
    ok: false,
  }));

describe('availability monthly report', () => {
  it('SPEC-4/AC-29 mail gián đoạn 216 phút trong 43 200 phút: 99,5 %, đạt', () => {
    const r = monthlyReport({ month: MONTH, checks: { login: [], mail: failed('2026-11-10T02:00:00Z', 216) }, maintenance: [] });
    expect(r.totalMinutes).toBe(43_200);
    expect(r.functions.mail.downMinutes).toBe(216);
    expect(r.functions.mail.availability).toBe(99.5);
    expect(r.functions.mail.pass).toBe(true);
  });

  it('SPEC-4/AC-30 đăng nhập gián đoạn 217 phút: dưới 99,5 %, không đạt dù mail đạt', () => {
    const r = monthlyReport({ month: MONTH, checks: { login: failed('2026-11-10T02:00:00Z', 217), mail: [] }, maintenance: [] });
    expect(r.functions.login.availability).toBeLessThan(99.5);
    expect(r.functions.login.pass).toBe(false);
    expect(r.functions.mail.pass).toBe(true);
    expect(r.pass).toBe(false);
  });

  it('SPEC-4/AC-99 180 phút bảo trì cộng 37 phút sự cố là 217 phút gián đoạn: không đạt', () => {
    const r = monthlyReport({
      month: MONTH,
      checks: { login: [], mail: failed('2026-11-12T05:00:00Z', 37) },
      maintenance: [{ start: '2026-11-11T11:00:00Z', end: '2026-11-11T14:00:00Z' }],
    });
    expect(r.functions.mail.downMinutes).toBe(217);
    expect(r.functions.mail.availability).toBeLessThan(99.5);
    expect(r.functions.mail.pass).toBe(false);
  });
});
