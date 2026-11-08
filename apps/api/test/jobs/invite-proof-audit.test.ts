import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/audit/audit.service';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createSsmHistorySource, InviteProofAuditJob, type ParameterHistoryPage, type SwitchHistorySource } from '../../src/jobs/invite-proof-audit.job';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const PARAM = '/staging/settings/invite_proof_enabled';
const OPERATOR = 'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Operator_abc/operator@example.invalid';
const O1 = 'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Operator_abc/o1@example.invalid';

// SSM giả: lịch sử phiên bản của đúng một tham số, trả theo trang 2 mục để đi qua NextToken.
class FakeHistory implements SwitchHistorySource {
  private readonly entries: { Version: number; Value: string; LastModifiedUser: string }[] = [];
  readonly names: string[] = [];
  put(value: string, user: string): void {
    this.entries.push({ Version: this.entries.length + 1, Value: value, LastModifiedUser: user });
  }
  async history(name: string, nextToken?: string): Promise<ParameterHistoryPage> {
    this.names.push(name);
    const start = nextToken === undefined ? 0 : Number(nextToken);
    const page = this.entries.slice(start, start + 2);
    return start + 2 < this.entries.length ? { Parameters: page, NextToken: String(start + 2) } : { Parameters: page };
  }
}

describe('job audit đổi công tắc bằng chứng mời mail (DSN-1/RZ-99)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let ssm: FakeHistory;
  let job: InviteProofAuditJob;
  const context = { job: 'invite-proof-audit', scheduledFor: new Date('2026-11-07T03:05:00Z'), logger: createLogger() };

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'invite-proof-audit-'));
    for (const file of ['0004_audit.sql', '0051_invite_proof_switch_version.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN CREATE ROLE ${role} NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    }
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await pool.query('DELETE FROM invite_proof_switch_version');
    await pool.query('DELETE FROM audit_entry');
    ssm = new FakeHistory();
    job = new InviteProofAuditJob(pool, new AuditService(pool), ssm, PARAM);
  });

  const audits = async () =>
    (await pool.query("SELECT actor, target, action, result FROM audit_entry WHERE action = 'invite_proof_switch_changed' ORDER BY at")).rows;

  it('SPEC-4/AC-125 tắt công tắc lúc 10:05 khi v3 đang chạy staging: đúng một audit mới, actor là Operator; chạy hai lần không ghi trùng', async () => {
    ssm.put('true', OPERATOR);
    await job.run(context);
    const before = (await audits()).length;
    ssm.put('false', OPERATOR);
    await job.run(context);
    await job.run(context);
    const rows = await audits();
    expect(rows.length - before).toBe(1);
    expect(rows.at(-1)).toEqual({ actor: OPERATOR, target: PARAM, action: 'invite_proof_switch_changed', result: 'false' });
    expect(ssm.names.every((name) => name === PARAM)).toBe(true);
  });

  it('SPEC-4/AC-126 bật lại công tắc đang tắt khi v2 ở "live, kiểm lỗi": đúng một audit cho lần bật', async () => {
    ssm.put('true', OPERATOR);
    ssm.put('false', OPERATOR);
    await job.run(context);
    ssm.put('true', OPERATOR);
    await job.run(context);
    await job.run(context);
    const rows = await audits();
    expect(rows).toHaveLength(3);
    expect(rows.at(-1)).toEqual({ actor: OPERATOR, target: PARAM, action: 'invite_proof_switch_changed', result: 'true' });
  });

  it('SPEC-4/AC-134 O1 dùng tài khoản cá nhân có MFA tắt công tắc: audit actor là danh tính cá nhân của O1 (LastModifiedUser)', async () => {
    ssm.put('true', OPERATOR);
    ssm.put('false', O1);
    ssm.put('true', OPERATOR);
    await job.run(context);
    await job.run(context);
    const rows = await audits();
    expect(rows).toHaveLength(3);
    expect(rows.filter((row) => row.actor === O1)).toEqual([{ actor: O1, target: PARAM, action: 'invite_proof_switch_changed', result: 'false' }]);
    expect((await pool.query<{ version: string }>('SELECT version FROM invite_proof_switch_version ORDER BY version')).rows.map((r) => r.version)).toEqual(['1', '2', '3']);
  });
});

// DSN-1/RZ-99: tham số công tắc chưa từng được tạo thì chưa có lần đổi nào để ghi audit; SSM trả 400 ParameterNotFound, nguồn trả lịch sử rỗng thay vì làm job lỗi mỗi phút.
describe('createSsmHistorySource khi tham số công tắc chưa tồn tại', () => {
  it('SPEC-4/AC-125 tham số chưa có (ParameterNotFound): lịch sử rỗng, không lỗi; lỗi 400 khác vẫn ném', async () => {
    const realFetch = globalThis.fetch;
    process.env.AWS_ACCESS_KEY_ID = 'AKIDEXAMPLE';
    process.env.AWS_SECRET_ACCESS_KEY = 'secret';
    try {
      globalThis.fetch = (async () => new Response('{"__type":"ParameterNotFound"}', { status: 400 })) as typeof fetch;
      await expect(createSsmHistorySource('ap-southeast-1').history(PARAM)).resolves.toEqual({ Parameters: [] });
      globalThis.fetch = (async () => new Response('{"__type":"AccessDeniedException"}', { status: 400 })) as typeof fetch;
      await expect(createSsmHistorySource('ap-southeast-1').history(PARAM)).rejects.toMatchObject({ name: 'SsmHttp400' });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
