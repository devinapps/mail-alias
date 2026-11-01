import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DbModule } from '../../src/db/db.module';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import type { ReadBackClock } from '../../src/google/read-back';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { StepExecutor } from '../../src/provisioning/step-executor';
import { StepsController } from '../../src/provisioning/steps.controller';
import { CalendarStep } from '../../src/provisioning/steps/calendar.step';
import { DriveFolderStep } from '../../src/provisioning/steps/drive-folder.step';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from '../../src/provisioning/steps/group.step';
import { SendAsStep } from '../../src/provisioning/steps/send-as.step';
import { InMemoryWorkspacePreparer } from '../../src/provisioning/workspace-preparer.port';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-13, DSN-1/DM-19, DSN-1/API-34, DSN-1/RZ-25: bộ chạy bước cấp phát, Postgres thật, Google giả (HTTP thật) cho send-as.
const FLOW = GOOGLE_FLOW.hub;
const PASSWORD = 'Aa1!aaaa';
const HUB_1 = testAddress('hub1');
const GIANG = testAddress('giang');

@Module({ imports: [DbModule], controllers: [StepsController], providers: [ProvisioningStepRepository], exports: [ProvisioningStepRepository] })
class StepsTestModule {}

describe('bộ chạy bước cấp phát (PLAN-3/TK-13)', () => {
  const clock = new FakeClock();
  const fake = new FakeGoogle({ clock });
  const timer: ReadBackClock = {
    now: clock.now,
    sleep: async (ms) => {
      clock.advance(ms);
    },
  };
  let harness: Harness;
  let pool: Pool;
  let repository: ProvisioningStepRepository;
  let accountId: string;
  let adminCookie: string;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([StepsTestModule]);
    pool = harness.pool;
    repository = new ProvisioningStepRepository(pool);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    for (const table of ['provisioning_step', 'slot_reservation', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    adminCookie = await login((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);
    accountId = (await seedAccount(pool, { address: GIANG, hubId: await seedHub(pool, { address: HUB_1 }) })).account.id;
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };

  const base = { flow: FLOW, address: GIANG, hubAddress: HUB_1, clock: timer };
  const rows = async () =>
    (
      await pool.query<{ step: string; status: string; first_call_at: Date | null; finished_at: Date | null; error_text: string | null }>(
        'SELECT step, status, first_call_at, finished_at, error_text FROM provisioning_step WHERE account_id = $1 ORDER BY step',
        [accountId],
      )
    ).rows;

  // Bước giả ghi lại thứ tự được gọi; `failing` quyết định done hay failed.
  const calls: string[] = [];
  const stubStep = (name: string, failing: { current: boolean } = { current: false }): ProvisioningStep => ({
    name,
    run: async (ctx: ProvisioningStepContext): Promise<StepResult> => {
      calls.push(name);
      const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
      if (failing.current) return { step: name, status: 'failed', firstCallAt, failure: { kind: 'google_error', message: `Bước "${name}" gặp lỗi Google 500 (backendError)`, googleStatus: 500 } };
      return { step: name, status: 'done', firstCallAt };
    },
  });
  beforeEach(() => {
    calls.length = 0;
  });

  it('DSN-1/DM-19: bốn bước chạy theo thứ tự group, send_as, calendar, drive_folder và mỗi bước có đúng một dòng với first_call_at', async () => {
    // Đưa vào lộn thứ tự: bộ chạy tự sắp theo DSN-1/RZ-25.
    const executor = new StepExecutor(repository, [stubStep('drive_folder'), stubStep('calendar'), stubStep('send_as'), stubStep('group')]);

    const result = await executor.run({ accountId, ...base });

    expect(result.failedStep).toBeUndefined();
    expect(calls).toEqual(['group', 'send_as', 'calendar', 'drive_folder']);
    const saved = await rows();
    expect(saved.map((row) => [row.step, row.status])).toEqual([['group', 'done'], ['send_as', 'done'], ['calendar', 'done'], ['drive_folder', 'done']]);
    for (const row of saved) {
      expect(row.first_call_at).toBeInstanceOf(Date);
      expect(row.finished_at).toBeInstanceOf(Date);
    }
  });

  it('DSN-1/RZ-25: bước calendar lỗi thì kết quả nêu tên calendar, drive_folder không chạy và dòng calendar là failed kèm error_text', async () => {
    const failing = { current: true };
    const executor = new StepExecutor(repository, [stubStep('group'), stubStep('send_as'), stubStep('calendar', failing), stubStep('drive_folder')]);

    const result = await executor.run({ accountId, ...base });

    expect(result.failedStep).toBe('calendar');
    expect(result.failure).toMatchObject({ kind: 'google_error' });
    expect(calls).toEqual(['group', 'send_as', 'calendar']);
    const saved = Object.fromEntries((await rows()).map((row) => [row.step, row]));
    expect(saved.calendar).toMatchObject({ status: 'failed', error_text: 'Bước "calendar" gặp lỗi Google 500 (backendError)' });
    expect(saved.group!.status).toBe('done');
    expect(saved.drive_folder).toBeUndefined();
  });

  it('DSN-1/RZ-25: chạy lại bỏ qua bước đã done, không chạy lại và không tạo dòng trùng, first_call_at của bước lỗi giữ nguyên', async () => {
    const failing = { current: true };
    const executor = new StepExecutor(repository, [stubStep('group'), stubStep('send_as'), stubStep('calendar', failing), stubStep('drive_folder')]);
    await executor.run({ accountId, ...base });
    const firstCall = (await rows()).find((row) => row.step === 'calendar')!.first_call_at!.getTime();
    calls.length = 0;
    clock.advance(120_000);
    failing.current = false;

    const result = await executor.run({ accountId, ...base });

    expect(result.failedStep).toBeUndefined();
    expect(calls).toEqual(['calendar', 'drive_folder']);
    const saved = await rows();
    expect(saved).toHaveLength(4);
    expect(saved.every((row) => row.status === 'done' && row.error_text === null)).toBe(true);
    expect(saved.find((row) => row.step === 'calendar')!.first_call_at!.getTime()).toBe(firstCall);
  });

  it('DSN-1/RZ-25: bước đang pending mà chạy lại nhận first_call_at đã lưu làm mốc 10 phút', async () => {
    const saved = clock.now() - 30_000;
    await repository.begin(accountId, 'calendar', saved);
    const seen: (number | undefined)[] = [];
    const spy: ProvisioningStep = {
      name: 'calendar',
      run: async (ctx) => {
        seen.push(ctx.firstCallAt);
        return { step: 'calendar', status: 'done', firstCallAt: ctx.firstCallAt! };
      },
    };

    await new StepExecutor(repository, [spy]).run({ accountId, ...base });

    expect(seen).toEqual([saved]);
  });

  describe('bước send_as (DSN-1/RZ-27)', () => {
    let step: SendAsStep;
    beforeEach(() => {
      fake.addMailbox(HUB_1);
      step = new SendAsStep(new GmailSendAsClient({ getAccessToken: async () => 'tok' }, { baseUrl: fake.baseUrl }));
    });

    it('DSN-1/RZ-25: đăng ký send-as của địa chỉ trên hộp thư hub, đọc lại thấy thì done', async () => {
      const result = await step.run(base);

      expect(result).toMatchObject({ step: 'send_as', status: 'done' });
      expect(fake.callCount('sendAs.create')).toBe(1);
    });

    it('DSN-1/RZ-25: send-as đã tạo sẵn (tiến trình chết trước khi ghi done) thì chạy lại vẫn done, 409 không là lỗi và không tạo trùng', async () => {
      await step.run(base);
      const again = await step.run(base);

      expect(again).toMatchObject({ step: 'send_as', status: 'done' });
      expect(fake.callCount('sendAs.get')).toBeGreaterThanOrEqual(2);
    });

    it('DSN-1/RZ-25: Google trả 403 thì bước send_as failed kind google_error, nêu tên bước', async () => {
      fake.failNext('sendAs.create', { status: 403 });

      const result = await step.run(base);

      expect(result).toMatchObject({ step: 'send_as', status: 'failed', failure: { kind: 'google_error', googleStatus: 403 } });
      if (result.status === 'failed') expect(result.failure.message).toContain('send_as');
    });
  });

  describe('bước calendar và drive_folder qua WorkspacePreparer', () => {
    it('DSN-1/RZ-25: calendar và drive_folder gọi cổng đúng một lần mỗi bước và done khi đọc lại thấy', async () => {
      const preparer = new InMemoryWorkspacePreparer();

      const calendar = await new CalendarStep(preparer).run(base);
      const drive = await new DriveFolderStep(preparer).run(base);

      expect(calendar).toMatchObject({ step: 'calendar', status: 'done' });
      expect(drive).toMatchObject({ step: 'drive_folder', status: 'done' });
      expect(preparer.calls).toEqual([['calendar', GIANG], ['drive_folder', GIANG]]);
    });

    it('DSN-1/RZ-25: cổng không cho thấy tài nguyên sau 10 phút thì calendar failed kind timeout nêu tên bước', async () => {
      const preparer = new InMemoryWorkspacePreparer({ neverVisible: true });

      const result = await new CalendarStep(preparer).run(base);

      expect(result).toMatchObject({ step: 'calendar', status: 'failed', failure: { kind: 'timeout' } });
      if (result.status === 'failed') expect(result.failure.message).toContain('calendar');
    });
  });

  describe('GET /api/admin/aliases/:id/steps (DSN-1/API-34)', () => {
    const get = (id: string, cookie: string | null = adminCookie) => fetch(`${harness.baseUrl}/api/admin/aliases/${id}/steps`, { headers: cookie === null ? {} : { cookie } });

    it('DSN-1/API-34: trả {steps: [{step, status, error, first_call_at}]} với bước lỗi nêu error', async () => {
      const failing = { current: true };
      await new StepExecutor(repository, [stubStep('group'), stubStep('send_as', failing)]).run({ accountId, ...base });

      const response = await get(accountId);

      expect(response.status).toBe(200);
      const body = (await response.json()) as { steps: { step: string; status: string; error: string | null; first_call_at: string | null }[] };
      expect(body.steps.map((entry) => [entry.step, entry.status, entry.error])).toEqual([
        ['group', 'done', null],
        ['send_as', 'failed', 'Bước "send_as" gặp lỗi Google 500 (backendError)'],
      ]);
      expect(Object.keys(body.steps[0]!).sort()).toEqual(['error', 'first_call_at', 'status', 'step']);
      expect(Number.isNaN(Date.parse(body.steps[0]!.first_call_at!))).toBe(false);
    });

    it('DSN-1/API-34: account không tồn tại hoặc id không phải uuid thì 404', async () => {
      expect((await get('00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await get('khong-phai-uuid')).status).toBe(404);
    });

    it('DSN-1/API-34: không có phiên thì 401', async () => {
      expect((await get(accountId, null)).status).toBe(401);
    });
  });
});
