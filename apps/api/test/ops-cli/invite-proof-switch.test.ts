import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createInviteProofSwitchCommand, type SwitchParameterStore } from '../../src/ops-cli/invite-proof-switch.command';
import { runOpsCli, type CliIo } from '../../src/ops-cli/main';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const ENV = 'production';
const PARAM = '/production/settings/invite_proof_enabled';
const SSO_ARN = 'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Operator_0123456789abcdef/o1@example.com';
const IAM_USER_ARN = 'arn:aws:iam::111122223333:user/o1';
const V2 = '00000000-0000-4000-8000-000000000002';

// SSM giả: mỗi lần ghi tạo một phiên bản mới, LastModifiedUser là danh tính của phiên đang chạy lệnh (như SSM thật).
function fakeSsm(sessionArn: string, initial?: string) {
  const versions: { value: string; user: string }[] = initial === undefined ? [] : [{ value: initial, user: 'seed' }];
  const store: SwitchParameterStore = {
    get: async (name) => (name === PARAM ? versions.at(-1)?.value : undefined),
    put: async (name, value) => {
      expect(name).toBe(PARAM);
      versions.push({ value, user: sessionArn });
    },
  };
  return { store, versions };
}

function run(sessionArn: string, ssm: SwitchParameterStore, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
  const command = createInviteProofSwitchCommand({ session: async () => ({ arn: sessionArn }), ssm });
  return { out, err, code: runOpsCli(['invite-proof-switch', ...argv], [command], io) };
}

describe('lệnh invite-proof-switch (DSN-1/API-96, DSN-1/RZ-99)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'invite-proof-switch-'));
    copyFileSync(join(MIGRATIONS_DIR, '0008_release.sql'), join(dir, '0008_release.sql'));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await pool.query('TRUNCATE release, release_lock CASCADE');
  });

  it('DSN-1/RZ-99: khóa phát hành đang do một run giữ và bản ở live_check_failed, lệnh vẫn ghi được; release và release_lock không đổi', async () => {
    await pool.query("INSERT INTO release (id, version_id, digest, state, run_id) VALUES ($1, $2, $3, 'live_check_failed', '7001')", [
      V2,
      'c'.repeat(40),
      `sha256:${'a'.repeat(64)}`,
    ]);
    await pool.query("INSERT INTO release_lock (env, holder_run_id, kind) VALUES ($1, '7002', 'release')", [ENV]);
    const before = JSON.stringify([
      (await pool.query('SELECT * FROM release ORDER BY id')).rows,
      (await pool.query('SELECT * FROM release_lock ORDER BY env')).rows,
    ]);
    const ssm = fakeSsm(SSO_ARN, 'true');

    const result = run(SSO_ARN, ssm.store, ENV, 'off');

    expect(await result.code).toBe(0);
    expect(ssm.versions.at(-1)).toEqual({ value: 'false', user: SSO_ARN });
    const after = JSON.stringify([
      (await pool.query('SELECT * FROM release ORDER BY id')).rows,
      (await pool.query('SELECT * FROM release_lock ORDER BY env')).rows,
    ]);
    expect(after).toBe(before);
  });

  it('DSN-1/DEC-16: phiên AWS không có MFA (không phải phiên Identity Center) bị từ chối, không ghi SSM', async () => {
    const ssm = fakeSsm(IAM_USER_ARN, 'true');
    const result = run(IAM_USER_ARN, ssm.store, ENV, 'off');
    expect(await result.code).toBe(1);
    expect(ssm.versions).toHaveLength(1);
    expect(result.err.join('\n')).toMatch(/MFA/);
  });

  it('DSN-1/API-96: giá trị bằng giá trị hiện tại thì dừng, không ghi SSM', async () => {
    const ssm = fakeSsm(SSO_ARN, 'false');
    const result = run(SSO_ARN, ssm.store, ENV, 'off');
    expect(await result.code).toBe(0);
    expect(ssm.versions).toHaveLength(1);
  });

  it('DSN-1/RZ-99: không nhận actor làm tham số; cú pháp sai thì exit 2, không ghi', async () => {
    const ssm = fakeSsm(SSO_ARN, 'false');
    for (const argv of [[ENV, 'on', '--actor=o2'], [ENV, 'maybe'], ['on'], ['Prod!', 'on']]) {
      const result = run(SSO_ARN, ssm.store, ...argv);
      expect(await result.code).toBe(2);
    }
    expect(ssm.versions).toHaveLength(1);
  });
});
