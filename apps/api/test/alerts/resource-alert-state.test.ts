import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { ResourceAlertRepository } from '../../src/alerts/resource-alert.repository';
import { ResourceAlertCounter, type ResourceMetric } from '../../src/alerts/resource-alert.state';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);
const minutes = (start: string, count: number): Date[] => Array.from({ length: count }, (_, i) => new Date(T(start).getTime() + i * 60_000));

describe('bộ đếm chuỗi cảnh báo tài nguyên (DSN-1/RZ-100, DSN-1/DM-46, SPEC-4/R-24)', () => {
  let db: TestDatabase;
  let pool: Pool;
  let counter: ResourceAlertCounter;
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();

  beforeAll(async () => {
    db = await createTestDatabase();
    pool = new Pool({ connectionString: db.connectionUri });
    await runMigrations(pool);
    counter = new ResourceAlertCounter(new ResourceAlertRepository(pool), 'production', { send });
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await pool.query('DELETE FROM alert_incident');
    await pool.query('DELETE FROM resource_alert_state');
    send.mockReset().mockResolvedValue(true);
  });

  const measure = async (metric: ResourceMetric, at: Date, value: number) => counter.measure(metric, at, value);
  const series = async (metric: ResourceMetric, start: string, values: number[]) => {
    const times = minutes(start, values.length);
    for (let i = 0; i < values.length; i++) await measure(metric, times[i]!, values[i]!);
  };
  // Chuỗi đang mở: 5 lần đo 71 % từ 12:00:00 (thư bắt đầu đã gửi), rồi xóa ghi nhận thư.
  const openCpu = async (start: string) => {
    await series('cpu', start, [71, 71, 71, 71, 71]);
    expect(send).toHaveBeenCalledTimes(1);
    send.mockClear();
  };

  it('SPEC-4/AC-142 đúng 70 % ở 30 lần đo cho CPU rồi cho bộ nhớ: không có cảnh báo nào', async () => {
    await series('cpu', '09:00:00', Array(30).fill(65));
    await series('memory', '09:00:00', Array(30).fill(65));
    await series('cpu', '09:30:00', Array(30).fill(70));
    await series('memory', '09:30:00', Array(30).fill(70));
    expect(send).not.toHaveBeenCalled();
    expect((await pool.query('SELECT 1 FROM alert_incident')).rowCount).toBe(0);
  });

  it('SPEC-4/AC-143 71 % lúc 10:00 tới 10:03, 65 % lúc 10:04, 71 % lúc 10:05 tới 10:08: không cảnh báo tới 10:08:59', async () => {
    await series('cpu', '10:00:00', [71, 71, 71, 71, 65, 71, 71, 71, 71]);
    expect(send).not.toHaveBeenCalled();
    // Lần đo thứ 5 liên tiếp trên 70 (10:09:00) mới mở sự cố, started_at là mốc lần đo đó.
    await measure('cpu', T('10:09:00'), 71);
    expect(send).toHaveBeenCalledTimes(1);
    const { rows } = await pool.query('SELECT subject_kind, subject, check_name, started_at FROM alert_incident');
    expect(rows).toEqual([{ subject_kind: 'environment', subject: 'production', check_name: 'cpu', started_at: T('10:09:00') }]);
    expect(JSON.stringify(send.mock.calls[0])).toContain('CPU');
    expect(JSON.stringify(send.mock.calls[0])).toContain('production');
  });

  it('SPEC-4/AC-145 71 % và 69 % xen kẽ mỗi phút trong 60 phút: không có cảnh báo nào', async () => {
    await series('cpu', '10:00:00', Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 71 : 69)));
    expect(send).not.toHaveBeenCalled();
  });

  it('SPEC-4/AC-150 71 % lúc 10:00 tới 10:03, không đo lúc 10:04, 71 % lúc 10:05 tới 10:08: không cảnh báo tới 10:08:59', async () => {
    await series('cpu', '10:00:00', [71, 71, 71, 71]);
    await series('cpu', '10:05:00', [71, 71, 71, 71]);
    expect(send).not.toHaveBeenCalled();
    const { rows } = await pool.query('SELECT above_streak, below_streak FROM resource_alert_state WHERE metric = $1', ['cpu']);
    expect(rows).toEqual([{ above_streak: 4, below_streak: 0 }]);
  });

  it('SPEC-4/AC-146 chuỗi CPU đang mở: 60 % bốn lần, 71 % lúc 12:35, 60 % từ 12:36: đúng một thư hết sau lần đo 12:40:00', async () => {
    await openCpu('12:26:00');
    await series('cpu', '12:31:00', [60, 60, 60, 60, 71, 60, 60, 60, 60]);
    expect(send).not.toHaveBeenCalled();
    await measure('cpu', T('12:40:00'), 60);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = JSON.stringify(send.mock.calls[0]);
    expect(mail).toContain('CPU');
    expect(mail).toContain('production');
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE resolved_at IS NULL')).rowCount).toBe(0);
    await series('cpu', '12:41:00', [60, 60, 60, 60, 60]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('SPEC-4/AC-147 chuỗi CPU vừa mở: 71 % và 69 % xen kẽ 30 phút: không thư hết, không thư bắt đầu mới', async () => {
    await openCpu('12:00:00');
    await series('cpu', '12:05:00', Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 71 : 69)));
    expect(send).not.toHaveBeenCalled();
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE resolved_at IS NULL')).rowCount).toBe(1);
  });
});
