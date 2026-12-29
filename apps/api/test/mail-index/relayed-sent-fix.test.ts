import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { RelayedSentFix } from '../../src/mail-index/relayed-sent-fix';
import { createFixRelayedSentCommand } from '../../src/ops-cli/fix-relayed-sent.command';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// SPEC-3/R-01: sửa dữ liệu đã lập chỉ mục sai (thư Groups đổi From thành alias bị ghi là alias đã gửi).
const OUTSIDE = testAddress('outside');

describe('fix-relayed-sent', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: MailHubFixture;
  let fix: RelayedSentFix;
  let a: { id: string; address: string };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'relayed-sent-fix-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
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
    hub = await seedMailHub(pool, fake);
    fix = new RelayedSentFix(pool, new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), { pauseMs: 0 });
    const account = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
    a = { id: account.id, address: account.address };
  });

  // Thư trong Gmail giả kèm dòng chỉ mục và trạng thái như bản cũ đã ghi: alias đã gửi.
  const indexedAsSent = async (to: string, extraHeaders: Record<string, string> = {}): Promise<string> => {
    const { id } = deliverMail(hub.mailbox, { from: a.address, to: [to], labelIds: ['SENT'], extraHeaders });
    await pool.query(
      `INSERT INTO message_index (hub_id, id, thread_id, internal_date, to_addresses, cc_addresses, delivered_to, from_address, labels)
       VALUES ($1, $2, $2, 1790000000000, $3, '{}', '{}', $4, '{SENT}')`,
      [hub.hubId, id, [to], a.address],
    );
    await pool.query("INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, true, true, 'active', now())", [a.id, id]);
    return id;
  };

  const rowOf = async (id: string) =>
    (
      await pool.query(
        'SELECT s.sent_by_alias, s.read, m.from_address FROM alias_message_state s JOIN message_index m ON m.id = s.gmail_message_id WHERE s.gmail_message_id = $1',
        [id],
      )
    ).rows[0];

  it('SPEC-3/AC-17: chạy thử chỉ đếm; --apply chuyển thư Groups về thư đến, giữ nguyên thư alias tự gửi; chạy lại không đổi gì', async () => {
    const relayed = await indexedAsSent(a.address, { 'X-Original-From': OUTSIDE });
    const own = await indexedAsSent(OUTSIDE);

    expect(await fix.run({ apply: false })).toEqual({ checked: 2, moved: 1, skipped: 0 });
    expect(await rowOf(relayed)).toMatchObject({ sent_by_alias: true, from_address: a.address });

    expect(await fix.run({ apply: true })).toEqual({ checked: 2, moved: 1, skipped: 0 });
    expect(await rowOf(relayed)).toEqual({ sent_by_alias: false, read: true, from_address: null });
    expect(await rowOf(own)).toEqual({ sent_by_alias: true, read: true, from_address: a.address });

    expect(await fix.run({ apply: true })).toEqual({ checked: 1, moved: 0, skipped: 0 });
  });

  it('SPEC-3/AC-17: thư Groups mà alias không phải người nhận thì để nguyên và đếm vào skipped', async () => {
    const hidden = await indexedAsSent(OUTSIDE, { 'List-ID': OUTSIDE });

    expect(await fix.run({ apply: true })).toEqual({ checked: 1, moved: 0, skipped: 1 });
    expect(await rowOf(hidden)).toMatchObject({ sent_by_alias: true });
  });

  it('SPEC-3/AC-17: lệnh mặc định chạy thử, chỉ --apply mới ghi, tham số lạ thoát 2', async () => {
    const relayed = await indexedAsSent(a.address, { 'X-Original-Sender': OUTSIDE });
    const lines: string[] = [];
    const io = { out: (line: string) => lines.push(line), err: () => undefined };
    const command = createFixRelayedSentCommand({ logger: pino({ level: 'silent' }), open: () => ({ fix, close: async () => undefined }) });

    expect(await command.run(['--force'], io)).toBe(2);
    expect(await command.run([], io)).toBe(0);
    expect(await rowOf(relayed)).toMatchObject({ sent_by_alias: true });
    expect(await command.run(['--apply'], io)).toBe(0);
    expect(await rowOf(relayed)).toMatchObject({ sent_by_alias: false });
    expect(lines).toEqual([expect.stringContaining('chạy thử'), expect.stringContaining('đã ghi')]);
  });
});
