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
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImportCopyService } from '../../src/mail-import/import-copy.service';
import { ImportRunRepository } from '../../src/mail-import/import-run.repository';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { ConversionsController } from '../../src/provisioning/convert/conversions.controller';
import { ConvertToAliasService, NO_CALENDAR_FILE_COPY } from '../../src/provisioning/convert/convert-to-alias.service';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { JobsController } from '../../src/provisioning/jobs.controller';
import type { CopyPort, CopyRequest, CopyResult } from '../../src/provisioning/move/copy.port';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ProvisioningModule } from '../../src/provisioning/provisioning.module';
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

// SPEC-2/AC-168: câu cảnh báo lịch và file chưa chép (job chạy với NO_CALENDAR_FILE_COPY).
const CALENDAR_FILES_WARNING = 'Lịch và file chưa chép';

const clock = new FakeClock(Date.parse('2026-11-05T00:00:00+07:00'));
const google = new FakeGoogle({ clock });
const gmail = new FakeGmail();
let hub2Box: FakeMailbox;
let probeBox: FakeMailbox;
const routed = new Set<string>();
// PLAN-3/TK-57: thư thử của chuyển đổi (header X-Mail-Alias-Probe "<job>:<bước>") tới hộp thư đang giữ địa chỉ: hub khi đã có group, tài khoản
// nhân viên khi chưa đổi tên, tài khoản đã đổi tên sau đó. `holdProbe` trả true thì giữ thư lại (chưa tới); `onProbeDelivered` quan sát thư tới.
const probeTag = (raw: string): string | undefined => /^X-Mail-Alias-Probe: *(.+)$/im.exec(raw.split('\r\n\r\n')[0]!)?.[1]?.trim();
let holdProbe: (step: number) => boolean = () => false;
let onProbeDelivered: (step: number, box: FakeMailbox) => void = () => {};
// Tên đã đổi thành công gần nhất (qua bản bọc DirectoryClient bên dưới).
let renamedTo: string | undefined;
// PLAN-3/TK-58: đổi tên giữ nguyên hộp thư, nên tên đã đổi trỏ cùng hộp thư giả của nhân viên (token của nhân viên).
const boxOf = (address: string): FakeMailbox => {
  if (address === renamedTo) address = EM;
  try {
    return gmail.mailbox(address);
  } catch {
    return gmail.addMailbox(address, { token: `token-${address}` });
  }
};
const probeHolder = (): FakeMailbox => (google.hasGroup(EM) ? hub2Box : boxOf(EM));
// Google còn liệt kê "em.vo" là alias của tài khoản đã đổi tên khi đồng hồ giả lập nhỏ hơn mốc này (SPEC-2/AC-160..163).
let listedUntil = 0;
const deliverPending = (): void => {
  for (const message of probeBox.sent) {
    if (routed.has(`probe:${message.id}`)) continue;
    const tag = probeTag(message.raw);
    if (tag !== undefined) {
      const step = Number(tag.split(':')[1]);
      if (holdProbe(step)) continue;
      routed.add(`probe:${message.id}`);
      const box = probeHolder();
      box.deliver({ raw: message.raw });
      onProbeDelivered(step, box);
      continue;
    }
    routed.add(`probe:${message.id}`);
    hub2Box.deliver({ raw: message.raw });
  }
  for (const message of hub2Box.sent) {
    if (routed.has(`hub:${message.id}`)) continue;
    routed.add(`hub:${message.id}`);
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
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox === renamedTo ? EM : request.mailbox}` };
// PLAN-3/TK-58: thư mang header này bị Gmail từ chối khi import ở mọi lần (thư lỗi của SPEC-2/AC-165).
const FAIL_IMPORT_HEADER = 'X-Test-Import-Fails: yes';
const deliverFailing = (id: string): void => void boxOf(EM).deliver({ id, raw: `Message-ID: <${id}@ext.example>\r\n${FAIL_IMPORT_HEADER}\r\nSubject: ${id}\r\n\r\nbody` });

// Cổng chép theo kịch bản: mỗi lượt lấy một phần chưa chép kế tiếp (hết kịch bản thì chép đủ) và tốn `minutesPerPass` phút.
class ScriptedCopy implements CopyPort {
  readonly requests: CopyRequest[] = [];
  script: string[][] = [];
  // Phần chưa chép trả mỗi lượt khi hết kịch bản (thư lỗi mọi lần chạy lại, SPEC-2/AC-165).
  always: string[] = [];
  minutesPerPass = 0;
  onCopy: ((request: CopyRequest) => Promise<void>) | undefined;

  reset(): void {
    this.requests.length = 0;
    this.script = [];
    this.always = [];
    this.minutesPerPass = 0;
    this.onCopy = undefined;
  }

  async copy(request: CopyRequest): Promise<CopyResult> {
    this.requests.push(request);
    await this.onCopy?.(request);
    clock.advance(this.minutesPerPass * MINUTE);
    return { uncopied: this.script.shift() ?? [...this.always] };
  }
}
const copy = new ScriptedCopy();
// PLAN-3/TK-59: true thì job chạy với NO_CALENDAR_FILE_COPY như ProvisioningModule cấp cho MVP (SPEC-2/AC-168).
let mvpCopy = false;
const alerts = { sent: [] as { subject: string; text: string }[], send: async (content: { subject: string; text: string }) => (alerts.sent.push(content), true) };

// Test cấp bản dựng từ chính các lớp thật, với cổng chép theo kịch bản và đồng hồ giả lập (bản của ProvisioningModule bị bỏ lúc dựng, xem beforeAll).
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
      useFactory: (pool: Pool, real: DirectoryClient, mail: GmailMailClient, sendAs: GmailSendAsClient, slots: SlotReservationService) => {
        // PLAN-3/TK-58: mail chép bằng bộ chép PLAN-4 thật trên Gmail giả; thư mang FAIL_IMPORT_HEADER bị từ chối khi import.
        const importMail = Object.create(mail) as GmailMailClient;
        importMail.importMessage = async (...args: Parameters<GmailMailClient['importMessage']>) => {
          if (Buffer.from(args[1]).toString('utf8').includes(FAIL_IMPORT_HEADER)) throw new GmailApiError(400, 'failedPrecondition');
          return mail.importMessage(...args);
        };
        const mailCopy = new ImportCopyService(pool, new ImportRunRepository(pool), importMail, { grantConversionMailbox: () => () => {} }, tokens, {
          gmailBaseUrl: gmail.baseUrl,
          sleep: async () => {},
        });
        const directory = Object.create(real) as DirectoryClient;
        directory.updateUserPrimaryEmail = async (...args: Parameters<DirectoryClient['updateUserPrimaryEmail']>) => {
          const result = await real.updateUserPrimaryEmail(...args);
          renamedTo = args[2];
          return result;
        };
        directory.listUserAliases = async (...args: Parameters<DirectoryClient['listUserAliases']>) => {
          const listed = await real.listUserAliases(...args);
          if (clock.now() < listedUntil && !listed.some((entry) => entry.alias === EM)) return [...listed, { alias: EM } as (typeof listed)[number]];
          return listed;
        };
        return new ConvertToAliasService({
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
          probes: { mail, mailbox: PROBE },
          get copy() {
            return mvpCopy ? NO_CALENDAR_FILE_COPY : copy;
          },
          mailCopy,
          alerts,
          clock: timer,
          timeZone: TIME_ZONE,
        });
      },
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
    // PLAN-3/TK-59: ProvisioningModule cấp ConvertToAliasService (NO_CALENDAR_FILE_COPY, ImportCopyService thật); ở đây bỏ provider đó lúc dựng để
    // ConversionsController nhận bản toàn cục của ConvertTestModule (cổng chép theo kịch bản, đồng hồ giả lập). Metadata được trả lại ngay sau khi dựng.
    const providers = Reflect.getMetadata('providers', ProvisioningModule) as unknown[];
    Reflect.defineMetadata('providers', providers.filter((provider) => (provider as { provide?: unknown }).provide !== ConvertToAliasService), ProvisioningModule);
    try {
      harness = await startHarness([ConvertTestModule]);
    } finally {
      Reflect.defineMetadata('providers', providers, ProvisioningModule);
    }
    pool = harness.pool;
    // Bảng job (0044) và conversion (0045) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0045_conversion.sql'), 'utf8'));
    // PLAN-3/TK-57: import_run (0006, FK của 0048), message_index (0007, thư thật tới alias của DSN-1/API-51) và cột bước (0048).
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0048_conversion_steps.sql', '0050_conversion_calendar_files.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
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
    mvpCopy = false;
    alerts.sent.length = 0;
    routed.clear();
    holdProbe = () => false;
    onProbeDelivered = () => {};
    renamedTo = undefined;
    listedUntil = 0;
    for (const hub of [HUB1, HUB2]) {
      google.addUser(hub);
      google.addMailbox(hub, { token: `token-${hub}` });
    }
    google.addUser(EM);
    hub2Box = gmail.addMailbox(HUB2, { token: `token-${HUB2}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    boxOf(EM);
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation', 'message_index', 'alert_incident']) await pool.query(`DELETE FROM ${table}`);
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

  // PLAN-3/TK-57: một thư thật (không phải thư thử) tới alias trên hub sau hub_holds_at, như CMP-07 đã ghi vào message_index.
  const seedRealMail = async (jobId: string): Promise<void> => {
    const { rows } = await pool.query<{ hub_holds_at: Date }>(
      'SELECT c.hub_holds_at FROM conversion c WHERE c.job_id = $1 OR c.account_id = (SELECT account_id FROM admin_job_item WHERE job_id = $1)',
      [jobId],
    );
    const id = `real-${Math.random().toString(36).slice(2)}`;
    await pool.query("INSERT INTO message_index (hub_id, id, thread_id, internal_date, to_addresses, labels) VALUES ($1, $2, $2, $3, $4, '{INBOX}')", [
      hub2Id,
      id,
      rows[0]!.hub_holds_at.getTime() + 1_000,
      [EM],
    ]);
  };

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
    // Thư thử 1 và 2 của chuyển đổi tới đủ; hai lần gửi của kiểm ready sau đó lỗi.
    onProbeDelivered = (step) => {
      if (step === 2) gmail.failNext('messages.send', { status: 500 }, { status: 500 });
    };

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

    await seedRealMail(jobId);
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

  // PLAN-3/TK-57 (DSN-1/RZ-39): các AC dưới dùng giờ trong ngày 06/11 theo giờ công ty; đồng hồ giả lập đặt lại ở đầu mỗi test
  // (Google và Gmail giả đã reset). Lượt chép tức thì, thư thử 1 tới sau 10 giây nên đổi tên xong đúng 22:00:00 khi bắt đầu lúc 21:59:50.
  const startAt = (iso: string): void => clock.advance(Date.parse(iso) - clock.now());
  const local = (time: string): number => Date.parse(`2026-11-06T${time}+07:00`);
  const run = async (extra: Record<string, unknown> = {}): Promise<{ jobId: string; job: JobBody }> => {
    const response = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', ...extra });
    expect(response.status).toBe(202);
    const jobId = ((await response.json()) as { job_id: string }).job_id;
    return { jobId, job: await waitForJob(jobId) };
  };
  const conversions = async () =>
    (
      await pool.query<{ step: string | null; step_error: string | null; renamed_at: Date | null; wait_started_at: Date | null; accepted_message_ids: string[] }>(
        'SELECT step, step_error, renamed_at, wait_started_at, accepted_message_ids FROM conversion WHERE employee_address = $1',
        [EM],
      )
    ).rows;
  const incidents = async () =>
    (
      await pool.query<{ subject_kind: string; check_name: string; resolved: boolean }>(
        'SELECT subject_kind, check_name, resolved_at IS NOT NULL AS resolved FROM alert_incident ORDER BY started_at',
      )
    ).rows;
  const probeSteps = (): number[] =>
    probeBox.sent
      .map((message) => probeTag(message.raw))
      .filter((tag): tag is string => tag !== undefined)
      .map((tag) => Number(tag.split(':')[1]));
  const deleteOld = (jobId: string) => post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: true });

  it('SPEC-2/AC-160 Google còn liệt kê "em.vo" sau 22:10:00: dừng ngay sau 22:10:00, chưa gắn vào hub, một cảnh báo; chạy lại lúc 22:20:00 đi tiếp từ bước gắn vào hub', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    listedUntil = local('22:15:00');

    const first = await run({ password: PASSWORD });

    expect((await conversions())[0]!.renamed_at?.getTime()).toBe(local('22:00:00'));
    expect(first.job.items).toMatchObject([{ result: 'error' }]);
    expect(first.job.items[0]!.error).toContain('released');
    expect(clock.now()).toBe(local('22:10:00'));
    expect(google.hasGroup(EM)).toBe(false);
    expect(alerts.sent).toHaveLength(1);
    expect(await conversions()).toMatchObject([{ step: 'probe2', step_error: expect.stringContaining('CONVERT_AUTO_ALIAS_REMAINS') }]);
    expect(await incidents()).toEqual([{ subject_kind: 'account', check_name: 'convert:released', resolved: false }]);

    at('2026-11-06T22:20:00+07:00');
    const copiesBefore = copy.requests.length;
    const probesBefore = probeSteps().length;
    const second = await run();

    expect(second.job.items).toMatchObject([{ result: 'done' }]);
    expect(google.callCount('users.update')).toBe(1);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
    expect(google.membersOf(EM)).toEqual([HUB2]);
    expect(copy.requests.slice(copiesBefore).every((request) => request.fromHubAddress === RENAMED)).toBe(true);
    expect(probeSteps().slice(probesBefore)).toEqual([3]);
    const rows = await conversions();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ step: 'caught_up' });
    expect(rows[0]!.wait_started_at?.getTime()).toBe(local('22:20:00'));
    expect(await incidents()).toEqual([{ subject_kind: 'account', check_name: 'convert:released', resolved: true }]);
    expect(alerts.sent).toHaveLength(1);
  });

  it('SPEC-2/AC-162 địa chỉ hết trỏ và Google hết liệt kê đúng lúc 22:10:00: job không dừng, gắn vào hub', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    listedUntil = local('22:10:00');

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(google.membersOf(EM)).toEqual([HUB2]);
  });

  it('SPEC-2/AC-163 dừng ở bước chờ lúc 22:10:00, Google liệt kê tới 22:25:00: chạy lại lúc 22:20:00 không đổi tên lần nữa, gắn vào hub sau 22:25:00', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    listedUntil = local('22:25:00');
    await run({ password: PASSWORD });
    expect(google.hasGroup(EM)).toBe(false);

    at('2026-11-06T22:20:00+07:00');
    let groupSeenAt: number | undefined;
    copy.onCopy = async () => {
      if (google.hasGroup(EM)) groupSeenAt ??= clock.now();
    };
    const { job } = await run();

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(google.callCount('users.update')).toBe(1);
    expect(groupSeenAt).toBeGreaterThanOrEqual(local('22:25:00'));
    expect(groupSeenAt).toBeLessThanOrEqual(local('22:30:00'));
  });

  it('SPEC-2/AC-163 chạy lại lúc 22:20:00 mà Google còn liệt kê sau 22:30:00: job dừng lại ở bước chờ', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    listedUntil = local('22:31:00');
    await run({ password: PASSWORD });

    at('2026-11-06T22:20:00+07:00');
    const { job } = await run();

    expect(job.items).toMatchObject([{ result: 'error' }]);
    expect(clock.now()).toBe(local('22:30:00'));
    expect(google.callCount('users.update')).toBe(1);
    expect(google.hasGroup(EM)).toBe(false);
    expect(await conversions()).toMatchObject([{ step: 'probe2' }]);
  });

  it('SPEC-2/AC-161 thư thử gửi lúc 22:00:00 chưa tới sau 22:05:00: dừng ngay sau 22:05:00, chưa gắn vào hub, báo thư thử không tới, một cảnh báo', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    holdProbe = (step) => step === 2;

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'error' }]);
    expect(job.items[0]!.error).toContain('Thư thử 2 không tới');
    expect(clock.now()).toBe(local('22:05:00'));
    expect(google.hasGroup(EM)).toBe(false);
    expect(alerts.sent).toHaveLength(1);
    expect(await conversions()).toMatchObject([{ step: 'renamed' }]);
    // Gửi lại mỗi phút cho tới khi thấy.
    expect(probeSteps().filter((step) => step === 2).length).toBeGreaterThanOrEqual(5);
  });

  it('SPEC-2/AC-164 thư thử gửi lúc 22:00:00 tới đúng lúc 22:05:00: job không dừng ở bước thư thử', async () => {
    startAt('2026-11-06T21:59:50+07:00');
    holdProbe = (step) => step === 2 && clock.now() < local('22:05:00');

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(google.membersOf(EM)).toEqual([HUB2]);
  });

  it('SPEC-2/AC-167 mọi bước đạt: ba thư thử tới hộp thư đang giữ địa chỉ, 0 thư bị trả về; chép bù từ tài khoản đã đổi tên sau khi hub giữ địa chỉ', async () => {
    startAt('2026-11-06T18:00:00+07:00');
    const delivered: [number, string][] = [];
    onProbeDelivered = (step, box) => delivered.push([step, box.address]);
    let holdsAtCatchUp: boolean | undefined;
    copy.onCopy = async (request) => {
      if (request.fromHubAddress === RENAMED) holdsAtCatchUp ??= google.hasGroup(EM);
    };

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    // Tài khoản đã đổi tên giữ nguyên hộp thư của nhân viên (hộp thư giả của EM).
    expect(delivered).toEqual([
      [1, EM],
      [2, EM],
      [3, HUB2],
    ]);
    expect(renamedTo).toBe(RENAMED);
    expect(probeSteps()).toEqual([1, 2, 3]);
    expect(holdsAtCatchUp).toBe(true);
    expect(await conversions()).toMatchObject([{ step: 'caught_up' }]);
  });

  it('SPEC-3/AC-83 chuyển đổi gửi 1 thư thử sau khi chép, sau khi đổi tên, sau khi thêm alias: cả 3 tới nơi, 0 thư bị trả về', async () => {
    startAt('2026-11-06T18:30:00+07:00');
    const order: string[] = [];
    onProbeDelivered = (step) => order.push(`probe${step}:${google.callCount('users.update')}:${google.hasGroup(EM)}`);
    copy.onCopy = async (request) => {
      order.push(request.fromHubAddress === EM ? 'copy' : 'catch_up');
    };

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(order).toEqual(['copy', 'probe1:0:false', 'probe2:1:false', 'probe3:1:true', 'catch_up']);
    expect(gmail.calls.filter((call) => call.operation === 'messages.send' && call.status !== 200)).toEqual([]);
  });

  it('SPEC-3/AC-126 thư tới tài khoản cũ khi địa chỉ chưa hết trỏ: alias chỉ thêm vào hub sau khi địa chỉ không còn trỏ về tài khoản cũ, rồi chép bù', async () => {
    startAt('2026-11-06T19:00:00+07:00');
    listedUntil = local('19:04:00');
    const order: string[] = [];
    copy.onCopy = async (request) => {
      order.push(`${request.fromHubAddress}:${google.hasGroup(EM)}:${clock.now() >= listedUntil}`);
    };

    const { job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect(order).toEqual([`${EM}:false:false`, `${RENAMED}:true:true`]);
  });

  // PLAN-3/TK-58: thư thật tới hộp thư cũ ở một bước thư thử; sau job hub có đúng một bản mỗi thư, alias thấy chúng, không còn thư thử nào.
  const catchUpScenario = async (deliverAtProbe: 1 | 2): Promise<void> => {
    boxOf(EM).deliver({ raw: 'Message-ID: <before@ext.example>\r\nSubject: before\r\n\r\nx' });
    onProbeDelivered = (step, box) => {
      if (step === deliverAtProbe) box.deliver({ raw: 'Message-ID: <late@ext.example>\r\nSubject: late\r\n\r\nx' });
    };

    const { jobId, job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    const subjects = hub2Box
      .messages()
      .map((message) => /^Subject: (.*)$/im.exec(message.raw)?.[1]?.trim())
      .filter((subject) => subject === 'before' || subject === 'late');
    expect(subjects.sort()).toEqual(['before', 'late']);
    const { rows } = await pool.query<{ shown: number; run: string | null; cutover_ok: boolean }>(
      `SELECT (SELECT COUNT(*)::int FROM alias_message_state s WHERE s.alias_id = c.account_id) AS shown, c.import_run_id AS run,
              (SELECT r.cutover_at = c.hub_holds_at FROM import_run r WHERE r.id = c.import_run_id) AS cutover_ok
       FROM conversion c WHERE c.job_id = $1`,
      [jobId],
    );
    expect(rows[0]).toMatchObject({ shown: 2, cutover_ok: true });
    expect(rows[0]!.run).not.toBeNull();
    // Thư thử bị xóa hẳn ngay khi thấy: không còn ở hub, không còn ở hộp thư cũ, nên không bị chép bù.
    expect([...hub2Box.messages(), ...boxOf(EM).messages()].filter((message) => probeTag(message.raw) !== undefined)).toEqual([]);
  };

  it('SPEC-3/AC-126 thư tới tài khoản cũ sau khi chép xong, trước khi địa chỉ hết trỏ: chép bù sang hub, hiện cho alias, 0 bản trùng; thư thử không còn ở hub', async () => {
    startAt('2026-11-06T19:30:00+07:00');
    await catchUpScenario(1);
    expect(hub2Box.messages().length).toBeGreaterThan(0);
  });

  it('SPEC-2/AC-167 thư người ngoài tới tài khoản đã đổi tên trong lúc chờ: chép bù sang hub, 0 bản trùng; ba thư thử đã bị xóa', async () => {
    startAt('2026-11-06T19:40:00+07:00');
    await catchUpScenario(2);
    expect(hub2Box.messages().length).toBeGreaterThan(0);
  });

  it('SPEC-2/AC-165 thư m7 lỗi mọi lần: dừng ở bước chép, liệt kê m7; chạy lại không xác nhận vẫn dừng; chạy lại xác nhận bỏ m7 thì đổi tên, m7 vẫn ở tài khoản đã đổi tên', async () => {
    startAt('2026-11-06T20:00:00+07:00');
    deliverFailing('m7');

    const first = await run({ password: PASSWORD });
    expect(first.job.items).toMatchObject([{ result: 'error', uncopied: ['mail:m7'] }]);
    expect(google.callCount('users.update')).toBe(0);

    const second = await run();
    expect(second.job.items).toMatchObject([{ result: 'error', uncopied: ['mail:m7'] }]);
    expect(google.callCount('users.update')).toBe(0);

    const third = await run({ accepted_message_ids: ['m7'] });
    expect(third.job.items).toMatchObject([{ result: 'done' }]);
    expect(google.callCount('users.update')).toBe(1);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
    expect(google.callCount('users.delete')).toBe(0);
    expect(await conversions()).toMatchObject([{ accepted_message_ids: ['m7'] }]);
  });

  it('SPEC-2/AC-165 lần chạy có xác nhận bỏ m7 mà thư m8 mới cũng lỗi: job vẫn dừng và liệt kê m8', async () => {
    startAt('2026-11-06T20:30:00+07:00');
    deliverFailing('m7');
    await run({ password: PASSWORD });

    deliverFailing('m8');
    const again = await run({ accepted_message_ids: ['m7'] });

    expect(again.job.items).toMatchObject([{ result: 'error', uncopied: ['mail:m8'] }]);
    expect(google.callCount('users.update')).toBe(0);
  });

  it('DSN-1/API-50 accepted_message_ids chỉ nhận id đã liệt kê lỗi ở job này: id khác bị từ chối 400', async () => {
    startAt('2026-11-06T20:45:00+07:00');
    deliverFailing('m7');
    await run({ password: PASSWORD });

    const response = await post('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', accepted_message_ids: ['m9'] });

    expect(response.status).toBe(400);
    expect(await conversions()).toMatchObject([{ accepted_message_ids: [] }]);
  });

  it('SPEC-2/AC-166 hub giữ địa chỉ, bản sao đã kiểm, chưa có thư thật tới alias: xóa bị từ chối, còn nguyên; sau khi một thư thật tới alias thì xóa được', async () => {
    startAt('2026-11-06T21:00:00+07:00');
    const { jobId } = await run({ password: PASSWORD });
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: true, copy_verified: true });

    expect((await deleteOld(jobId)).status).toBe(409);
    expect(google.callCount('users.delete')).toBe(0);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);

    await seedRealMail(jobId);
    expect((await deleteOld(jobId)).status).toBe(200);
    expect(await primaryOf(RENAMED)).toBeUndefined();
  });

  it('SPEC-3/AC-82 đã là alias: bản chép thiếu 5 thư thì từ chối; số đếm khớp mà chưa thấy mail thật thì từ chối; đủ ba điều kiện thì xóa được', async () => {
    startAt('2026-11-06T21:10:00+07:00');
    const five = ['mail:1', 'mail:2', 'mail:3', 'mail:4', 'mail:5'];
    copy.script = [[], five, five, five, five, five];
    const { jobId } = await run({ password: PASSWORD });
    expect(await conversionRow(jobId)).toMatchObject({ hub_holds: true, copy_verified: false });
    await seedRealMail(jobId);

    // Trường hợp 1: bản chép thiếu 5 thư.
    expect((await deleteOld(jobId)).status).toBe(409);
    // Chạy lại, chép bù đủ: trường hợp 2 (chưa thấy mail thật sau hub_holds_at), rồi trường hợp 3.
    await pool.query('DELETE FROM message_index');
    const again = await run();
    expect(again.job.items).toMatchObject([{ result: 'done' }]);
    expect(await conversionRow(jobId)).toMatchObject({ copy_verified: true });
    expect((await deleteOld(jobId)).status).toBe(409);
    await seedRealMail(jobId);
    expect((await deleteOld(jobId)).status).toBe(200);
    expect(google.callCount('users.delete')).toBe(1);
  });

  it('SPEC-3/AC-56 địa chỉ chưa là alias trên hub: xóa tài khoản cũ bị từ chối, tài khoản cũ vẫn khôi phục được', async () => {
    startAt('2026-11-06T21:20:00+07:00');
    google.failNext('groups.insert', { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });
    const { jobId } = await run({ password: PASSWORD });

    expect((await deleteOld(jobId)).status).toBe(409);
    expect(google.callCount('users.delete')).toBe(0);
    expect(await primaryOf(RENAMED)).toBe(RENAMED);
  });

  it('SPEC-2/AC-168 MVP: chuyển đổi xong, kết quả job ghi lịch và file chưa chép, không chép lịch và file; hộp thoại xóa có câu cảnh báo lịch và file chưa chép', async () => {
    startAt('2026-11-06T21:30:00+07:00');
    mvpCopy = true;
    const { jobId, job } = await run({ password: PASSWORD });

    expect(job.items).toMatchObject([{ result: 'done' }]);
    expect((job as JobBody & { calendar_files_not_copied?: boolean }).calendar_files_not_copied).toBe(true);
    expect(copy.requests).toEqual([]);
    const dialog = await post(`/api/admin/conversions/${jobId}/delete-old-account`, {});
    expect(dialog.status).toBe(400);
    expect(((await dialog.json()) as { details: { confirm_text: string } }).details.confirm_text).toBe(`${DIALOG}\n${CALENDAR_FILES_WARNING}`);
  });

  it('SPEC-2/AC-87 job có 2 thư được xác nhận bỏ: hộp thoại thêm dòng "2 thư không chép được sẽ mất cùng tài khoản này" và vẫn xóa được', async () => {
    startAt('2026-11-06T21:30:00+07:00');
    deliverFailing('m1');
    deliverFailing('m2');
    await run({ password: PASSWORD });
    const { jobId } = await run({ accepted_message_ids: ['m1', 'm2'] });
    await seedRealMail(jobId);

    const missing = await post(`/api/admin/conversions/${jobId}/delete-old-account`, {});
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { details: unknown }).details).toEqual({
      confirm_text: `${DIALOG}\n2 thư không chép được sẽ mất cùng tài khoản này`,
      confirm_button: 'Xóa',
    });

    expect((await deleteOld(jobId)).status).toBe(200);
    expect(await primaryOf(RENAMED)).toBeUndefined();
  });

  // SPEC-2/R-23 (SRC-81): đếm bản ghi audit của route xóa tài khoản cũ.
  const deleteAudits = async () =>
    (await pool.query<{ result: string }>("SELECT result FROM audit_entry WHERE action = 'delete_old_employee_account' ORDER BY at, id")).rows;

  it('SPEC-2/AC-170 job xong, tài khoản cũ đủ điều kiện xóa: admin gửi không kèm xác nhận thì 400 thiếu xác nhận, 0 bản ghi audit mới', async () => {
    startAt('2026-11-06T21:50:00+07:00');
    const { jobId } = await run({ password: PASSWORD });
    await seedRealMail(jobId);
    const before = (await deleteAudits()).length;

    const response = await post(`/api/admin/conversions/${jobId}/delete-old-account`, {});

    expect(response.status).toBe(400);
    expect(((await response.json()) as { details: { confirm_button: string } }).details.confirm_button).toBe('Xóa');
    expect((await deleteAudits()).length).toBe(before);
  });

  it('SPEC-2/AC-171 như AC-170: admin gửi có xác nhận và xóa thành công thì đúng một bản ghi audit mới, kết quả thành công', async () => {
    startAt('2026-11-06T21:50:00+07:00');
    const { jobId } = await run({ password: PASSWORD });
    await seedRealMail(jobId);
    const before = (await deleteAudits()).length;

    expect((await deleteOld(jobId)).status).toBe(200);

    expect((await deleteAudits()).slice(before)).toEqual([{ result: 'success' }]);
  });

  it('SPEC-2/AC-172 không có job mang mã đã gửi: admin gửi không kèm xác nhận thì 404, đúng một bản ghi audit mới, kết quả từ chối', async () => {
    const before = (await deleteAudits()).length;

    const response = await post('/api/admin/conversions/00000000-0000-0000-0000-000000000000/delete-old-account', {});

    expect(response.status).toBe(404);
    expect((await deleteAudits()).slice(before)).toEqual([{ result: 'not_found' }]);
  });

  it('SPEC-2/AC-173 job tồn tại, tài khoản cũ chưa an toàn để xóa: xác nhận false và thân rỗng đều trả chữ hộp thoại, không xóa, 0 bản ghi audit mới; có xác nhận bị từ chối vẫn ghi một', async () => {
    startAt('2026-11-06T21:50:00+07:00');
    const { jobId } = await run({ password: PASSWORD });
    const before = (await deleteAudits()).length;
    const url = `${harness.baseUrl}/api/admin/conversions/${jobId}/delete-old-account`;

    const falsy = await post(`/api/admin/conversions/${jobId}/delete-old-account`, { confirm_file_ownership_warning: false });
    const empty = await fetch(url, { method: 'POST', headers: { cookie } });

    expect([falsy.status, empty.status]).toEqual([400, 400]);
    for (const response of [falsy, empty]) expect(((await response.json()) as { details: unknown }).details).toEqual({ confirm_text: DIALOG, confirm_button: 'Xóa' });
    expect(google.callCount('users.delete')).toBe(0);
    expect((await deleteAudits()).length).toBe(before);

    expect((await deleteOld(jobId)).status).toBe(409);
    expect((await deleteAudits()).slice(before)).toEqual([{ result: 'convert_old_account_not_safe' }]);
  });

  it('SPEC-2/AC-174 job tồn tại, người gửi là alias không phải admin: không kèm xác nhận thì 403, đúng một bản ghi audit mới, kết quả từ chối', async () => {
    startAt('2026-11-06T21:50:00+07:00');
    const { jobId } = await run({ password: PASSWORD });
    const alias = (await seedAccount(pool, { role: 'alias', hubId: hub2Id })).account;
    const aliasCookie = await login(alias.address);
    const before = (await deleteAudits()).length;

    const response = await fetch(`${harness.baseUrl}/api/admin/conversions/${jobId}/delete-old-account`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: aliasCookie },
      body: '{}',
    });

    expect(response.status).toBe(403);
    expect((await deleteAudits()).slice(before)).toEqual([{ result: 'forbidden' }]);
  });

  it('SPEC-3/AC-60 phiên alias: gọi chép mail từ hộp thư nhân viên (chuyển đổi) và gọi xóa tài khoản cũ đều bị từ chối', async () => {
    startAt('2026-11-06T21:40:00+07:00');
    const alias = (await seedAccount(pool, { role: 'alias', hubId: hub2Id })).account;
    const aliasCookie = await login(alias.address);
    const asAlias = (path: string, body: unknown) =>
      fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: aliasCookie }, body: JSON.stringify(body) });

    const started = await asAlias('/api/admin/conversions/to-alias', { employee_address: EM, target_hub_id: hub2Id, display_name: 'Em Vo', password: PASSWORD });
    const deleted = await asAlias('/api/admin/conversions/00000000-0000-0000-0000-000000000000/delete-old-account', { confirm_file_ownership_warning: true });

    expect([started.status, deleted.status]).toEqual([403, 403]);
    expect(copy.requests).toEqual([]);
    expect(writes()).toEqual([]);
    expect((await pool.query('SELECT 1 FROM admin_job')).rowCount).toBe(0);
  });
});
