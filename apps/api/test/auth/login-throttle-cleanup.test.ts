import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginThrottleCleanupJob } from '../../src/auth/login-throttle-cleanup.job';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { LOGIN_THROTTLE_OPTIONS } from '../../src/auth/login-throttle.service';
import { createLogger } from '../../src/common/logging/logger';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('dọn bảng khóa tạm đăng nhập (khe của PLAN-2/TK-06)', () => {
  let harness: Harness;
  let pool: Pool;
  let clock: { now(): Date };
  let job: LoginThrottleCleanupJob;
  const original = { now: undefined as undefined | (() => Date) };

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
    job = new LoginThrottleCleanupJob(pool, clock, harness.app.get(LOGIN_THROTTLE_OPTIONS, { strict: false }));
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    original.now = clock.now;
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const runAt = async (time: string) => {
    const at = T(time);
    clock.now = () => at;
    await job.run({ job: job.name, scheduledFor: at, logger: createLogger() });
  };
  const count = async (table: string) => Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

  it('xóa dòng login_failure cũ hơn cửa sổ (15 phút) cộng đệm 1 phút, login_lock hết hạn quá đệm và login_account_reset cũ hơn cửa sổ cộng đệm; giữ các dòng còn trong cửa sổ hoặc trong đệm', async () => {
    await pool.query("INSERT INTO login_failure (account_key, source_key, at) VALUES ('a', '1.1.1.1', $1), ('a', '1.1.1.1', $2), ('a', '1.1.1.1', $3)", [T('09:43:59'), T('09:44:00'), T('09:44:01')]);
    await pool.query("INSERT INTO login_lock (scope, key, locked_at, locked_until) VALUES ('account', 'a', $1, $2), ('source', '1.1.1.1', $3, $4)", [T('09:30:00'), T('09:58:59'), T('09:40:00'), T('10:00:01')]);
    await pool.query("INSERT INTO login_account_reset (account_key, reset_at) VALUES ('a', $1), ('b', $2)", [T('09:44:00'), T('09:50:00')]);
    await runAt('10:00:00');
    expect((await pool.query('SELECT at FROM login_failure ORDER BY at')).rows.map((row) => row.at)).toEqual([T('09:44:01')]);
    expect((await pool.query('SELECT scope FROM login_lock')).rows).toEqual([{ scope: 'source' }]);
    expect((await pool.query('SELECT account_key FROM login_account_reset')).rows).toEqual([{ account_key: 'b' }]);
  });

  it('không đổi kết quả đếm nào: sau khi dọn, 4 lần sai còn trong cửa sổ vẫn cộng với lần sai kế tiếp thành khóa, các lần sai cũ không bị tính', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    clock.now = () => T('09:00:00');
    const login = (password: string) =>
      fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' }, body: JSON.stringify({ address: account.address, password }) });
    // 3 lần sai lúc 09:00 (sẽ ra khỏi cửa sổ), 4 lần lúc 09:50 (còn trong cửa sổ lúc 10:00).
    for (let i = 0; i < 3; i += 1) await login('Sai1!sai');
    clock.now = () => T('09:50:00');
    for (let i = 0; i < 4; i += 1) await login('Sai1!sai');
    expect(await count('login_failure')).toBe(7);
    await runAt('10:00:00');
    expect(await count('login_failure')).toBe(4);
    // Lần sai thứ 5 trong cửa sổ: đúng ngưỡng, khóa (thất bại chung), rồi lần sau 429, như khi chưa dọn.
    clock.now = () => T('10:00:00');
    expect((await login('Sai1!sai')).status).toBe(401);
    expect((await login(' ')).status).toBe(429);
  });

  it('job lịch hằng giờ theo UTC, không chạy bù', () => {
    expect(job.name).toBe('login-throttle-cleanup');
    expect(job.schedule).toBe('10 * * * *');
    expect(job.catchUp).toBe(false);
  });
});
