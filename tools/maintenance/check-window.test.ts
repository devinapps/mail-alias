import { describe, expect, it } from 'vitest';
import { checkMaintenance } from './check-window.mjs';

// Giờ Việt Nam (+07:00). Danh sách ngày lễ mẫu, như tệp vận hành cập nhật hằng năm:
// 2/9/2026 (thứ Tư), một ngày nghỉ Tết thứ Năm 4/2/2027 và một ngày nghỉ bù thứ Hai 8/2/2027.
const HOLIDAYS = ['2026-09-02', '2027-02-04', '2027-02-08'];
const vn = (d: string, t: string) => `${d}T${t}:00+07:00`;
const before48h = (start: string) => new Date(Date.parse(start) - 48 * 3_600_000).toISOString();
const win = (d: string, from: string, to: string) => {
  const start = vn(d, from);
  return { start, end: vn(d, to), noticeSentAt: before48h(start) };
};

describe('checkMaintenance', () => {
  it('SPEC-4/AC-31 10:00 tới 11:00 thứ Ba vi phạm vì nằm trong giờ làm việc', () => {
    const r = checkMaintenance(win('2026-11-10', '10:00', '11:00'), HOLIDAYS);
    expect(r.ok).toBe(false);
    expect(r.violations).toEqual(['working-hours']);
  });

  it('SPEC-4/AC-65 báo trước 23 giờ vi phạm', () => {
    const r = checkMaintenance(
      { start: vn('2026-11-12', '20:00'), end: vn('2026-11-12', '22:00'), noticeSentAt: vn('2026-11-11', '21:00') },
      HOLIDAYS,
    );
    expect(r.ok).toBe(false);
    expect(r.violations).toEqual(['notice']);
  });

  it('SPEC-4/AC-66 báo trước đúng 24 giờ đạt', () => {
    const r = checkMaintenance(
      { start: vn('2026-11-12', '20:00'), end: vn('2026-11-12', '22:00'), noticeSentAt: vn('2026-11-11', '20:00') },
      HOLIDAYS,
    );
    expect(r).toEqual({ ok: true, violations: [] });
  });

  it('SPEC-4/AC-67 10:00 tới 11:00 thứ Bảy đạt', () => {
    expect(checkMaintenance(win('2026-11-14', '10:00', '11:00'), HOLIDAYS).ok).toBe(true);
  });

  it('SPEC-4/AC-68 ngày 2/9 rơi vào thứ Tư đạt', () => {
    expect(checkMaintenance(win('2026-09-02', '10:00', '11:00'), HOLIDAYS).ok).toBe(true);
    expect(checkMaintenance(win('2026-09-02', '10:00', '11:00'), []).ok).toBe(false);
  });

  it('SPEC-4/AC-74 18:00 tới 20:00 thứ Ba đạt, 17:00 tới 19:00 vi phạm', () => {
    expect(checkMaintenance(win('2026-11-10', '18:00', '20:00'), HOLIDAYS).ok).toBe(true);
    const r = checkMaintenance(win('2026-11-10', '17:00', '19:00'), HOLIDAYS);
    expect(r.ok).toBe(false);
    expect(r.violations).toEqual(['working-hours']);
  });

  it('SPEC-4/AC-100 ngày nghỉ bù thứ Hai và ngày nghỉ Tết thứ Năm trong danh sách mẫu đều đạt', () => {
    expect(checkMaintenance(win('2027-02-08', '10:00', '11:00'), HOLIDAYS).ok).toBe(true);
    expect(checkMaintenance(win('2027-02-04', '10:00', '11:00'), HOLIDAYS).ok).toBe(true);
  });

  it('SPEC-4/R-10 qua đêm kết thúc đúng 08:00 đạt, 08:01 vi phạm', () => {
    const start = vn('2026-11-10', '22:00');
    const noticeSentAt = before48h(start);
    expect(checkMaintenance({ start, end: vn('2026-11-11', '08:00'), noticeSentAt }, HOLIDAYS).ok).toBe(true);
    expect(checkMaintenance({ start, end: vn('2026-11-11', '08:01'), noticeSentAt }, HOLIDAYS).ok).toBe(false);
  });
});
