import { describe, expect, it } from 'vitest';
import { ProcHostMetrics } from '../../src/alerts/host-metrics';

// Quy ước mục 8 của PLAN-5: CPU là phần trăm thời gian không rảnh giữa hai lần đọc /proc/stat; bộ nhớ là 1 - MemAvailable / MemTotal.
const stat = (user: number, idle: number) => `cpu  ${user} 0 0 ${idle} 0 0 0 0 0 0\ncpu0 1 0 0 1 0 0 0 0 0 0\n`;

const reader = (files: Record<string, string[]>) => {
  const calls: Record<string, number> = {};
  return async (path: string): Promise<string> => {
    const list = files[path];
    if (!list) throw new Error('ENOENT');
    const i = calls[path] ?? 0;
    calls[path] = i + 1;
    return list[Math.min(i, list.length - 1)]!;
  };
};

describe('số đo CPU và bộ nhớ của host qua /proc (DSN-1/RZ-100)', () => {
  it('CPU: lần đọc đầu chưa có số, lần sau là phần trăm không rảnh của khoảng chênh', async () => {
    const metrics = new ProcHostMetrics('/host/proc', reader({ '/host/proc/stat': [stat(1000, 9000), stat(1710, 9290)] }));
    expect(await metrics.cpu()).toBeNull();
    expect(await metrics.cpu()).toBeCloseTo(71, 5);
  });

  it('bộ nhớ: 1 - MemAvailable / MemTotal', async () => {
    const meminfo = 'MemTotal:       1000000 kB\nMemFree:          10000 kB\nMemAvailable:     290000 kB\n';
    const metrics = new ProcHostMetrics('/host/proc', reader({ '/host/proc/meminfo': [meminfo] }));
    expect(await metrics.memory()).toBeCloseTo(71, 5);
  });

  it('không đọc được hay nội dung lạ: null', async () => {
    const metrics = new ProcHostMetrics('/host/proc', reader({ '/host/proc/meminfo': ['rác'] }));
    expect(await metrics.cpu()).toBeNull();
    expect(await metrics.memory()).toBeNull();
  });
});
