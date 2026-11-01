import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountDeleteService, STAGED_FILE_CLEANER, type StagedFileCleaner } from '../../src/accounts/account-delete.service';
import { SessionRepository } from '../../src/auth/session.repository';
import { DbModule } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import type { GoogleAccessRequest } from '../../src/google/google-auth.service';
import type { ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { LINKED_ACCOUNT_DELETER, READ_BACK_CLOCK, ResourceRemover } from '../../src/provisioning/cleanup/resource-remover';
import { ResourceLister } from '../../src/provisioning/cleanup/resource-lister';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-19, DSN-1/API-37, DSN-1/RZ-29: xóa alias và login. PostgreSQL thật (createTestDatabase qua startHarness), Google giả qua HTTP thật.
// AccountDeleteService được cấp qua một module toàn cục của test: AccountsModule chưa có Google (nối ở TK-15/TK-51) nên controller nhận nó như phụ thuộc tùy chọn.
const PASSWORD = 'Aa1!aaaa';
const HUB_1 = testAddress('hub-1');
const HUB_2 = testAddress('hub-2');
const ADMIN = testAddress('dir-admin');
const ALIAS = testAddress('dung.pham');
const SECRET = 'secret-token-do-not-leak';

const clock = new FakeClock();
const fake = new FakeGoogle({ clock });
const tokens = { getAccessToken: async (request: GoogleAccessRequest): Promise<string> => `${SECRET}-${request.mailbox}` };
const timer: ReadBackClock = {
  now: clock.now,
  sleep: async (ms) => {
    clock.advance(ms);
  },
};

// Cổng dọn tệp tạm: ghi lại lần gọi và việc dòng account lúc gọi còn hay chưa.
const stagedCalls: { aliasId: string; accountStillThere: boolean }[] = [];
const stagedFiles: StagedFileCleaner = {
  removeAllForAlias: async (aliasId, tx) => {
    const { rowCount } = await tx.query('SELECT 1 FROM account WHERE id = $1', [aliasId]);
    stagedCalls.push({ aliasId, accountStillThere: rowCount === 1 });
  },
};

@Global()
@Module({
  imports: [DbModule],
  providers: [
    AddressLock,
    SessionRepository,
    AccountDeleteService,
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: fake.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: fake.baseUrl }) },
    { provide: LINKED_ACCOUNT_DELETER, useExisting: DirectoryClient },
    { provide: READ_BACK_CLOCK, useValue: timer },
    ResourceLister,
    ResourceRemover,
    { provide: STAGED_FILE_CLEANER, useValue: stagedFiles },
  ],
  exports: [AccountDeleteService, AddressLock],
})
class DeleteTestModule {}

interface LeftoverBody {
  state: string;
  leftovers: { resource: string; detail: string }[];
}

