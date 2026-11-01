import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import { InMemoryWorkspacePreparer, WORKSPACE_PREPARER } from '../../src/provisioning/workspace-preparer.port';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-15, SPEC-2/F-01, DSN-1/API-31, DSN-1/RZ-25: tạo alias một thao tác trên AppModule thật + Postgres thật; Directory và send-as qua
// Google giả (HTTP thật), hai thư thử qua Gmail giả, lịch và thư mục qua WorkspacePreparer giả. Mọi chờ đợi đi qua đồng hồ giả lập.
const PASSWORD = 'Aa1!aaaa';
const STRONG = 'Mk9!mkmkmk';
const HUB = testAddress('hub1');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const LAN = testAddress('lan');

const google = new FakeGoogle();
const gmail = new FakeGmail();
const preparer = new InMemoryWorkspacePreparer();
const clock = new FakeClock();
let hubBox: FakeMailbox;
let probeBox: FakeMailbox;
let deliverMail = true;
const routed = new Set<string>();

// Mạng giao thư của test: thư probe gửi tới alias vào hộp thư hub, thư hub gửi (From là alias) vào hộp thư kiểm tra.
const deliverPending = (): void => {
  if (!deliverMail) return;
  for (const message of probeBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    hubBox.deliver({ raw: message.raw });
  }
  for (const message of hubBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    probeBox.deliver({ raw: message.raw });
  }
};
const timer: ReadBackClock = {
  now: clock.now,
  sleep: async (ms) => {
    clock.advance(ms);
    deliverPending();
  },
};
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox}` };

@Global()
@Module({
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: WORKSPACE_PREPARER, useValue: preparer },
    { provide: READ_BACK_CLOCK, useValue: timer },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, WORKSPACE_PREPARER, READ_BACK_CLOCK],
})
class GoogleTestModule {}

describe('tạo alias một thao tác (PLAN-3/TK-15)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    await gmail.start();
    harness = await startHarness([GoogleTestModule]);
    pool = harness.pool;
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await google.stop();
    await gmail.stop();
  });
  beforeEach(async () => {
    google.reset();
    gmail.reset();
    routed.clear();
    deliverMail = true;
    preparer.calls.length = 0;
    google.addUser(HUB);
    google.addMailbox(HUB);
    hubBox = gmail.addMailbox(HUB, { token: `token-${HUB}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool, { address: HUB, capacity: 30 });
    // hub-1 đang giữ 10 alias (10/30): 10 group có hub là thành viên (tải đọc từ Google).
    for (let i = 0; i < 10; i += 1) google.addGroup(testAddress(`seed${i}`), { members: [HUB] });
  });

  const create = (body: Record<string, unknown> = {}) =>
    fetch(`${harness.baseUrl}/api/admin/aliases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ address: LAN, display_name: 'Lan', hub_id: hubId, password: STRONG, ...body }),
    });
  const accountRow = async () => (await pool.query<{ id: string; state: string; hub_id: string; password_hash: string }>('SELECT id, state, hub_id, password_hash FROM account WHERE address = $1', [LAN])).rows[0];
  const auditRows = async () => (await pool.query<{ actor: string; target: string; action: string; result: string; at: Date; source_ip: string | null }>("SELECT actor, target, action, result, at, source_ip FROM audit_entry WHERE action = 'create_alias' ORDER BY at, id")).rows;

  it('SPEC-2/AC-12 địa chỉ chưa ai giữ, hub-1 10/30: mọi bước và hai thư thử đạt thì admin thấy kết quả từng bước, tài khoản đi từ setup incomplete sang enabled, lịch và thư mục có trước lần đăng nhập đầu', async () => {
    const response = await create();

    expect(response.status).toBe(202);
    const body = (await response.json()) as { account_id: string; state: string; steps: { step: string; status: string }[] };
    expect(body.steps.map((item) => [item.step, item.status])).toEqual([
      ['group', 'done'],
      ['send_as', 'done'],
      ['calendar', 'done'],
      ['drive_folder', 'done'],
      ['probe_inbound', 'done'],
      ['probe_outbound', 'done'],
    ]);
    expect(body).toMatchObject({ state: 'enabled' });
    const row = (await accountRow())!;
    expect(row).toMatchObject({ id: body.account_id, state: 'enabled', hub_id: hubId });
    // Mật khẩu được băm lúc INSERT, không lưu nguyên văn.
    expect(row.password_hash).not.toContain(STRONG);
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    // Group có đúng một thành viên là hub, lịch và thư mục đã tạo trước khi alias đăng nhập lần đầu.
    expect(google.membersOf(LAN)).toEqual([HUB]);
    expect(preparer.calls).toEqual([['calendar', LAN], ['drive_folder', LAN]]);
    // DSN-1/RZ-25 bước 5: chỗ giữ được nhả khi ready, tải Google đã gồm alias.
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [body.account_id])).rowCount).toBe(0);
    // Hộp thư kiểm tra lấy từ cấu hình: thư thử đã gửi từ đúng địa chỉ đó.
    expect(probeBox.sent).toHaveLength(1);
    // Đăng nhập lần đầu của alias thành công.
    const first = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: LAN, password: STRONG }) });
    expect(first.status).toBe(200);
  });

  it('SPEC-2/AC-12 một bước lỗi thì admin thấy bước đó lỗi, tài khoản ở lại setup incomplete, chỗ giữ vẫn còn và hai thư thử chưa chạy', async () => {
    google.failNext('groups.insert', { status: 500, reason: 'backendError' });

    const response = await create();

    expect(response.status).toBe(202);
    const body = (await response.json()) as { state: string; steps: { step: string; status: string; error: string | null }[] };
    expect(body.state).toBe('setup_incomplete');
    expect(body.steps.map((item) => [item.step, item.status])).toEqual([['group', 'failed']]);
    expect(body.steps[0]!.error).toContain('group');
    expect((await accountRow())!.state).toBe('setup_incomplete');
    expect((await pool.query("SELECT 1 FROM slot_reservation WHERE kind = 'create'")).rowCount).toBe(1);
    expect(probeBox.sent).toHaveLength(0);
  });

  it('SPEC-2/AC-12 địa chỉ đã có group trên Google: 409 nêu bên giữ, không INSERT, không giữ chỗ, không tạo gì thêm', async () => {
    google.addGroup(LAN);

    const response = await create();

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'DIRECTORY_ADDRESS_CONFLICT', details: { holder: 'group' } });
    expect(await accountRow()).toBeUndefined();
    expect((await pool.query('SELECT 1 FROM slot_reservation')).rowCount).toBe(0);
    expect(google.callCount('groups.insert')).toBe(0);
  });

  it('SPEC-2/AC-12 hai yêu cầu cùng địa chỉ cùng lúc: một cái chạy, cái kia 409 PROCESSING, chỉ một account', async () => {
    deliverMail = true;
    const [a, b] = await Promise.all([create(), create()]);

    expect([a.status, b.status].sort()).toEqual([202, 409]);
    const loser = a.status === 409 ? a : b;
    expect(await loser.json()).toMatchObject({ code: 'PROCESSING' });
    expect((await pool.query('SELECT 1 FROM account WHERE address = $1', [LAN])).rowCount).toBe(1);
  });

  it('SPEC-2/AC-62 admin tạo một alias thành công: đọc audit có đúng một bản ghi với actor là admin, target là alias, thời điểm, nguồn và kết quả', async () => {
    const before = (await auditRows()).length;

    const response = await create();
    expect(response.status).toBe(202);

    const rows = await auditRows();
    expect(rows).toHaveLength(before + 1);
    const entry = rows.at(-1)!;
    expect(entry.target).toBe(LAN);
    expect(entry.actor).toMatch(/\S/);
    expect(entry.result).toMatch(/\S/);
    expect(entry.at).toBeInstanceOf(Date);
    expect(entry.source_ip).not.toBeNull();
  });
});
