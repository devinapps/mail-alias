import 'reflect-metadata';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { runMigrations, MIGRATIONS_DIR } from '../../src/db/migrate';
import { DirectoryClient } from '../../src/google/directory.client';
import type { CliIo } from '../../src/ops-cli/main';
import { createMigrateCommand } from '../../src/ops-cli/migrate/migrate.command';
import { DynamoOldAppReader, type OldApp, type OldAppReader, type OldAlias } from '../../src/ops-cli/migrate/old-app.reader';
import { AddressLock } from '../../src/provisioning/address-lock';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ReadyService } from '../../src/provisioning/ready.service';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import type { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import type { ProbeOutboundStep } from '../../src/provisioning/steps/probe-outbound.step';
import { testAddress } from '../support/accounts';
import { FakeClock, FakeGoogle } from '../support/fake-google';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-36, DSN-1/RZ-43: ops-cli migrate --preview/--apply. Postgres thật (createTestDatabase), app cũ qua cổng đọc tiêm, Google là máy chủ giả
// qua HTTP thật (đếm tải khi giữ chỗ), hai thư thử là bước giả đạt hoặc không đạt nhưng ReadyService thật.
const HASH = '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ012345';

describe('ops-cli migrate (PLAN-3/TK-36)', () => {
  const fake = new FakeGoogle();
  let database: TestDatabase;
  let pool: Pool;
  let slots: SlotReservationService;
  let ready: ReadyService;
  let probesPass = true;

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    await runMigrations(pool, { dir: MIGRATIONS_DIR });
    const directory = new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: testAddress('dir-admin'), baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    slots = new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directory));
    const probe = (name: string) => ({ name, run: async () => (probesPass ? { status: 'done' } : { status: 'failed', failure: { kind: 'timeout', message: `${name} lỗi` } }) });
    ready = new ReadyService(pool, new ProvisioningStepRepository(pool), probe('probe_inbound') as unknown as ProbeInboundStep, probe('probe_outbound') as unknown as ProbeOutboundStep);
  }, 600_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    probesPass = true;
    for (const table of ['provisioning_step', 'slot_reservation', 'cleanup_leftover', 'account', 'hub']) await pool.query(`DELETE FROM ${table}`);
  });

  const alias = (address: string, hubAddress: string, fields: Partial<OldAlias> = {}): OldAlias => ({
    address,
    displayName: 'Ten Cu',
    role: 'alias',
    passwordHash: HASH,
    hubAddress,
    state: 'enabled',
    leftovers: [],
    ...fields,
  });
  const run = async (old: OldApp, args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
    const reader: OldAppReader = { read: async () => old };
    const command = createMigrateCommand({
      logger: createLogger({ stream: { write: () => undefined } }),
      reader,
      open: () => ({ pool, close: async () => undefined }),
      google: () => ({ lock: new AddressLock(pool), slots, ready, clock: new FakeClock() }),
    });
    const code = await command.run(args, io);
    return { code, out, err };
  };
  const counts = async () =>
    (await pool.query<{ hub: number; account: number; slot: number; leftover: number }>(
      `SELECT (SELECT COUNT(*) FROM hub)::int AS hub, (SELECT COUNT(*) FROM account)::int AS account,
              (SELECT COUNT(*) FROM slot_reservation)::int AS slot, (SELECT COUNT(*) FROM cleanup_leftover)::int AS leftover`,
    )).rows[0]!;
  const account = async (address: string) =>
    (await pool.query<{ state: string; hub: string; migrated_disabled: boolean; password_hash: string }>(
      'SELECT a.state, h.address AS hub, a.migrated_disabled, a.password_hash FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.address = $1',
      [address],
    )).rows[0];
  const hubsOf = (names: string[]) => names.map((name) => testAddress(name));

  it('SPEC-2/AC-61 app cũ có 5 hub và 60 alias: sau --apply app mới có 5 hub và 60 tài khoản alias, mỗi alias trỏ đúng hub như app cũ; chạy lại không thêm dòng', async () => {
    const hubs = hubsOf(['hub1', 'hub2', 'hub3', 'hub4', 'hub5']);
    for (const hub of hubs) fake.addUser(hub);
    const aliases = Array.from({ length: 60 }, (_, index) => alias(testAddress(`a${index}`), hubs[index % 5]!));
    const old: OldApp = { hubs: hubs.map((address) => ({ address, state: 'enabled' })), aliases };

    const first = await run(old, ['--apply']);

    expect(first.code).toBe(0);
    expect((await counts()).hub).toBe(5);
    const rows = (await pool.query<{ address: string; hub: string }>("SELECT a.address, h.address AS hub FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.role = 'alias'")).rows;
    expect(rows).toHaveLength(60);
    for (const row of rows) expect(row.hub).toBe(aliases.find((candidate) => candidate.address === row.address)!.hubAddress);
    // Hai thư thử đạt: không còn chỗ giữ, mọi alias enabled.
    expect((await pool.query("SELECT 1 FROM account WHERE state = 'enabled'")).rowCount).toBe(60);

    const second = await run(old, ['--apply']);
    expect(second.code).toBe(0);
    expect(await counts()).toMatchObject({ hub: 5, account: 60, slot: 0 });
  });

  it('SPEC-2/AC-72 alias enabled ở app cũ: sau --apply với thư thử chưa đạt ở setup incomplete (giữ chỗ migrate, password_hash chép nguyên); chạy lại khi thư thử đạt thì thành enabled', async () => {
    const hub = testAddress('hub1');
    const address = testAddress('dung');
    fake.addUser(hub);
    const old: OldApp = { hubs: [{ address: hub, state: 'enabled' }], aliases: [alias(address, hub)] };
    probesPass = false;

    const first = await run(old, ['--apply']);

    expect(first.code).toBe(1);
    expect(await account(address)).toMatchObject({ state: 'setup_incomplete', hub, migrated_disabled: false, password_hash: HASH });
    expect((await pool.query("SELECT kind FROM slot_reservation")).rows).toEqual([{ kind: 'migrate' }]);

    probesPass = true;
    const second = await run(old, ['--apply']);

    expect(second.code).toBe(0);
    expect(await account(address)).toMatchObject({ state: 'enabled' });
    expect((await counts()).slot).toBe(0);
    expect((await counts()).account).toBe(1);
  });

  it('SPEC-2/AC-120 alias disabled và alias clean-up pending (còn sót send-as): preview liệt kê cả hai và không đổi gì; --apply: disabled qua kiểm ready, clean-up pending kèm cleanup_leftover send_as', async () => {
    const hub = testAddress('hub1');
    const disabled = testAddress('em');
    const pending = testAddress('phuc');
    fake.addUser(hub);
    const old: OldApp = {
      hubs: [{ address: hub, state: 'enabled' }],
      aliases: [alias(disabled, hub, { state: 'disabled' }), alias(pending, hub, { state: 'cleanup_pending', leftovers: ['send_as'] })],
    };

    const preview = await run(old, ['--preview']);

    expect(preview.code).toBe(0);
    expect(preview.out.some((line) => line.includes(disabled))).toBe(true);
    expect(preview.out.some((line) => line.includes(pending))).toBe(true);
    expect(await counts()).toEqual({ hub: 0, account: 0, slot: 0, leftover: 0 });

    const applied = await run(old, ['--apply']);

    expect(applied.code).toBe(0);
    expect(await account(disabled)).toMatchObject({ state: 'disabled', migrated_disabled: true });
    expect(await account(pending)).toMatchObject({ state: 'cleanup_pending' });
    expect((await pool.query('SELECT resource, detail FROM cleanup_leftover')).rows).toEqual([{ resource: 'send_as', detail: `${hub}/${pending}` }]);
    // Alias clean-up pending không giữ chỗ và không chạy thư thử.
    expect((await counts()).slot).toBe(0);
  });

  it('DSN-1/RZ-43: alias trỏ hub không có trong app cũ thì liệt kê lỗi, exit 1 và không ghi gì', async () => {
    const old: OldApp = { hubs: [], aliases: [alias(testAddress('x'), testAddress('hub-missing'))] };

    const result = await run(old, ['--apply']);

    expect(result.code).toBe(1);
    expect(result.out.join('\n')).toContain('hub_missing');
    expect(await counts()).toEqual({ hub: 0, account: 0, slot: 0, leftover: 0 });
  });

  it('DSN-1/RZ-43: thiếu hoặc sai tham số thì exit 2', async () => {
    expect((await run({ hubs: [], aliases: [] }, [])).code).toBe(2);
    expect((await run({ hubs: [], aliases: [] }, ['--apply', '--preview'])).code).toBe(2);
  });

  it('DSN-1/DEC-17: DynamoOldAppReader chỉ quét, hub lấy từ hub_account, trạng thái disabled và clean-up pending đọc từ bản ghi', async () => {
    const scanned: string[] = [];
    const reader = new DynamoOldAppReader(
      {
        scan: async (table) => {
          scanned.push(table);
          return [
            { alias_email: 'A@x', display_name: 'A', password_hash: HASH, hub_account: 'H@x' },
            { alias_email: 'B@x', display_name: 'B', password_hash: HASH, hub_account: 'H@x', disabled: true },
            { alias_email: 'C@x', display_name: 'C', password_hash: HASH, hub_account: 'H@x', cleanup_pending: true, cleanup_leftover: ['group'] },
            { alias_email: 'D@x', display_name: 'D', password_hash: HASH, is_admin: true },
          ];
        },
      },
      'aliases-table',
    );

    const old = await reader.read();

    expect(scanned).toEqual(['aliases-table']);
    expect(old.hubs).toEqual([{ address: 'H@x', state: 'enabled' }]);
    expect(old.aliases.map((item) => [item.address, item.role, item.state, item.leftovers])).toEqual([
      ['A@x', 'alias', 'enabled', []],
      ['B@x', 'alias', 'disabled', []],
      ['C@x', 'alias', 'cleanup_pending', ['group']],
      ['D@x', 'admin', 'enabled', []],
    ]);
  });
});
