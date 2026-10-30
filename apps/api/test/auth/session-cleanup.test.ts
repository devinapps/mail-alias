import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SessionCleanupJob } from '../../src/auth/session-cleanup.job';
import { SessionRepository } from '../../src/auth/session.repository';
import { SessionService } from '../../src/auth/session.service';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { JobRegistry, nextMark } from '../../src/jobs/job-registry';
import { seedAccount } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const MIGRATION_FILES = ['0001_hub_account.sql', '0002_session_login.sql'];
const TTL_SECONDS = 24 * 3600;
const T0 = new Date('2026-03-10T08:00:00.000Z');
const at = (offsetSeconds: number): Date => new Date(T0.getTime() + offsetSeconds * 1000);

class FakeClock {
  current = T0;
  now(): Date {
    return this.current;
  }
}

describe('job dọn phiên hết hạn (DSN-1/RZ-05, DSN-1/CMP-13)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let sessions: SessionService;
  let job: SessionCleanupJob;
  const clock = new FakeClock();

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'session-cleanup-'));
    for (const file of MIGRATION_FILES) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
    const repository = new SessionRepository(pool);
    sessions = new SessionService(repository, TTL_SECONDS, clock);
    job = new SessionCleanupJob(repository, clock);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    clock.current = T0;
    await pool.query('DELETE FROM session');
    await pool.query('DELETE FROM account');
  });

  const remaining = async (): Promise<number> => (await pool.query('SELECT 1 FROM session')).rowCount ?? 0;
  const run = (now: Date) => {
    clock.current = now;
    return job.run({ job: job.name, scheduledFor: now, logger: createLogger() });
  };

  it('SPEC-1/AC-66 phiên hết hạn 08:00:00 không còn trong kho ở 08:00:00 ngày hôm sau', async () => {
    const { account } = await seedAccount(pool);
    await sessions.create(account.id);
    expect(await remaining()).toBe(1);

    await run(at(TTL_SECONDS));
    expect(await remaining()).toBe(0);
  });

  it('SPEC-1/AC-66 job chỉ xóa phiên đã hết hạn (expires_at <= bây giờ), giữ phiên còn hạn một giây', async () => {
    const { account } = await seedAccount(pool);
    await sessions.create(account.id);
    clock.current = at(1);
    const live = await sessions.create(account.id); // hết hạn 08:00:01 ngày sau

    await run(at(TTL_SECONDS - 1));
    expect(await remaining(), 'chưa phiên nào hết hạn').toBe(2);

    await run(at(TTL_SECONDS));
    const { rows } = await pool.query<{ token_hash: Buffer }>('SELECT token_hash FROM session');
    expect(rows, 'chỉ phiên mở lúc 08:00:00 bị xóa').toHaveLength(1);
    expect(live.expiresAt).toEqual(at(TTL_SECONDS + 1));
  });

  it('SPEC-1/AC-66 job đăng ký được vào JobRegistry, chạy mỗi giờ theo UTC (DSN-1/RZ-05)', () => {
    expect(job.name).toBe('session-cleanup');
    const registry = new JobRegistry();
    expect(() => registry.register(job)).not.toThrow();

    // Mốc chạy cách nhau đúng một giờ, và 08:00:00 là một mốc: job chạy ở mốc này dọn được phiên hết hạn đúng 08:00:00.
    const first = nextMark(job.schedule, 'UTC', at(-1));
    const second = nextMark(job.schedule, 'UTC', first);
    expect(first).toEqual(T0);
    expect(second.getTime() - first.getTime()).toBe(3600 * 1000);
  });
});
