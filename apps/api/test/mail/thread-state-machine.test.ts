import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { withTransaction } from '../../src/db/transaction';
import { applyTransitions, transition, type StateEvent, type StateSnapshot } from '../../src/mail/thread-state.machine';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-24, SPEC-3/R-17, R-18, R-26, lưới trạng thái mục 4 SPEC-3, DSN-1/DM-28..DM-30.
const snap = (view: StateSnapshot['view'], viewBeforeTrash: StateSnapshot['viewBeforeTrash'] = null): StateSnapshot => ({ view, viewBeforeTrash });
const REFUSED = { kind: 'refused' } as const;
const moved = (view: StateSnapshot['view'], viewBeforeTrash: StateSnapshot['viewBeforeTrash'] = null) => ({ kind: 'moved', to: { view, viewBeforeTrash } });

describe('máy trạng thái thuần (PLAN-4/TK-24)', () => {
  it('SPEC-3/AC-31: Restore và Not spam trên active, Restore trên Spam, Not spam trên Trash đều bị từ chối', () => {
    expect(transition(snap('active'), 'restore')).toEqual(REFUSED);
    expect(transition(snap('active'), 'notSpam')).toEqual(REFUSED);
    expect(transition(snap('spam'), 'restore')).toEqual(REFUSED);
    expect(transition(snap('trash', 'active'), 'notSpam')).toEqual(REFUSED);
    expect(transition(snap('trash', 'spam'), 'notSpam')).toEqual(REFUSED);
  });

  it('SPEC-3/AC-85: Imported từ chối Restore và Not spam; về Inbox rồi xóa rồi Restore đưa về Inbox', () => {
    expect(transition(snap('imported'), 'restore')).toEqual(REFUSED);
    expect(transition(snap('imported'), 'notSpam')).toEqual(REFUSED);
    expect(transition(snap('imported'), 'delete')).toEqual(REFUSED);
    expect(transition(snap('imported'), 'expire')).toEqual(REFUSED);
    expect(transition(snap('imported'), 'moveToInbox')).toEqual(moved('active'));
    expect(transition(snap('active'), 'delete')).toEqual(moved('trash', 'active'));
    expect(transition(snap('trash', 'active'), 'restore')).toEqual(moved('active'));
  });

  it('SPEC-3/AC-34: xóa từ Spam đặt view_before_trash = spam, Restore về Spam; Not spam đưa Spam về active', () => {
    expect(transition(snap('spam'), 'delete')).toEqual(moved('trash', 'spam'));
    expect(transition(snap('trash', 'spam'), 'restore')).toEqual(moved('spam'));
    expect(transition(snap('spam'), 'notSpam')).toEqual(moved('active'));
  });

  it('SPEC-3/AC-32: thư đã purged trả notFound cho mọi thao tác của alias', () => {
    const events: StateEvent[] = ['delete', 'restore', 'notSpam', 'moveToInbox'];
    for (const event of events) expect(transition(snap('purged'), event)).toEqual({ kind: 'notFound' });
    expect(transition(snap('purged'), 'expire')).toEqual(REFUSED);
    expect(transition(snap('purged'), 'import')).toEqual(REFUSED);
  });

  it('SPEC-3/AC-62: Trash không có xóa vĩnh viễn; hết 30 ngày thì Trash và Spam sang purged', () => {
    expect(transition(snap('trash', 'active'), 'delete')).toEqual(REFUSED);
    expect(transition(snap('trash', 'spam'), 'expire')).toEqual(moved('purged'));
    expect(transition(snap('spam'), 'expire')).toEqual(moved('purged'));
    expect(transition(snap('active'), 'expire')).toEqual(REFUSED);
  });

  it('SPEC-3/AC-54: việc chép xếp thư active vào Imported, các view khác từ chối', () => {
    expect(transition(snap('active'), 'import')).toEqual(moved('imported'));
    for (const from of [snap('spam'), snap('trash', 'active'), snap('imported')]) expect(transition(from, 'import')).toEqual(REFUSED);
    for (const from of [snap('active'), snap('spam'), snap('trash', 'active')]) expect(transition(from, 'moveToInbox')).toEqual(REFUSED);
  });
});

