import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditModule } from '../../src/audit/audit.module';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { PG_POOL } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { ConversionsController } from '../../src/provisioning/convert/conversions.controller';
import { ConvertToAliasService } from '../../src/provisioning/convert/convert-to-alias.service';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { JobsController } from '../../src/provisioning/jobs.controller';
import type { CopyPort, CopyRequest, CopyResult } from '../../src/provisioning/move/copy.port';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ReadyService } from '../../src/provisioning/ready.service';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { GroupStep } from '../../src/provisioning/steps/group.step';
import { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import { ProbeOutboundStep } from '../../src/provisioning/steps/probe-outbound.step';
import { SendAsStep } from '../../src/provisioning/steps/send-as.step';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-45, DSN-1/API-49..51, RZ-39: chuyển hộp thư nhân viên thành alias trên AppModule thật + Postgres thật; Google và Gmail giả (HTTP thật),
// đồng hồ giả lập (ngày đổi tên tính theo múi giờ công ty).
const PASSWORD = 'Aa1!aaaa';
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const HUB1 = testAddress('hub1');
const HUB2 = testAddress('hub2');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const EM = 'em.vo@inapps.net';
const RENAMED = 'em.vo.old-20261106@inapps.net';
const MINUTE = 60_000;
const DIALOG = `Xóa tài khoản ${RENAMED} (trước đây là ${EM})? File Drive do tài khoản này sở hữu sẽ chuyển cho admin hoặc bị xóa theo cài đặt Workspace.`;

const clock = new FakeClock(Date.parse('2026-11-05T00:00:00+07:00'));
const google = new FakeGoogle({ clock });
const gmail = new FakeGmail();
let hub2Box: FakeMailbox;
let probeBox: FakeMailbox;
const routed = new Set<string>();
const deliverPending = (): void => {
  for (const message of probeBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    hub2Box.deliver({ raw: message.raw });
  }
  for (const message of hub2Box.sent) {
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
const at = (iso: string): void => {
  const target = Date.parse(iso);
  if (target < clock.now()) throw new Error(`đồng hồ giả lập đã qua ${iso}`);
  clock.advance(target - clock.now());
};
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox}` };

// Cổng chép theo kịch bản: mỗi lượt lấy một phần chưa chép kế tiếp (hết kịch bản thì chép đủ) và tốn `minutesPerPass` phút.
class ScriptedCopy implements CopyPort {
  readonly requests: CopyRequest[] = [];
  script: string[][] = [];
  minutesPerPass = 0;
  onCopy: ((request: CopyRequest) => Promise<void>) | undefined;

  reset(): void {
    this.requests.length = 0;
    this.script = [];
    this.minutesPerPass = 0;
    this.onCopy = undefined;
  }

  async copy(request: CopyRequest): Promise<CopyResult> {
    this.requests.push(request);
    await this.onCopy?.(request);
    clock.advance(this.minutesPerPass * MINUTE);
    return { uncopied: this.script.shift() ?? [] };
  }
}
const copy = new ScriptedCopy();
const alerts = { sent: [] as { subject: string; text: string }[], send: async (content: { subject: string; text: string }) => (alerts.sent.push(content), true) };

// ProvisioningModule chưa nối các lớp chuyển đổi (provisioning.module.ts nằm ngoài Files của TK-45): test cấp bản dựng từ chính các lớp thật.
@Global()
@Module({
  imports: [AuditModule],
  controllers: [ConversionsController, JobsController],
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: AdminJobRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new AdminJobRepository(pool) },
    {
      provide: SlotReservationService,
      inject: [PG_POOL, DirectoryClient],
      useFactory: (pool: Pool, directory: DirectoryClient) => new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directory)),
    },
    {
      provide: ConvertToAliasService,
      inject: [PG_POOL, DirectoryClient, GmailMailClient, GmailSendAsClient, SlotReservationService],
      useFactory: (pool: Pool, directory: DirectoryClient, mail: GmailMailClient, sendAs: GmailSendAsClient, slots: SlotReservationService) =>
        new ConvertToAliasService({
          pool,
          addressLock: new AddressLock(pool),
          slots,
          hubs: new HubRepository(pool),
          loads: new HubLoadReader(directory),
          hasher: new PasswordHasher(),
          directory,
          group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
          sendAs: new SendAsStep(sendAs),
          ready: new ReadyService(pool, new ProvisioningStepRepository(pool), new ProbeInboundStep(mail, PROBE), new ProbeOutboundStep(mail, PROBE)),
          copy,
          alerts,
          clock: timer,
          timeZone: TIME_ZONE,
        }),
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, AdminJobRepository, SlotReservationService, ConvertToAliasService],
})
class ConvertTestModule {}

interface JobBody {
  kind: string;
  status: string;
  items: { account_id: string; result: string; error: string | null; uncopied: string[] }[];
}

const WRITE_OPERATIONS = ['users.update', 'users.delete', 'users.aliases.insert', 'users.aliases.delete', 'groups.insert', 'groups.delete', 'members.insert', 'groupssettings.update', 'sendAs.create'];

describe('chuyển hộp thư nhân viên thành alias (PLAN-3/TK-45)', () => {
  let harness: Harness;
  let pool: Pool;
  let hub1Id: string;
  let hub2Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    await gmail.start();
    harness = await startHarness([ConvertTestModule]);
    pool = harness.pool;
    // Bảng job (0044) và conversion (0045) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0045_conversion.sql'), 'utf8'));
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    cookie = await login(admin.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await google.stop();
    await gmail.stop();
  });
  beforeEach(async () => {
    google.reset();
    google.propagationMs = 0;
    gmail.reset();
    copy.reset();
    alerts.sent.length = 0;
    routed.clear();
    for (const hub of [HUB1, HUB2]) {
      google.addUser(hub);
      google.addMailbox(hub, { token: `token-${hub}` });
    }
    google.addUser(EM);
    hub2Box = gmail.addMailbox(HUB2, { token: `token-${HUB2}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hub1Id = await seedHub(pool, { address: HUB1, capacity: 30 });
    hub2Id = await seedHub(pool, { address: HUB2, capacity: 30 });
  });

  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  const post = (path: string, body: unknown) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
  const waitForJob = async (jobId: string): Promise<JobBody> => {
    for (let attempt = 0; attempt < 1500; attempt += 1) {
      const body = (await (await fetch(`${harness.baseUrl}/api/admin/jobs/${jobId}`, { headers: { cookie } })).json()) as JobBody;
      if (body.status === 'done') return body;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('job chưa xong');
  };
  const convert = async (): Promise<{ jobId: string; job: JobBody }> => {
    const response = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });
    expect(response.status).toBe(202);
    const jobId = ((await response.json()) as { job_id: string }).job_id;
    return { jobId, job: await waitForJob(jobId) };
  };
  const writes = () => google.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation));
  const primaryOf = async (address: string): Promise<string | undefined> => {
    const response = await fetch(`${google.baseUrl}/admin/directory/v1/users/${encodeURIComponent(address)}`, { headers: { authorization: 'Bearer t' } });
    return response.status === 200 ? ((await response.json()) as { primaryEmail: string }).primaryEmail : undefined;
  };
  const conversionRow = async (jobId: string) =>
    (await pool.query('SELECT renamed_address, hub_holds, copy_verified, deleted_at FROM conversion WHERE job_id = $1', [jobId])).rows[0] as
      | { renamed_address: string | null; hub_holds: boolean; copy_verified: boolean; deleted_at: Date | null }
      | undefined;

  it('SPEC-2/AC-156 lần chép đầu còn 1 thư: chưa đổi tên tới khi lần chép sau không còn phần chưa chép; đổi tên theo ngày lúc đổi tên ở giờ công ty', async () => {
    at('2026-11-05T23:50:00+07:00');
    copy.script = [['mail:m-late']];
    copy.minutesPerPass = 10;
    const renamedDuringCopy: number[] = [];
    copy.onCopy = async () => {
      renamedDuringCopy.push(google.callCount('users.update'));
    };

    const { jobId, job } = await convert();

    expect(job.items).toMatchObject([{ result: 'done' }]);
    // Hai lượt chép đầu đều từ hộp thư nhân viên, lúc tài khoản chưa bị đổi tên ("em.vo" vẫn nhận thư ở hộp thư cũ).
    expect(copy.requests.slice(0, 2).map((request) => request.fromHubAddress)).toEqual([EM, EM]);
    expect(renamedDuringCopy.slice(0, 2)).toEqual([0, 0]);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
    expect((await conversionRow(jobId))?.renamed_address).toBe(RENAMED);
  });

  it('SPEC-2/AC-54 chạy thử liệt kê thứ sẽ chép và đổi, không có gì thay đổi', async () => {
    at('2026-11-06T01:00:00+07:00');

    const response = await post('/api/admin/conversions/to-alias/preview', { employee_address: EM, target_hub_id: hub2Id });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      steps: [
        { step: 'copy', from: EM, to: HUB2, items: ['mail', 'calendar', 'files'] },
        { step: 'rename', from: EM, to: RENAMED },
        { step: 'remove_auto_alias', from: RENAMED, address: EM },
        { step: 'add_to_hub', address: EM, hub: HUB2 },
        { step: 'ready_checks', address: EM },
        { step: 'catch_up_copy', from: RENAMED, to: HUB2, items: ['mail', 'calendar', 'files'] },
      ],
    });
    expect(writes()).toEqual([]);
    expect(copy.requests).toEqual([]);
    expect((await pool.query('SELECT 1 FROM admin_job')).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM account WHERE role = 'alias'")).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM slot_reservation')).rowCount).toBe(0);
  });

  it('SPEC-2/AC-144 hub-2 30/29: chuyển alias và chuyển hộp thư nhân viên cùng lúc, đúng một giữ được chỗ, tải không vượt 30', async () => {
    at('2026-11-06T02:00:00+07:00');
    for (let index = 0; index < 29; index += 1) google.addGroup(testAddress(`g${index}`), { members: [HUB2] });
    const mover = (await seedAccount(pool, { address: testAddress('chi'), hubId: hub1Id })).account;
    const slots = harness.app.get(SlotReservationService);

    const [moved, converted] = await Promise.allSettled([
      slots.reserveExisting({ accountId: mover.id, address: mover.address, hubId: hub2Id, kind: 'move_target' }),
      post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD }),
    ]);

    const moveOk = moved.status === 'fulfilled';
    const convertResponse = converted.status === 'fulfilled' ? converted.value : undefined;
    expect([moveOk, convertResponse?.status === 202].filter(Boolean)).toHaveLength(1);
    if (moveOk) {
      expect(convertResponse?.status).toBe(409);
      expect(writes()).toEqual([]);
      expect((await pool.query("SELECT 1 FROM account WHERE address = $1", [EM])).rowCount).toBe(0);
    } else {
      expect(moved.reason).toMatchObject({ status: 409 });
      await waitForJob(((await convertResponse!.json()) as { job_id: string }).job_id);
    }
    const held = Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM slot_reservation WHERE hub_id = $1', [hub2Id])).rows[0]!.n);
    const googleLoad = 29 + (google.hasGroup(EM) ? 1 : 0);
    expect(googleLoad + held).toBeLessThanOrEqual(30);
  });

  it('SPEC-2/AC-158 mỗi lượt chép còn phần chưa chép: dừng sau lượt thứ 5, không đổi tên, kết quả liệt kê phần chưa chép, một cảnh báo vận hành', async () => {
    at('2026-11-06T03:00:00+07:00');
    copy.script = [['mail:a'], ['mail:b'], ['mail:c'], ['mail:d'], ['mail:e'], ['mail:f']];
    copy.minutesPerPass = 8;

    const { jobId, job } = await convert();

    expect(copy.requests).toHaveLength(5);
    expect(job.items).toMatchObject([{ result: 'error', uncopied: ['mail:e'] }]);
    expect(google.callCount('users.update')).toBe(0);
    expect(await primaryOf(EM)).toBe(EM);
    expect(alerts.sent).toHaveLength(1);
    expect(alerts.sent[0]!.text).toContain('mail:e');
    expect((await conversionRow(jobId))?.renamed_address).toBeNull();
    // Admin chạy lại được.
    const again = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });
    expect(again.status).toBe(202);
    await waitForJob(((await again.json()) as { job_id: string }).job_id);
  });

  it('SPEC-2/AC-158 quá 60 phút mà còn phần chưa chép thì dừng dù chưa đủ 5 lượt', async () => {
    at('2026-11-06T05:00:00+07:00');
    copy.script = [['mail:a'], ['mail:b'], ['mail:c']];
    copy.minutesPerPass = 31;

    const { job } = await convert();

    expect(copy.requests).toHaveLength(2);
    expect(job.items).toMatchObject([{ result: 'error', uncopied: ['mail:b'] }]);
    expect(google.callCount('users.update')).toBe(0);
  });

  it('SPEC-2/AC-84 Google tự thêm "em.vo" làm alias của tài khoản đã đổi tên sau 4 phút: thử gỡ tới khi không còn liệt kê, rồi mới gắn vào hub', async () => {
    at('2026-11-06T07:00:00+07:00');
    google.propagationMs = 4 * MINUTE;

    const { job } = await convert();

    expect(job.items).toMatchObject([{ result: 'done' }]);
    const operations = google.calls.map((call) => ({ operation: call.operation, path: call.path, at: call }));
    const removed = operations.findIndex((call) => call.operation === 'users.aliases.delete' && call.path.includes(encodeURIComponent(EM)));
    const inserted = operations.findIndex((call) => call.operation === 'groups.insert');
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(inserted).toBeGreaterThan(removed);
    // Lần đọc danh sách alias cuối trước khi gắn vào hub không còn "em.vo".
    const lastList = google.calls.slice(0, inserted).filter((call) => call.operation === 'users.aliases.list' && call.path.includes(encodeURIComponent(RENAMED))).at(-1);
    expect(lastList).toBeDefined();
    expect(google.membersOf(EM)).toEqual([HUB2]);
  });

  it('SPEC-2/AC-85 chuyển đổi xong: alias chạy lại hai kiểm ready và chỉ gửi được (enabled) sau khi đạt', async () => {
    at('2026-11-06T09:00:00+07:00');
    let stateAtProbe: string | undefined;
    const original = hub2Box.deliver.bind(hub2Box);
    hub2Box.deliver = (input) => {
      void pool.query<{ state: string }>('SELECT state FROM account WHERE address = $1', [EM]).then(({ rows }) => (stateAtProbe ??= rows[0]?.state));
      return original(input);
    };

    const { jobId, job } = await convert();

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(stateAtProbe).toBe('setup_incomplete');
    const steps = (await pool.query<{ step: string; status: string }>("SELECT p.step, p.status FROM provisioning_step p JOIN account a ON a.id = p.account_id WHERE a.address = $1 ORDER BY p.step", [EM])).rows;
    expect(steps).toEqual([
      { step: 'probe_inbound', status: 'done' },
      { step: 'probe_outbound', status: 'done' },
    ]);
    expect((await pool.query("SELECT state FROM account WHERE address = $1", [EM])).rows[0]).toEqual({ state: 'enabled' });
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: true, copy_verified: true });
    expect((await pool.query('SELECT 1 FROM slot_reservation')).rowCount).toBe(0);
  });

  it('SPEC-2/AC-85 kiểm ready không đạt: alias ở setup_incomplete, không gửi được, hub chưa tính là giữ địa chỉ', async () => {
    at('2026-11-06T11:00:00+07:00');
    gmail.failNext('messages.send', { status: 500 });
    gmail.failNext('messages.send', { status: 500 });

    const { jobId, job } = await convert();

    expect(job.items).toMatchObject([{ result: 'error' }]);
    expect((await pool.query("SELECT state FROM account WHERE address = $1", [EM])).rows[0]).toEqual({ state: 'setup_incomplete' });
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: false });
  });

  it('SPEC-2/AC-55 địa chỉ chưa được gắn vào hub: xóa tài khoản nhân viên cũ bị từ chối, tài khoản cũ còn nguyên', async () => {
    at('2026-11-06T13:00:00+07:00');
    google.failNext('groups.insert', { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });

    const { jobId, job } = await convert();
    expect(job.items).toMatchObject([{ result: 'error' }]);
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: false });
    const before = google.callCount('users.delete');

    const response = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: true });

    expect(response.status).toBe(409);
    expect(google.callCount('users.delete')).toBe(before);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
    expect((await conversionRow(jobId))?.deleted_at).toBeNull();
  });

  it('SPEC-2/AC-87 xóa tài khoản cũ: hộp thoại nêu tên đã đổi và địa chỉ nhân viên; thiếu xác nhận thì 400 và còn nguyên; xác nhận thì xóa', async () => {
    at('2026-11-06T15:00:00+07:00');
    const { jobId } = await convert();
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: true, copy_verified: true });

    const missing = await post(`/api/admin/conversions/${jobId}/delete-old-account`, {});
    const wrong = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: 'true' });

    expect([missing.status, wrong.status]).toEqual([400, 400]);
    expect(((await missing.json()) as { details: unknown }).details).toEqual({ confirm_text: DIALOG, confirm_button: 'Xóa' });
    expect(google.callCount('users.delete')).toBe(0);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);

    const confirmed = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: true });
    expect(confirmed.status).toBe(200);
    expect(await primaryOf(RENAMED)).toBeUndefined();
    expect((await conversionRow(jobId))?.deleted_at).not.toBeNull();
    // Gọi lại: 200, không gọi Google lần nữa (DSN-1/API-51).
    const again = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: true });
    expect(again.status).toBe(200);
    expect(google.callCount('users.delete')).toBe(1);
    const missingJob = await post('/api/admin/conversions/00000000-0000-0000-0000-000000000000/delete-old-account', { confirm_file_ownership_warning: true });
    expect(missingJob.status).toBe(404);
  });

  it('SPEC-2/AC-159 thư tới tài khoản đã đổi tên: chép bù từ tài khoản đó sang hub sau khi hub giữ địa chỉ; chép bù còn phần chưa chép thì từ chối xóa', async () => {
    at('2026-11-06T17:00:00+07:00');
    // Lượt chép đầu sạch; lần chép bù còn thư tới tài khoản đã đổi tên, mọi lượt chép bù đều còn.
    copy.script = [[], ['mail:late'], ['mail:late'], ['mail:late'], ['mail:late'], ['mail:late']];
    let groupAtCatchUp: boolean | undefined;
    copy.onCopy = async (request) => {
      if (request.fromHubAddress === RENAMED) groupAtCatchUp ??= google.hasGroup(EM);
    };

    const { jobId, job } = await convert();

    const catchUp = copy.requests.filter((request) => request.fromHubAddress === RENAMED);
    expect(catchUp.length).toBeGreaterThan(0);
    expect(catchUp[0]).toMatchObject({ address: EM, toHubAddress: HUB2 });
    expect(groupAtCatchUp).toBe(true);
    expect(job.items).toMatchObject([{ uncopied: ['mail:late'] }]);
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: true, copy_verified: false });

    const response = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: true });
    expect(response.status).toBe(409);
    expect(google.callCount('users.delete')).toBe(0);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
  });

  it('SPEC-2/AC-157 đã có "em.vo.old-20261106": đổi tên thành "-2", lần đổi tên đầu lỗi, thử lại sau 00:00 ngày 07/11 vẫn giữ đúng tên đó', async () => {
    at('2026-11-06T23:59:00+07:00');
    google.addUser(RENAMED);
    google.failNext('users.update', { status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }, { status: 503 });

    const { jobId, job } = await convert();

    expect(job.items).toMatchObject([{ result: 'done' }]);
    const updates = google.calls.filter((call) => call.operation === 'users.update');
    expect(updates.length).toBeGreaterThan(1);
    expect(clock.now()).toBeGreaterThan(Date.parse('2026-11-07T00:00:00+07:00'));
    expect(new Set(updates.map((call) => (call.body as { primaryEmail: string }).primaryEmail))).toEqual(new Set(['em.vo.old-20261106-2@inapps.net']));
    expect(await primaryOf('em.vo.old-20261106-2@inapps.net')).toBe('em.vo.old-20261106-2@inapps.net');
    expect((await conversionRow(jobId))?.renamed_address).toBe('em.vo.old-20261106-2@inapps.net');
  });

  it('DSN-1/RZ-39 lần chuyển đổi thứ hai cho cùng địa chỉ khi lần đầu đang chạy bị từ chối 409', async () => {
    at('2026-11-07T01:00:00+07:00');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    copy.onCopy = () => gate;

    const first = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });
    expect(first.status).toBe(202);
    const second = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });
    expect(second.status).toBe(409);
    release();
    await waitForJob(((await first.json()) as { job_id: string }).job_id);
  });

  it('DSN-1/API-49 hub đích đầy: chạy thử và chạy thật trả 409, không ghi gì', async () => {
    at('2026-11-07T02:00:00+07:00');
    for (let index = 0; index < 30; index += 1) google.addGroup(testAddress(`f${index}`), { members: [HUB2] });

    const preview = await post('/api/admin/conversions/to-alias/preview', { employee_address: EM, target_hub_id: hub2Id });
    const started = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });

    expect([preview.status, started.status]).toEqual([409, 409]);
    expect(writes()).toEqual([]);
    expect((await pool.query('SELECT 1 FROM admin_job')).rowCount).toBe(0);
    expect(hub1Id).not.toBe(hub2Id);
  });

  it('SPEC-2/AC-07 chuyển đổi với mật khẩu "abc123": từ chối 400 nêu từng luật mật khẩu bị vi phạm, không ghi gì, không gọi Google', async () => {
    at('2026-11-07T03:00:00+07:00');
    const response = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: 'abc123' });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { details?: { errors?: { password?: string[] } } };
    expect(body.details?.errors?.password).toEqual(['too_short', 'missing_uppercase', 'missing_special']);
    expect(writes()).toEqual([]);
    expect((await pool.query('SELECT 1 FROM admin_job')).rowCount).toBe(0);
  });
});