describe('xóa alias và login (PLAN-3/TK-19)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let adminId: string;
  let adminCookie: string;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([DeleteTestModule]);
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    stagedCalls.length = 0;
    for (const table of ['cleanup_leftover', 'slot_reservation', 'provisioning_step', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) {
      await pool.query(`DELETE FROM ${table}`);
    }
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool, { address: HUB_1 });
    await seedHub(pool, { address: HUB_2 });
    for (const hub of [HUB_1, HUB_2]) {
      fake.addUser(hub);
      fake.addMailbox(hub, { token: `${SECRET}-${hub}` });
    }
    const admin = await seedAccount(pool, { role: 'admin', hubId: null });
    adminId = admin.account.id;
    adminCookie = await open(admin.account.address);
  });

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = (address: string) =>
    fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
  const open = async (address: string) => {
    const response = await login(address);
    expect(response.status).toBe(200);
    return cookieOf(response);
  };
  const whoami = async (cookie: string) => (await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } })).status;
  const remove = (id: string, confirm: string | undefined, cookie: string = adminCookie) =>
    fetch(`${harness.baseUrl}/api/admin/accounts/${id}`, { method: 'DELETE', headers: { cookie, ...(confirm === undefined ? {} : { 'x-confirm-address': confirm }) } });
  const account = async (id: string) => (await pool.query<{ state: string }>('SELECT state FROM account WHERE id = $1', [id])).rows[0];
  const leftoverRows = async (id: string) =>
    (await pool.query<{ resource: string; detail: string; last_error: string | null }>('SELECT resource, detail, last_error FROM cleanup_leftover WHERE account_id = $1 ORDER BY resource, detail', [id])).rows;

  // Alias ở hub 1 với group và send-as trên Google; trạng thái do test chọn.
  const seedAlias = async (state: 'enabled' | 'disabled' | 'setup_incomplete' | 'cleanup_pending', resources: { group?: boolean; sendAs?: boolean } = { group: true, sendAs: true }) => {
    const { account: row } = await seedAccount(pool, { address: ALIAS, hubId, state });
    if (resources.group) fake.addGroup(ALIAS, { members: [HUB_1] });
    if (resources.sendAs) fake.addMailbox(HUB_1, { token: `${SECRET}-${HUB_1}`, sendAs: [{ sendAsEmail: ALIAS }] });
    return row;
  };

  it('SPEC-2/AC-21 admin xóa chính tài khoản của mình: từ chối 409, tài khoản và phiên còn nguyên, không lời gọi Google nào', async () => {
    const response = await remove(adminId, (await pool.query<{ address: string }>('SELECT address FROM account WHERE id = $1', [adminId])).rows[0]!.address);

    expect(response.status).toBe(409);
    expect((await account(adminId))?.state).toBe('enabled');
    expect(await whoami(adminCookie)).toBe(200);
    expect(fake.callCount()).toBe(0);
    expect(stagedCalls).toEqual([]);
  });

  it('SPEC-2/AC-22 không có tài khoản khong.co: từ chối 404 not found, không lời gọi Google nào', async () => {
    const missing = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';

    const response = await remove(missing, testAddress('khong.co'));

    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe('NOT_FOUND');
    expect((await remove('not-a-uuid', testAddress('khong.co'))).status).toBe(404);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-2/AC-24 DSN-1/RZ-29 X-Confirm-Address thiếu hoặc không khớp địa chỉ đích: 400 và không đổi gì, không lời gọi Google nào', async () => {
    const row = await seedAlias('enabled');

    expect((await remove(row.id, undefined)).status).toBe(400);
    expect((await remove(row.id, testAddress('nguoi.khac'))).status).toBe(400);
    expect((await remove(row.id, ` ${ALIAS.toUpperCase()} `)).status).toBe(200);
    expect(fake.callCount()).toBeGreaterThan(0);
    expect(await account(row.id)).toBeUndefined();
  });

  it('SPEC-2/AC-23 alias enabled có 1 phiên, bước gỡ send-as lỗi: login bị chặn ngay, phiên 401, clean-up pending, phần còn sót chỉ có send-as', async () => {
    const row = await seedAlias('enabled');
    const session = await open(ALIAS);
    expect(await whoami(session)).toBe(200);
    await pool.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')", [hubId, row.id]);
    fake.failNext('sendAs.delete', { status: 500 });

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    const body = (await response.json()) as LeftoverBody;
    expect(body.state).toBe('cleanup_pending');
    expect(body.leftovers.map((item) => [item.resource, item.detail])).toEqual([['send_as', `${HUB_1}/${ALIAS}`]]);
    expect((await account(row.id))?.state).toBe('cleanup_pending');
    expect((await login(ALIAS)).status).toBe(401);
    expect(await whoami(session)).toBe(401);
    expect((await leftoverRows(row.id)).map((item) => [item.resource, item.detail])).toEqual([['send_as', `${HUB_1}/${ALIAS}`]]);
    expect((await leftoverRows(row.id))[0]!.last_error).toContain('500');
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [row.id])).rowCount).toBe(0);
    expect(fake.hasGroup(ALIAS)).toBe(false);
    expect(stagedCalls).toEqual([]);
  });

  it('SPEC-2/AC-24 tài khoản clean-up pending còn send-as: xóa lần sau chỉ chạy bước gỡ send-as (không hỏi lại group), xong thì dòng account bị xóa cứng cùng các dòng cleanup_leftover', async () => {
    const row = await seedAlias('enabled');
    fake.failNext('sendAs.delete', { status: 500 });
    await remove(row.id, ALIAS);
    expect((await account(row.id))?.state).toBe('cleanup_pending');
    fake.calls.length = 0;

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(await account(row.id)).toBeUndefined();
    expect(await leftoverRows(row.id)).toEqual([]);
    expect(fake.calls.filter((call) => call.method !== 'GET').map((call) => call.operation)).toEqual(['sendAs.delete']);
    expect(fake.callCount('groups.get')).toBe(0);
    expect(fake.callCount('sendAs.list')).toBe(0);
  });

  it('SPEC-2/AC-25 tài khoản clean-up pending, bước gỡ send-as lại lỗi: vẫn clean-up pending với phần còn sót là send-as', async () => {
    const row = await seedAlias('enabled');
    fake.failNext('sendAs.delete', { status: 500 }, { status: 503 });
    await remove(row.id, ALIAS);

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    const body = (await response.json()) as LeftoverBody;
    expect(body.state).toBe('cleanup_pending');
    expect(body.leftovers.map((item) => item.resource)).toEqual(['send_as']);
    expect((await account(row.id))?.state).toBe('cleanup_pending');
    const rows = await leftoverRows(row.id);
    expect(rows.map((item) => item.resource)).toEqual(['send_as']);
    expect(rows[0]!.last_error).toContain('503');
  });

  it('SPEC-2/AC-27 alias setup incomplete chỉ có group trên Google: app hỏi Google, gỡ group, dòng account bị xóa cứng; cổng dọn tệp tạm chạy trước khi xóa dòng account và slot_reservation bị xóa', async () => {
    const row = await seedAlias('setup_incomplete', { group: true });
    await pool.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')", [hubId, row.id]);
    await pool.query("INSERT INTO provisioning_step (account_id, step, status) VALUES ($1, 'group', 'done')", [row.id]);

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(fake.hasGroup(ALIAS)).toBe(false);
    expect(fake.callCount('groups.get')).toBeGreaterThan(0);
    expect(await account(row.id)).toBeUndefined();
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [row.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM provisioning_step WHERE account_id = $1', [row.id])).rowCount).toBe(0);
    expect(stagedCalls).toEqual([{ aliasId: row.id, accountStillThere: true }]);
  });

  it('SPEC-2/AC-28 alias setup incomplete, bước gỡ group lỗi: clean-up pending với phần còn sót là group', async () => {
    const row = await seedAlias('setup_incomplete', { group: true });
    fake.failNext('groups.delete', { status: 500 });

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    const body = (await response.json()) as LeftoverBody;
    expect(body.state).toBe('cleanup_pending');
    expect(body.leftovers.map((item) => [item.resource, item.detail])).toEqual([['group', ALIAS]]);
    expect((await account(row.id))?.state).toBe('cleanup_pending');
    expect((await leftoverRows(row.id)).map((item) => item.resource)).toEqual(['group']);
    expect(fake.hasGroup(ALIAS)).toBe(true);
  });

  it('SPEC-2/AC-35 alias disabled, mọi bước dọn Google đạt: dòng account bị xóa cứng, Google không còn group và send-as', async () => {
    const row = await seedAlias('disabled');

    const response = await remove(row.id, ALIAS);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(await account(row.id)).toBeUndefined();
    expect(fake.hasGroup(ALIAS)).toBe(false);
    const sendAs = await new GmailMailClient(tokens, { baseUrl: fake.baseUrl }).listSendAs({ flow: 'hub', mailbox: HUB_1 });
    expect(sendAs.map((entry) => entry.sendAsEmail)).not.toContain(ALIAS);
  });

  it('SPEC-2/AC-36 alias disabled, bước gỡ group lỗi: clean-up pending với phần còn sót là group', async () => {
    const row = await seedAlias('disabled');
    fake.failNext('groups.delete', { status: 500 });

    const response = await remove(row.id, ALIAS);

    const body = (await response.json()) as LeftoverBody;
    expect(body.state).toBe('cleanup_pending');
    expect(body.leftovers.map((item) => item.resource)).toEqual(['group']);
    expect((await account(row.id))?.state).toBe('cleanup_pending');
    expect((await leftoverRows(row.id)).map((item) => item.resource)).toEqual(['group']);
  });

  it('SPEC-2/AC-21 DSN-1/RZ-29 địa chỉ đang được xử lý (khóa theo địa chỉ bận): 409 PROCESSING, không đổi gì, không lời gọi Google nào', async () => {
    const row = await seedAlias('enabled');
    const lock = harness.app.get(AddressLock);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const holder = lock.run(ALIAS, async () => {
      entered();
      await held;
    });
    await inside;

    const response = await remove(row.id, ALIAS);
    release();
    await holder;

    expect(response.status).toBe(409);
    expect(((await response.json()) as { code: string }).code).toBe('PROCESSING');
    expect((await account(row.id))?.state).toBe('enabled');
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-2/AC-23 xóa cứng không thành công khi tệp tạm không dọn được: lỗi cổng làm hủy giao dịch, dòng account và cleanup_leftover còn nguyên', async () => {
    const row = await seedAlias('disabled', { group: false, sendAs: false });
    const failing = vi.spyOn(stagedFiles, 'removeAllForAlias').mockRejectedValueOnce(new Error('disk'));

    const response = await remove(row.id, ALIAS);
    failing.mockRestore();

    expect(response.status).toBe(500);
    expect((await account(row.id))?.state).toBe('disabled');
  });
});
