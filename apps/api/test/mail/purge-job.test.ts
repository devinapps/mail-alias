import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { withTransaction } from '../../src/db/transaction';
import { PurgeJob } from '../../src/mail/purge.job';
import { applyTransitions, type StateEvent } from '../../src/mail/thread-state.machine';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-29, SPEC-3/R-17, R-18, DSN-1/RZ-61, RZ-62: job dọn 30 ngày, đồng hồ giả lập.
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const T = new Date('2026-01-01T00:00:00Z');
const at = (ms: number) => new Date(T.getTime() + ms);

describe('job dọn 30 ngày (PLAN-4/TK-29)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let aliasA: string;
  let aliasB: string;
  let job: PurgeJob;

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'purge-job-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
    job = new PurgeJob(pool);
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await fake.stop();
  }, 120_000);
  beforeEach(async () => {
    await pool.query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    fake.reset();
    const hub = await seedMailHub(pool, fake);
    aliasA = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account.id;
    aliasB = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-b') })).account.id;
  });

  const insert = (aliasId: string, id: string, view: string, enteredAt: Date, before: string | null = null) =>
    pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
       VALUES ($1, $2, false, false, $3, $4, $5)`,
      [aliasId, id, view, before, enteredAt],
    );
  const viewOf = async (aliasId: string, id: string) =>
    (await pool.query<{ view: string }>('SELECT view FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2', [aliasId, id])).rows[0]?.view;
  const apply = (aliasId: string, id: string, event: StateEvent, now: Date) => withTransaction(pool, (tx) => applyTransitions(tx, aliasId, [id], event, now));

  it('SPEC-3/AC-101: A xóa lúc t và B lúc t + 10 ngày; m1 rời Trash của A ở t + 30 ngày + 1 phút, của B ở t + 40 ngày + 1 phút', async () => {
    await insert(aliasA, 'm1', 'trash', T, 'active');
    await insert(aliasB, 'm1', 'trash', at(10 * DAY), 'active');
    await job.purge(at(30 * DAY - MINUTE));
    expect([await viewOf(aliasA, 'm1'), await viewOf(aliasB, 'm1')]).toEqual(['trash', 'trash']);
    await job.purge(at(30 * DAY + MINUTE));
    expect([await viewOf(aliasA, 'm1'), await viewOf(aliasB, 'm1')]).toEqual(['purged', 'trash']);
    await job.purge(at(40 * DAY + MINUTE));
    expect([await viewOf(aliasA, 'm1'), await viewOf(aliasB, 'm1')]).toEqual(['purged', 'purged']);
  });

  it('SPEC-3/AC-102: Not spam của A lúc t + 5 ngày; Spam của B hết ở t + 30 ngày + 1 phút, Inbox của A giữ nguyên', async () => {
    await insert(aliasA, 'm1', 'spam', T);
    await insert(aliasB, 'm1', 'spam', T);
    await apply(aliasA, 'm1', 'notSpam', at(5 * DAY));
    await job.purge(at(30 * DAY - MINUTE));
    expect([await viewOf(aliasA, 'm1'), await viewOf(aliasB, 'm1')]).toEqual(['active', 'spam']);
    await job.purge(at(30 * DAY + MINUTE));
    expect([await viewOf(aliasA, 'm1'), await viewOf(aliasB, 'm1')]).toEqual(['active', 'purged']);
  });

  it('SPEC-3/AC-32: thư đã purged trả notFound cho Restore, xóa, Not spam, về Inbox; Imported và active không bị dọn', async () => {
    await insert(aliasA, 'sp', 'spam', T);
    await insert(aliasA, 'imp', 'imported', T);
    await insert(aliasA, 'act', 'active', T);
    expect(await job.purge(at(31 * DAY))).toBe(1);
    expect(await viewOf(aliasA, 'sp')).toBe('purged');
    expect(await viewOf(aliasA, 'imp')).toBe('imported');
    expect(await viewOf(aliasA, 'act')).toBe('active');
    for (const event of ['restore', 'delete', 'notSpam', 'moveToInbox'] as const) {
      expect((await apply(aliasA, 'sp', event, at(32 * DAY)))[0]?.result).toEqual({ kind: 'notFound' });
    }
    expect(await viewOf(aliasA, 'sp')).toBe('purged');
    expect(await job.purge(at(33 * DAY))).toBe(0);
  });

  it('SPEC-3/AC-32: job có tên, lịch và catchUp để registry nhận', () => {
    expect(job.name).toBe('mail-purge');
    expect(job.schedule.trim().split(/\s+/)).toHaveLength(5);
    expect(job.catchUp).toBe(false);
  });
});
