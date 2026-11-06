import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { AliasDriveRootRepository } from '../../src/drive/alias-root/alias-root.repository';
import { AliasDriveRootService } from '../../src/drive/alias-root/alias-root.service';
import { DriveClient } from '../../src/google/drive.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { WorkspacePreparerModule } from '../../src/provisioning/deferred-workspace-preparer';
import { GoogleWorkspacePreparer } from '../../src/provisioning/google-workspace-preparer';
import { WORKSPACE_PREPARER, type WorkspacePreparer } from '../../src/provisioning/workspace-preparer.port';
import { DriveFolderStep } from '../../src/provisioning/steps/drive-folder.step';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FAKE_DRIVE_ROOT, FakeDrive } from '../support/fake-drive';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-10/TK-04, DSN-3/RZ-01: thư mục gốc của alias trên Drive của hub; PostgreSQL thật và máy chủ Drive giả qua HTTP thật.
const HUB = testAddress('hub-drv');
const FOLDER = 'application/vnd.google-apps.folder';

describe('thư mục gốc Drive của alias (PLAN-10/TK-04)', () => {
  const fake = new FakeDrive();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let repository: AliasDriveRootRepository;
  let service: AliasDriveRootService;
  let alias: { id: string; address: string };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'alias-drv-'));
    for (const file of ['0001_hub_account.sql', '0042_drive.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await fake.stop();
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_drive_root, account, hub CASCADE');
    fake.reset();
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    repository = new AliasDriveRootRepository(pool);
    service = new AliasDriveRootService(repository, client);
    const hubId = await seedHub(pool, { address: HUB });
    alias = (await seedAccount(pool, { hubId, address: testAddress('alias-a') })).account;
  });

  const rows = async () => (await pool.query<{ account_id: string; folder_id: string }>('SELECT account_id, folder_id FROM alias_drive_root')).rows;
  const preparer = (): GoogleWorkspacePreparer => {
    const calendarRepository = { accountIdByAddress: async () => alias.id } as unknown as AliasCalendarRepository;
    return new GoogleWorkspacePreparer(calendarRepository, {} as AliasCalendarService, service);
  };
  const seedRoot = (createdTime: string) => {
    const file = fake.seed({ name: alias.address, mimeType: FOLDER, appProperties: { owner: alias.id, root: '1' } });
    file.createdTime = createdTime;
    return file;
  };

  it('SPEC-9/AC-01 alias A mới cấp phát; A mở Drive hai lần: không thư mục gốc mới nào được tạo, cả hai lần dùng cùng thư mục', async () => {
    const step = await new DriveFolderStep(preparer()).run({ flow: GOOGLE_FLOW.hub, address: alias.address, hubAddress: HUB, clock: { now: () => 0, sleep: async () => undefined } });
    expect(step.status).toBe('done');
    // DSN-1/RZ-25: bước drive_folder đã gọi Google thật nên không mang dấu hoãn.
    expect((step as { note?: string }).note).toBeUndefined();
    const created = (await rows())[0]!.folder_id;
    expect(fake.callCount('files.create')).toBe(1);
    const folder = fake.file(created)!;
    expect(folder.name).toBe(alias.address);
    expect(folder.mimeType).toBe(FOLDER);
    expect(folder.parents).toEqual([FAKE_DRIVE_ROOT]);
    expect(folder.appProperties).toEqual({ owner: alias.id, root: '1' });

    const first = await service.ensure(alias.id);
    const second = await service.ensure(alias.id);

    expect(first).toBe(created);
    expect(second).toBe(created);
    expect(fake.callCount('files.create')).toBe(1);
  });

  it('SPEC-9/AC-02 alias A từ trước khi có bước cấp phát Drive, chưa có thư mục gốc; A mở Drive: đúng một thư mục gốc được tạo và gắn cho A', async () => {
    expect(await rows()).toEqual([]);

    const folderId = await service.ensure(alias.id);

    expect(fake.callCount('files.create')).toBe(1);
    expect(await rows()).toEqual([{ account_id: alias.id, folder_id: folderId }]);
    expect(fake.file(folderId)!.appProperties).toEqual({ owner: alias.id, root: '1' });
    expect(fake.file(folderId)!.name).toBe(alias.address);
  });

  it('SPEC-9/AC-03 tham chiếu thư mục gốc của A bị xóa, thư mục vẫn còn trên Drive; A mở Drive: app gắn lại thư mục cũ, không tạo cái thứ hai', async () => {
    const original = await service.ensure(alias.id);
    await pool.query('DELETE FROM alias_drive_root');

    const folderId = await service.ensure(alias.id);

    expect(folderId).toBe(original);
    expect(fake.callCount('files.create')).toBe(1);
    expect(await rows()).toEqual([{ account_id: alias.id, folder_id: original }]);
  });

  it('SPEC-9/AC-03 tham chiếu trỏ tới thư mục đã vào Trash: gắn lại theo thẻ, không còn gốc nào thì tạo đúng một', async () => {
    const original = await service.ensure(alias.id);
    fake.file(original)!.trashed = true;

    const folderId = await service.ensure(alias.id);

    expect(folderId).not.toBe(original);
    expect(fake.callCount('files.create')).toBe(2);
    expect(await rows()).toEqual([{ account_id: alias.id, folder_id: folderId }]);
  });

  it('SPEC-9/AC-04 A có hai thư mục gốc, tạo lúc 9:00 và 9:05; A mở Drive: dùng thư mục 9:00, vận hành có cảnh báo', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const newer = seedRoot('2026-11-06T09:05:00.000Z');
    const older = seedRoot('2026-11-06T09:00:00.000Z');
    const child = fake.seed({ name: 'bao-cao.txt', parents: [newer.id], appProperties: { owner: alias.id } });

    const folderId = await service.ensure(alias.id);

    expect(folderId).toBe(older.id);
    expect(fake.callCount('files.create')).toBe(0);
    expect(await rows()).toEqual([{ account_id: alias.id, folder_id: older.id }]);
    expect(fake.file(child.id)!.parents).toEqual([older.id]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain(alias.id);
    warn.mockRestore();
  });

  it('SPEC-9/AC-85 A chưa có thư mục gốc; hai lần mở Drive cùng lúc: chỉ một thư mục gốc được tạo', async () => {
    const [a, b] = await Promise.all([service.ensure(alias.id), service.ensure(alias.id)]);

    expect(a).toBe(b);
    expect(fake.callCount('files.create')).toBe(1);
    expect(await rows()).toHaveLength(1);
  });

  it('DSN-1/RZ-25 WorkspacePreparerModule có AliasDriveRootService: preparer dựng từ module có deferredSteps rỗng, drive_folder không còn DEFERRED_NOTE', async () => {
    @Global()
    @Module({
      providers: [
        { provide: AliasCalendarRepository, useValue: { accountIdByAddress: async () => alias.id } },
        { provide: AliasCalendarService, useValue: {} },
        { provide: AliasDriveRootService, useValue: service },
      ],
      exports: [AliasCalendarRepository, AliasCalendarService, AliasDriveRootService],
    })
    class Deps {}
    @Module({ imports: [Deps, WorkspacePreparerModule] })
    class Root {}
    const app = await NestFactory.createApplicationContext(Root, { logger: false });
    try {
      const built = app.get<WorkspacePreparer>(WORKSPACE_PREPARER);
      expect(built).toBeInstanceOf(GoogleWorkspacePreparer);
      expect([...(built.deferredSteps ?? [])]).toEqual([]);
      const step = await new DriveFolderStep(built).run({ flow: GOOGLE_FLOW.hub, address: alias.address, hubAddress: HUB, clock: { now: () => 0, sleep: async () => undefined } });
      expect(step.status).toBe('done');
      expect((step as { note?: string }).note).toBeUndefined();
      expect(fake.callCount('files.create')).toBe(1);
    } finally {
      await app.close();
    }
  });
});
