import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recordAlert, worstCaseAlertAt } from './alert-latency.mjs';

const config = JSON.parse(
  readFileSync(new URL('../../infra/monitoring/uptime-checks.json', import.meta.url), 'utf8'),
);

describe('alert latency', () => {
  it('SPEC-4/AC-28 cấu hình mẫu: app ngừng 09:00:00, cảnh báo không muộn hơn 09:05:00', () => {
    const at = worstCaseAlertAt(config, '2026-11-10T09:00:00+07:00');
    expect(Date.parse(at)).toBeLessThanOrEqual(Date.parse('2026-11-10T09:05:00+07:00'));
    expect(config.checks.map((c: { name: string }) => c.name)).toEqual(['login', 'mail']);
  });

  it('SPEC-4/AC-73 cảnh báo tới 09:05:01 được ghi là không đạt SPEC-4/N-06', () => {
    const r = recordAlert({ downAt: '2026-11-10T09:00:00+07:00', alertAt: '2026-11-10T09:05:01+07:00' });
    expect(r).toEqual({ latencySeconds: 301, pass: false, target: 'SPEC-4/N-06' });
    expect(recordAlert({ downAt: '2026-11-10T09:00:00+07:00', alertAt: '2026-11-10T09:05:00+07:00' }).pass).toBe(true);
  });
});
