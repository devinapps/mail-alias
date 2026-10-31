import { describe, expect, it } from 'vitest';
import { assertMailPerf, checkMailPerf, MailPerfError, percentile } from './percentile';

// 500 mẫu: `fast` mẫu bằng `base`, phần còn lại bằng `slow` (xáo thứ tự để chứng tỏ bộ tính tự sắp xếp).
function samples(base: number, fast: number, slow: number): number[] {
  const values = [...Array.from({ length: fast }, () => base), ...Array.from({ length: 500 - fast }, () => slow)];
  return values.reverse();
}

// Nearest-rank: p95 của 500 mẫu là mẫu thứ 475 sau khi sắp xếp, nên 475 mẫu nhanh và 25 mẫu chậm cho p95 = mẫu nhanh.
const atLimit = (limit: number) => samples(limit, 475, limit * 10);
const overLimit = (limit: number) => samples(limit, 474, limit + 1);

describe('percentile', () => {
  it('nearest-rank: p95 của 1..100 là 95', () => {
    expect(percentile(Array.from({ length: 100 }, (_, i) => 100 - i), 95)).toBe(95);
  });

  it('SPEC-3/AC-118 (hành vi phụ): hạng nearest-rank chính xác với p tổng quát (p7 của n=100 và n=200 là hạng 7 và 14, không bị sai số dấu phẩy động)', () => {
    expect(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 7)).toBe(7);
    expect(percentile(Array.from({ length: 200 }, (_, i) => i + 1), 7)).toBe(14);
  });

  it('SPEC-3/AC-118 (hành vi phụ): p ngoài (0, 100] hoặc không phải số thì ném MailPerfError thay vì trả undefined', () => {
    for (const p of [0, -5, 100.5, 101, Number.NaN]) expect(() => percentile([1, 2, 3], p), String(p)).toThrow(MailPerfError);
    expect(percentile([1, 2, 3], 100)).toBe(3);
  });

  it('báo lỗi khi không có mẫu', () => {
    expect(() => percentile([], 95)).toThrow(MailPerfError);
  });
});

describe('SPEC-3/AC-118 bộ tính p95 cho SPEC-3/N-01 và SPEC-3/N-02', () => {
  it('SPEC-3/AC-118 đạt khi p95 mở Inbox đúng 1,5 s và p95 mở thư đúng 1 s (≤ gồm cả biên)', () => {
    const result = checkMailPerf({ inboxMs: atLimit(1500), openMessageMs: atLimit(1000) });
    expect(result).toMatchObject({
      ok: true,
      inbox: { p95: 1500, limitMs: 1500, ok: true },
      openMessage: { p95: 1000, limitMs: 1000, ok: true },
    });
    expect(() => assertMailPerf({ inboxMs: atLimit(1500), openMessageMs: atLimit(1000) })).not.toThrow();
  });

  it('SPEC-3/AC-118 báo lỗi khi p95 mở Inbox lớn hơn 1,5 s', () => {
    const input = { inboxMs: overLimit(1500), openMessageMs: atLimit(1000) };
    expect(checkMailPerf(input)).toMatchObject({ ok: false, inbox: { p95: 1501, ok: false }, openMessage: { ok: true } });
    expect(() => assertMailPerf(input)).toThrow(/mở Inbox.*1501.*1500/);
  });

  it('SPEC-3/AC-118 báo lỗi khi p95 mở thư lớn hơn 1 s', () => {
    const input = { inboxMs: atLimit(1500), openMessageMs: overLimit(1000) };
    expect(checkMailPerf(input)).toMatchObject({ ok: false, inbox: { ok: true }, openMessage: { p95: 1001, ok: false } });
    expect(() => assertMailPerf(input)).toThrow(/mở thư.*1001.*1000/);
  });

  it('SPEC-3/AC-118 báo cả hai mức khi cả hai vượt', () => {
    expect(() => assertMailPerf({ inboxMs: overLimit(1500), openMessageMs: overLimit(1000) })).toThrow(/mở Inbox[\s\S]*mở thư/);
  });

  it('SPEC-3/AC-118 không coi ít hơn 500 mẫu mỗi loại là bằng chứng', () => {
    expect(() => checkMailPerf({ inboxMs: Array.from({ length: 499 }, () => 100), openMessageMs: atLimit(1000) })).toThrow(/500/);
    expect(() => checkMailPerf({ inboxMs: atLimit(1500), openMessageMs: Array.from({ length: 10 }, () => 100) })).toThrow(/500/);
  });
});