describe('áp chuyển trạng thái trong giao dịch có khóa dòng (PLAN-4/TK-24)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let aliasA: string;
  let aliasB: string;
  const T0 = new Date('2026-01-01T00:00:00Z');
  const T1 = new Date('2026-01-05T00:00:00Z');

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'thread-state-machine-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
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

  const insert = (aliasId: string, id: string, view: string, before: string | null = null) =>
    pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
       VALUES ($1, $2, false, false, $3, $4, $5)`,
      [aliasId, id, view, before, T0],
    );
  const rowOf = async (aliasId: string, id: string) =>
    (
      await pool.query<{ view: string; view_before_trash: string | null; entered_view_at: Date }>(
        'SELECT view, view_before_trash, entered_view_at FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2',
        [aliasId, id],
      )
    ).rows[0];
  const run = (aliasId: string, ids: string[], event: StateEvent, now = T1) =>
    withTransaction(pool, (tx) => applyTransitions(tx, aliasId, ids, event, now));

  it('SPEC-3/AC-31: thao tác bị từ chối không đổi view, view_before_trash hay entered_view_at', async () => {
    await insert(aliasA, 'm-active', 'active');
    await insert(aliasA, 'm-spam', 'spam');
    await insert(aliasA, 'm-trash', 'trash', 'active');
    expect((await run(aliasA, ['m-active'], 'restore'))[0]?.result).toEqual(REFUSED);
    expect((await run(aliasA, ['m-active'], 'notSpam'))[0]?.result).toEqual(REFUSED);
    expect((await run(aliasA, ['m-spam'], 'restore'))[0]?.result).toEqual(REFUSED);
    expect((await run(aliasA, ['m-trash'], 'notSpam'))[0]?.result).toEqual(REFUSED);
    expect(await rowOf(aliasA, 'm-active')).toMatchObject({ view: 'active', view_before_trash: null, entered_view_at: T0 });
    expect(await rowOf(aliasA, 'm-spam')).toMatchObject({ view: 'spam', view_before_trash: null, entered_view_at: T0 });
    expect(await rowOf(aliasA, 'm-trash')).toMatchObject({ view: 'trash', view_before_trash: 'active', entered_view_at: T0 });
  });

  it('SPEC-3/AC-85: Imported từ chối Restore; về Inbox, xóa, Restore đưa về Inbox và entered_view_at đổi mỗi lần', async () => {
    await insert(aliasA, 'm1', 'imported');
    expect((await run(aliasA, ['m1'], 'restore'))[0]?.result).toEqual(REFUSED);
    expect((await run(aliasA, ['m1'], 'notSpam'))[0]?.result).toEqual(REFUSED);
    expect(await rowOf(aliasA, 'm1')).toMatchObject({ view: 'imported', entered_view_at: T0 });
    await run(aliasA, ['m1'], 'moveToInbox', new Date('2026-01-06T00:00:00Z'));
    await run(aliasA, ['m1'], 'delete', new Date('2026-01-07T00:00:00Z'));
    expect(await rowOf(aliasA, 'm1')).toMatchObject({ view: 'trash', view_before_trash: 'active', entered_view_at: new Date('2026-01-07T00:00:00Z') });
    await run(aliasA, ['m1'], 'restore', new Date('2026-01-08T00:00:00Z'));
    expect(await rowOf(aliasA, 'm1')).toMatchObject({ view: 'active', view_before_trash: null, entered_view_at: new Date('2026-01-08T00:00:00Z') });
  });

  it('SPEC-3/AC-34: xóa từ Spam rồi Restore về Spam; chỉ đổi dòng của alias gọi, alias cùng hub giữ nguyên', async () => {
    await insert(aliasA, 'm1', 'spam');
    await insert(aliasB, 'm1', 'spam');
    await run(aliasA, ['m1'], 'delete');
    expect(await rowOf(aliasA, 'm1')).toMatchObject({ view: 'trash', view_before_trash: 'spam', entered_view_at: T1 });
    expect(await rowOf(aliasB, 'm1')).toMatchObject({ view: 'spam', view_before_trash: null, entered_view_at: T0 });
    await run(aliasA, ['m1'], 'restore');
    expect(await rowOf(aliasA, 'm1')).toMatchObject({ view: 'spam', view_before_trash: null });
  });

  it('SPEC-3/AC-32: id không có dòng của alias hay đã purged trả notFound và không đổi gì', async () => {
    await insert(aliasA, 'gone', 'purged');
    await insert(aliasB, 'other', 'active');
    const results = await run(aliasA, ['gone', 'other', 'missing'], 'delete');
    expect(results.map((r) => r.result.kind)).toEqual(['notFound', 'notFound', 'notFound']);
    expect(await rowOf(aliasA, 'gone')).toMatchObject({ view: 'purged' });
    expect(await rowOf(aliasB, 'other')).toMatchObject({ view: 'active', entered_view_at: T0 });
  });

  it('SPEC-3/AC-87: nhiều thư cùng một lần gọi chuyển cùng lúc trong một giao dịch', async () => {
    for (const id of ['m1', 'm2', 'm3']) await insert(aliasA, id, 'active');
    const results = await run(aliasA, ['m1', 'm2', 'm3'], 'delete');
    expect(results.map((r) => r.result.kind)).toEqual(['moved', 'moved', 'moved']);
    for (const id of ['m1', 'm2', 'm3']) expect(await rowOf(aliasA, id)).toMatchObject({ view: 'trash', view_before_trash: 'active', entered_view_at: T1 });
  });
});
