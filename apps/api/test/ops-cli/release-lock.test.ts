import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { defaultCommands, runOpsCli, type CliIo } from '../../src/ops-cli/main';
import { PostgresReleaseLockRepository, type ReleaseLockStore } from '../../src/ops-cli/release/release-lock.repository';
import { PostgresReleaseRepository } from '../../src/ops-cli/release/release.repository';
import { createReleaseStateCommand } from '../../src/ops-cli/release/release-state.command';
import type { ReleaseState } from '../../src/ops-cli/release/release-state.machine';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// Giá trị thử, không phải mặc định: release.lock_stale_after không có mặc định (DSN-1/DM-45).
const STALE_AFTER = 900;
const DIGEST = `sha256:${'a'.repeat(64)}`;
const SHA = 'c'.repeat(40);
const ENV = 'production';
const V2 = '00000000-0000-4000-8000-000000000002';
const V3 = '00000000-0000-4000-8000-000000000003';
const V4 = '00000000-0000-4000-8000-000000000004';
const V5 = '00000000-0000-4000-8000-000000000005';

interface LockRow {
  env: string;
  holder_run_id: string;
  kind: string;
  acquired_at: Date;
  heartbeat_at: Date;
}

describe('khóa phát hành bền trên PostgreSQL (DSN-1/RZ-78, DSN-1/DM-45)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  const extraPools: Pool[] = [];

  const newPool = (): Pool => {
    const created = new Pool({ connectionString: database.connectionUri });
    extraPools.push(created);
    return created;
  };

  // Mỗi lần gọi là một lần chạy lệnh thật `ops-cli release-state ...` trên `on` (mỗi pool là một kết nối thật).
  function runner(
    on: Pool = pool,
    staleAfter: (() => number) | null = () => STALE_AFTER,
    wrapLocks: (locks: ReleaseLockStore) => ReleaseLockStore = (locks) => locks,
  ) {
    const out: string[] = [];
    const err: string[] = [];
    const logLines: string[] = [];
    const logger = createLogger({
      stream: new Writable({
        write(chunk, _encoding, done) {
          logLines.push(String(chunk));
          done();
        },
      }),
    });
    const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
    let opened = 0;
    const command = createReleaseStateCommand({
      open: () => {
        opened += 1;
        return {
          store: new PostgresReleaseRepository(on, logger),
          locks: wrapLocks(new PostgresReleaseLockRepository(on, logger)),
          close: async () => undefined,
        };
      },
      ...(staleAfter ? { lockStaleAfterSeconds: staleAfter } : {}),
      logger,
    });
    return {
      out,
      err,
      log: () => logLines.join(''),
      opened: () => opened,
      run: (...argv: string[]) => runOpsCli(['release-state', ...argv], [command], io),
    };
  }

  const insert = async (id: string, state: ReleaseState, runId: string): Promise<void> => {
    await pool.query('INSERT INTO release (id, version_id, digest, state, run_id) VALUES ($1, $2, $3, $4, $5)', [
      id,
      SHA,
      DIGEST,
      state,
      runId,
    ]);
  };

  const stateOf = async (id: string): Promise<string | undefined> =>
    (await pool.query<{ state: string }>('SELECT state FROM release WHERE id = $1', [id])).rows[0]?.state;

  const locks = async (): Promise<LockRow[]> =>
    (await pool.query<LockRow>('SELECT * FROM release_lock ORDER BY env')).rows;

  // Đặt dòng khóa trực tiếp; `ageSeconds` lùi heartbeat_at so với giờ DB (không sleep, không so đồng hồ máy chạy test).
  const seedLock = async (runId: string, kind = 'release', ageSeconds = 0, env = ENV): Promise<void> => {
    await pool.query(
      `INSERT INTO release_lock (env, holder_run_id, kind, acquired_at, heartbeat_at)
       VALUES ($1, $2, $3, now() - make_interval(secs => $4), now() - make_interval(secs => $4))`,
      [env, runId, kind, ageSeconds],
    );
  };

  // Seam của cửa sổ đua: sau lần kiểm holder ĐẦU TIÊN của một lệnh event, chạy `afterFirstCheck` (ví dụ nhả khóa như một lệnh
  // `end` đến giữa chừng) rồi mới để lệnh ghi. Không sleep: thứ tự do chính lời gọi quyết định.
  const lockLostAfterFirstCheck =
    (afterFirstCheck: () => Promise<unknown>) =>
    (inner: ReleaseLockStore): ReleaseLockStore => {
      let checks = 0;
      return {
        begin: (input) => inner.begin(input),
        heartbeat: (env, runId) => inner.heartbeat(env, runId),
        touchHolder: async (runId) => {
          const holder = await inner.touchHolder(runId);
          checks += 1;
          if (checks === 1) await afterFirstCheck();
          return checks === 1 ? holder : inner.touchHolder(runId);
        },
        failUnfinished: (runId) => inner.failUnfinished(runId),
        end: (env, runId) => inner.end(env, runId),
        abandon: (env, holderRunId) => inner.abandon(env, holderRunId),
      };
    };
  const releaseTheLock = () => pool.query('DELETE FROM release_lock');
  const LOST = 'release-state: run này không còn giữ khóa phát hành, bản vừa ghi đã bị đánh failed';

  const dumpReleases = async (): Promise<string> =>
    JSON.stringify((await pool.query('SELECT * FROM release ORDER BY id')).rows);
  const dumpLocks = async (): Promise<string> => JSON.stringify(await locks());

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'release-lock-'));
    copyFileSync(join(MIGRATIONS_DIR, '0008_release.sql'), join(dir, '0008_release.sql'));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await Promise.all(extraPools.map((extra) => extra.end()));
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await pool.query('TRUNCATE release, release_lock CASCADE');
  });

  describe('SPEC-4/AC-96 hai lần phát hành không chạy chen nhau', () => {
    it('SPEC-4/AC-96: v2 đang giữ khóa thì begin của v3 bị từ chối (exit 1), v2 chạy tiếp; v2 end xong thì v3 được nhận', async () => {
      const v2 = runner();
      expect(await v2.run('2001', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
      expect(await v2.run('2001', 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`)).toBe(0);
      const v2Id = v2.out[v2.out.length - 1]!.replace('release_id=', '');
      const before = await dumpLocks();

      const v3 = runner();
      expect(await v3.run('3001', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(v3.err).toEqual([
        'release-state: khóa phát hành đang được giữ và chưa quá hạn (release.lock_stale_after), lần này bị từ chối',
      ]);
      expect(await dumpLocks()).toBe(before);
      expect(await stateOf(v2Id)).toBe('built');
      // v2 chạy tiếp được: lệnh của v2 vẫn được nhận.
      expect(await v2.run('2001', v2Id, 'run_staging', '--staging-ok=true')).toBe(0);

      // v2 kết thúc: bản của nó đã live, lần phát hành xong rồi end nhả khóa.
      expect(await v2.run('2001', v2Id, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true')).toBe(0);
      expect(await v2.run('2001', 'end', `--env=${ENV}`)).toBe(0);
      expect(await locks()).toEqual([]);

      expect(await v3.run('3001', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
      expect((await locks()).map((row) => [row.env, row.holder_run_id, row.kind])).toEqual([[ENV, '3001', 'release']]);
    });

    it('SPEC-4/AC-96: hai begin đồng thời (mỗi lệnh một kết nối thật) trên bảng trống: đúng một thắng, khóa là của bên thắng', async () => {
      const a = runner(newPool());
      const b = runner(newPool());

      const [codeA, codeB] = await Promise.all([
        a.run('4001', 'begin', `--env=${ENV}`, '--kind=release'),
        b.run('4002', 'begin', `--env=${ENV}`, '--kind=release'),
      ]);

      expect([codeA, codeB].sort()).toEqual([0, 1]);
      const winner = codeA === 0 ? '4001' : '4002';
      expect((await locks()).map((row) => row.holder_run_id)).toEqual([winner]);
    });

    it('SPEC-4/AC-96: kind rollback và rerun_live_check cũng không chen vào khi một lần phát hành đang giữ khóa', async () => {
      await seedLock('5001', 'release');
      const t = runner();

      expect(await t.run('5002', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(1);
      expect(await t.run('5003', 'begin', `--env=${ENV}`, '--kind=rerun_live_check')).toBe(1);

      expect((await locks()).map((row) => row.holder_run_id)).toEqual(['5001']);
    });
  });

  describe('RZ-78: tiếp quản khóa quá hạn', () => {
    it('RZ-78: khóa còn heartbeat trong release.lock_stale_after thì không tiếp quản, không đổi gì', async () => {
      await seedLock('6001', 'release', STALE_AFTER - 60);
      await insert(V2, 'built', '6001');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };

      expect(await runner().run('6002', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(await dumpLocks()).toBe(before.locks);
      expect(await dumpReleases()).toBe(before.releases);
    });

    it('RZ-78: khóa quá hạn được begin kế tiếp tiếp quản; mọi bản built của holder cũ (nhiều dòng một run) bị đánh failed trong cùng giao dịch', async () => {
      await seedLock('6101', 'release', STALE_AFTER + 60);
      await insert(V2, 'built', '6101');
      await insert(V3, 'built', '6101');
      // Bản của run khác và bản live không bị đụng tới.
      await insert(V4, 'built', '6199');
      await insert(V5, 'live', '6101');
      const t = runner();

      expect(await t.run('6102', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);

      expect(await stateOf(V2)).toBe('failed');
      expect(await stateOf(V3)).toBe('failed');
      expect(await stateOf(V4)).toBe('built');
      expect(await stateOf(V5)).toBe('live');
      const [lock] = await locks();
      expect(lock).toMatchObject({ env: ENV, holder_run_id: '6102', kind: 'rollback' });
      const fresh = await pool.query<{ fresh: boolean }>(
        "SELECT heartbeat_at > now() - interval '1 minute' AND acquired_at > now() - interval '1 minute' AS fresh FROM release_lock",
      );
      expect(fresh.rows[0]?.fresh).toBe(true);
      expect(t.out).toContain('lock_taken_over=true');
    });

    it('RZ-78: tiếp quản kind release: bản built của holder cũ thành failed rồi kiểm DM-45 đạt nên begin được nhận', async () => {
      await seedLock('6201', 'release', STALE_AFTER + 1);
      await insert(V2, 'built', '6201');

      expect(await runner().run('6202', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);

      expect(await stateOf(V2)).toBe('failed');
      expect((await locks()).map((row) => row.holder_run_id)).toEqual(['6202']);
    });

    it('RZ-78: holder cũ có bản ở passed_staging thì không tiếp quản (Operator phải abandon): giao dịch rollback, khóa và bản built giữ nguyên', async () => {
      await seedLock('6301', 'release', STALE_AFTER + 60);
      await insert(V2, 'passed_staging', '6301');
      await insert(V3, 'built', '6301');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };
      const t = runner();

      expect(await t.run('6302', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(1);

      expect(t.err).toEqual(['release-state: khóa quá hạn nhưng bản của holder cũ ở passed_staging, Operator chạy abandon trước']);
      expect(await dumpLocks()).toBe(before.locks);
      expect(await dumpReleases()).toBe(before.releases);
    });

    it('RZ-78: tiếp quản nhưng kiểm DM-45 thất bại (còn live_check_failed) thì cả giao dịch rollback: khóa vẫn của holder cũ, bản built vẫn built', async () => {
      await seedLock('6401', 'release', STALE_AFTER + 60);
      await insert(V2, 'built', '6401');
      await insert(V3, 'live_check_failed', '6000');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };

      expect(await runner().run('6402', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(await dumpLocks()).toBe(before.locks);
      expect(await dumpReleases()).toBe(before.releases);
    });

    it('RZ-78: hai begin đồng thời cùng tiếp quản một khóa quá hạn: đúng một bên thắng', async () => {
      await seedLock('6501', 'release', STALE_AFTER + 60);
      await insert(V2, 'built', '6501');
      const a = runner(newPool());
      const b = runner(newPool());

      const [codeA, codeB] = await Promise.all([
        a.run('6502', 'begin', `--env=${ENV}`, '--kind=release'),
        b.run('6503', 'begin', `--env=${ENV}`, '--kind=release'),
      ]);

      expect([codeA, codeB].sort()).toEqual([0, 1]);
      expect((await locks()).map((row) => row.holder_run_id)).toEqual([codeA === 0 ? '6502' : '6503']);
      expect(await stateOf(V2)).toBe('failed');
    });

    it('RZ-78: ngưỡng lấy từ release.lock_stale_after (một ngưỡng ngắn hơn thì cùng khóa đó đã quá hạn)', async () => {
      await seedLock('6601', 'release', 120);

      expect(await runner(pool, () => 600).run('6602', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);
      expect(await runner(pool, () => 60).run('6602', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
    });

    it('RZ-78: khóa của môi trường khác là dòng khác (PRIMARY KEY env): không chặn nhau', async () => {
      await seedLock('6701', 'release', 0, 'staging');

      expect(await runner().run('6702', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);

      expect((await locks()).map((row) => [row.env, row.holder_run_id])).toEqual([
        [ENV, '6702'],
        ['staging', '6701'],
      ]);
    });
  });

  describe('SPEC-4/AC-105 và SPEC-4/AC-128: kiểm DM-45 của begin kind release', () => {
    it('SPEC-4/AC-105: v2 ở live_check_failed lúc 10:00 thì begin kind release của v3 bị từ chối, v2 vẫn live_check_failed, không để lại dòng khóa', async () => {
      await insert(V2, 'live_check_failed', '7001');
      const before = await dumpReleases();
      const t = runner();

      expect(await t.run('7002', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(t.err).toEqual([
        'release-state: còn bản phát hành ở built, passed_staging hoặc live_check_failed, lần phát hành mới bị từ chối',
      ]);
      expect(await stateOf(V2)).toBe('live_check_failed');
      expect(await dumpReleases()).toBe(before);
      expect(await locks()).toEqual([]);
    });

    it.each(['built', 'passed_staging'] as const)('SPEC-4/AC-105: bản còn ở %s cũng chặn begin kind release, không để lại dòng khóa', async (state) => {
      await insert(V2, state, '7101');

      expect(await runner().run('7102', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(await stateOf(V2)).toBe(state);
      expect(await locks()).toEqual([]);
    });

    it('SPEC-4/AC-105: bản live_check_failed không chặn begin kind rollback và rerun_live_check (hai đường gỡ lỗi)', async () => {
      await insert(V2, 'live_check_failed', '7201');

      expect(await runner().run('7202', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);
      expect(await runner().run('7202', 'end', `--env=${ENV}`)).toBe(0);
      expect(await runner().run('7203', 'begin', `--env=${ENV}`, '--kind=rerun_live_check')).toBe(0);

      expect(await stateOf(V2)).toBe('live_check_failed');
      expect((await locks()).map((row) => [row.holder_run_id, row.kind])).toEqual([['7203', 'rerun_live_check']]);
    });

    it('SPEC-4/AC-105: các bản live, failed, rolled_back, replaced không chặn begin kind release', async () => {
      await insert(V2, 'live', '7301');
      await insert(V3, 'failed', '7302');
      await insert(V4, 'rolled_back', '7303');
      await insert(V5, 'replaced', '7304');

      expect(await runner().run('7305', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
    });

    it('SPEC-4/AC-128: v2 ở live_check_failed, Operator rollback lúc 10:00 (v2 rolled_back) rồi end; begin kind release của v3 lúc 10:05 được nhận', async () => {
      await insert(V4, 'replaced', '8000');
      await pool.query("INSERT INTO release (id, version_id, digest, state, run_id, previous_release_id) VALUES ($1, $2, $3, 'live_check_failed', '8001', $4)", [
        V2,
        SHA,
        DIGEST,
        V4,
      ]);
      const operator = runner();
      expect(await operator.run('8002', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);
      expect(await operator.run('8002', V4, 'rollback')).toBe(0);
      expect(await stateOf(V2)).toBe('rolled_back');
      // Chưa end: lần phát hành v3 bị khóa chặn.
      expect(await runner().run('8003', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(await operator.run('8002', 'end', `--env=${ENV}`)).toBe(0);

      const v3 = runner();
      expect(await v3.run('8003', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
      expect(await stateOf(V2)).toBe('rolled_back');
      expect((await locks()).map((row) => row.holder_run_id)).toEqual(['8003']);
    });
  });

  describe('RZ-78: mọi lệnh của run kiểm holder_run_id rồi cập nhật heartbeat', () => {
    it('RZ-78: heartbeat của holder cập nhật heartbeat_at theo giờ DB và giữ nguyên acquired_at, holder, kind', async () => {
      await seedLock('9001', 'release', 300);
      const before = (await locks())[0] as LockRow;

      expect(await runner().run('9001', 'heartbeat', `--env=${ENV}`)).toBe(0);

      const after = (await locks())[0] as LockRow;
      expect(after.heartbeat_at.getTime()).toBeGreaterThan(before.heartbeat_at.getTime() + 250_000);
      expect(after.acquired_at.getTime()).toBe(before.acquired_at.getTime());
      expect([after.holder_run_id, after.kind]).toEqual(['9001', 'release']);
    });

    it('RZ-78: heartbeat của run không phải holder, hoặc môi trường không có khóa, bị từ chối (exit 1) và không đổi gì', async () => {
      await seedLock('9101', 'release', 300);
      const before = await dumpLocks();
      const t = runner();

      expect(await t.run('9102', 'heartbeat', `--env=${ENV}`)).toBe(1);
      expect(await t.run('9101', 'heartbeat', '--env=staging')).toBe(1);

      expect(t.err).toEqual(['release-state: run này không còn giữ khóa phát hành', 'release-state: run này không còn giữ khóa phát hành']);
      expect(await dumpLocks()).toBe(before);
    });

    it('RZ-78: run đã bị tiếp quản khóa không heartbeat được nữa', async () => {
      await seedLock('9201', 'release', STALE_AFTER + 60);
      expect(await runner().run('9202', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);

      expect(await runner().run('9201', 'heartbeat', `--env=${ENV}`)).toBe(1);

      expect((await locks()).map((row) => row.holder_run_id)).toEqual(['9202']);
    });

    it.each([
      ['built', (run: string) => [run, 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`]],
      ['run_staging', (run: string) => [run, V2, 'run_staging', '--staging-ok=true']],
      ['deploy_production', (run: string) => [run, V3, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true']],
      ['rerun_live_check', (run: string) => [run, V4, 'rerun_live_check', '--live-check-ok=true']],
      ['rollback', (run: string) => [run, V2, 'rollback']],
    ])('RZ-78: lệnh %s của run không giữ khóa bị từ chối (exit 1) và không ghi gì', async (_name, build) => {
      await insert(V2, 'built', '9301');
      await insert(V3, 'passed_staging', '9301');
      await insert(V4, 'live_check_failed', '9300');
      await seedLock('9399', 'release');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };
      const t = runner();

      expect(await t.run(...build('9302'))).toBe(1);

      expect(t.err).toEqual(['release-state: run này không còn giữ khóa phát hành']);
      expect(t.out).toEqual([]);
      expect(await dumpReleases()).toBe(before.releases);
      expect(await dumpLocks()).toBe(before.locks);
    });

    it('RZ-78: lệnh của holder được nhận và cập nhật heartbeat_at', async () => {
      await seedLock('9401', 'release', 300);
      await insert(V2, 'built', '9401');
      const before = (await locks())[0] as LockRow;

      expect(await runner().run('9401', V2, 'run_staging', '--staging-ok=true')).toBe(0);

      expect(await stateOf(V2)).toBe('passed_staging');
      const after = (await locks())[0] as LockRow;
      expect(after.heartbeat_at.getTime()).toBeGreaterThan(before.heartbeat_at.getTime() + 250_000);
    });

    it('RZ-78: run bị tiếp quản (bản built của nó đã failed) gọi lệnh event bị từ chối, trạng thái không đổi', async () => {
      await seedLock('9501', 'release', STALE_AFTER + 60);
      await insert(V2, 'built', '9501');
      expect(await runner().run('9502', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);
      const before = await dumpReleases();

      expect(await runner().run('9501', V2, 'run_staging', '--staging-ok=true')).toBe(1);

      expect(await dumpReleases()).toBe(before);
    });
  });

  describe('RZ-78: lệnh event đến muộn sau khi khóa đã nhả (cửa sổ giữa lần kiểm holder và lần ghi)', () => {
    it('RZ-78: built đến muộn (khóa bị nhả sau lần kiểm holder đầu, trước lần ghi) exit 1, dòng built vừa tạo ở failed (không mồ côi) và begin kind release kế tiếp được nhận', async () => {
      await seedLock('3101');
      const t = runner(pool, () => STALE_AFTER, lockLostAfterFirstCheck(releaseTheLock));

      expect(await t.run('3101', 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`)).toBe(1);

      expect(t.err).toEqual([LOST]);
      expect(t.out).toEqual([]);
      const rows = await pool.query<{ state: string; run_id: string }>('SELECT state, run_id FROM release');
      expect(rows.rows).toEqual([{ state: 'failed', run_id: '3101' }]);
      expect(await locks()).toEqual([]);
      expect(await runner().run('3102', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
    });

    it('RZ-78: run_staging đến muộn: bản vừa sang passed_staging bị đánh failed, bản live_check_failed và bản của run khác không bị đụng, exit 1', async () => {
      await seedLock('3201');
      await insert(V2, 'built', '3201');
      await insert(V3, 'live_check_failed', '3201');
      await insert(V4, 'built', '3299');
      const t = runner(pool, () => STALE_AFTER, lockLostAfterFirstCheck(releaseTheLock));

      expect(await t.run('3201', V2, 'run_staging', '--staging-ok=true')).toBe(1);

      expect(t.err).toEqual([LOST]);
      expect(t.out).toEqual([]);
      expect(await stateOf(V2)).toBe('failed');
      expect(await stateOf(V3)).toBe('live_check_failed');
      expect(await stateOf(V4)).toBe('built');
    });

    it('RZ-78: lệnh event của holder còn khóa ở cả hai lần kiểm thì giữ nguyên kết quả (không bị đánh failed)', async () => {
      await seedLock('3301');
      const t = runner(pool, () => STALE_AFTER, lockLostAfterFirstCheck(async () => undefined));

      expect(await t.run('3301', 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`)).toBe(0);

      expect((await pool.query<{ state: string }>('SELECT state FROM release')).rows).toEqual([{ state: 'built' }]);
      expect(t.out).toHaveLength(1);
    });
  });

  describe('RZ-78: end nhả khóa của đúng run và đánh failed bản dở của run đó', () => {
    it('RZ-78: end chỉ xóa dòng khóa của chính run (WHERE env AND holder_run_id): run không phải holder bị từ chối, khóa và bản của run khác nguyên vẹn', async () => {
      await seedLock('1101', 'release');
      await insert(V2, 'built', '1101');
      await insert(V3, 'built', '1102');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };
      const t = runner();

      expect(await t.run('1102', 'end', `--env=${ENV}`)).toBe(1);

      expect(t.err).toEqual(['release-state: run này không còn giữ khóa phát hành']);
      expect(await dumpLocks()).toBe(before.locks);
      expect(await dumpReleases()).toBe(before.releases);
    });

    it('RZ-78: end của holder đánh failed mọi dòng built và passed_staging của run (kể cả nhiều dòng), để nguyên bản live, live_check_failed, của run khác, rồi nhả khóa', async () => {
      await seedLock('1201', 'release');
      await insert(V2, 'built', '1201');
      await insert(V3, 'built', '1201');
      await insert(V4, 'passed_staging', '1201');
      await insert(V5, 'live', '1201');
      await insert('00000000-0000-4000-8000-000000000006', 'live_check_failed', '1201');
      await insert('00000000-0000-4000-8000-000000000007', 'built', '1299');
      const t = runner();

      expect(await t.run('1201', 'end', `--env=${ENV}`)).toBe(0);

      expect(await stateOf(V2)).toBe('failed');
      expect(await stateOf(V3)).toBe('failed');
      expect(await stateOf(V4)).toBe('failed');
      expect(await stateOf(V5)).toBe('live');
      expect(await stateOf('00000000-0000-4000-8000-000000000006')).toBe('live_check_failed');
      expect(await stateOf('00000000-0000-4000-8000-000000000007')).toBe('built');
      expect(await locks()).toEqual([]);
      expect(t.out).toContain('failed_releases=3');
    });

    it('RZ-78: end khi lần phát hành đã xong (bản live) nhả khóa và không đổi bản nào', async () => {
      await seedLock('1301', 'release');
      await insert(V2, 'live', '1301');
      const before = await dumpReleases();

      expect(await runner().run('1301', 'end', `--env=${ENV}`)).toBe(0);

      expect(await dumpReleases()).toBe(before);
      expect(await locks()).toEqual([]);
    });
  });

  describe('RZ-78: abandon <env> <holder_run_id> (Operator)', () => {
    it('RZ-78: abandon đánh failed mọi bản built và passed_staging của holder, để nguyên live_check_failed, xóa dòng khóa (kể cả khi chưa quá hạn)', async () => {
      await seedLock('1401', 'release');
      await insert(V2, 'built', '1401');
      await insert(V3, 'passed_staging', '1401');
      await insert(V4, 'live_check_failed', '1401');
      await insert(V5, 'built', '1499');
      const t = runner();

      expect(await t.run('abandon', ENV, '1401')).toBe(0);

      expect(await stateOf(V2)).toBe('failed');
      expect(await stateOf(V3)).toBe('failed');
      expect(await stateOf(V4)).toBe('live_check_failed');
      expect(await stateOf(V5)).toBe('built');
      expect(await locks()).toEqual([]);
      expect(t.out).toContain('failed_releases=2');
    });

    it('RZ-78: abandon với holder_run_id khác dòng khóa hiện có, hoặc môi trường không có khóa, là exit 1 và không đổi gì', async () => {
      await seedLock('1501', 'release');
      await insert(V2, 'built', '1501');
      const before = { locks: await dumpLocks(), releases: await dumpReleases() };
      const t = runner();

      expect(await t.run('abandon', ENV, '1502')).toBe(1);
      expect(await t.run('abandon', 'staging', '1501')).toBe(1);

      expect(t.err).toEqual([
        'release-state: không có khóa của môi trường này với holder_run_id đã nêu',
        'release-state: không có khóa của môi trường này với holder_run_id đã nêu',
      ]);
      expect(await dumpLocks()).toBe(before.locks);
      expect(await dumpReleases()).toBe(before.releases);
    });

    it('RZ-78: sau abandon một begin kind release mới được nhận (bản passed_staging của holder cũ đã gỡ)', async () => {
      await seedLock('1601', 'release', STALE_AFTER + 60);
      await insert(V2, 'passed_staging', '1601');
      expect(await runner().run('1602', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);

      expect(await runner().run('abandon', ENV, '1601')).toBe(0);

      expect(await runner().run('1602', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
    });
  });

  describe('RZ-78: hai bản cùng live (lỗi dữ liệu)', () => {
    it('RZ-78: khóa không đọc hay sửa bản live: begin/end/abandon chạy bình thường và không đổi hai bản live; rollback vẫn bị từ chối (kho lỗi) cho tới khi sửa tay', async () => {
      await insert(V2, 'live', '1701');
      await insert(V3, 'live', '1702');
      const before = await dumpReleases();

      expect(await runner().run('1703', 'begin', `--env=${ENV}`, '--kind=rollback')).toBe(0);
      const t = runner();
      expect(await t.run('1703', V4, 'rollback')).toBe(1);
      expect(await t.run('1703', 'end', `--env=${ENV}`)).toBe(0);
      expect(await runner().run('1704', 'begin', `--env=${ENV}`, '--kind=release')).toBe(0);
      expect(await runner().run('abandon', ENV, '1704')).toBe(0);

      expect(await dumpReleases()).toBe(before);
    });
  });

  describe('cấu hình và đầu vào', () => {
    it('RZ-78: thiếu release.lock_stale_after (không có nguồn, hoặc nguồn ném lỗi, hoặc giá trị không phải số dương) thì begin exit 1, không lấy khóa (fail-closed)', async () => {
      const missing = runner(pool, null);
      const throwing = runner(pool, () => {
        throw new Error('postgres://user:s3cret@db/x');
      });
      const invalid = [runner(pool, () => Number.NaN), runner(pool, () => 0), runner(pool, () => -5), runner(pool, () => Infinity)];

      for (const t of [missing, throwing, ...invalid]) {
        expect(await t.run('1801', 'begin', `--env=${ENV}`, '--kind=release')).toBe(1);
        expect(t.err).toEqual(['release-state: thiếu hoặc sai khóa cấu hình release.lock_stale_after (CONFIG_FILE), không lấy khóa']);
        expect(`${t.err.join('')}${t.log()}`).not.toContain('s3cret');
      }
      expect(await locks()).toEqual([]);
    });

    it('RZ-78: defaultCommands đọc release.lock_stale_after từ CONFIG_FILE; thiếu CONFIG_FILE thì begin exit 1 và không lấy khóa', async () => {
      const file = join(dir, 'config.yaml');
      writeFileSync(
        file,
        ['ops:', '  mailbox: ops@example.test', 'release:', '  lock_stale_after: 15m', 'web:', '  origin: https://app.example.test', 'http:', '  body_limit_bytes: 1048576', 'gmail_push:', '  oidc_audience: https://app.example.test/internal/gmail/push', '  oidc_service_account: push@example.test', 'mail:', '  signing_key_param: /test/secrets/mail-signing-key', '  temp_dir: /tmp/mail-alias', ''].join('\n'),
      );
      const silent = createLogger({ stream: new Writable({ write: (_chunk, _encoding, done) => done() }) });
      const commands = (env: Record<string, string | undefined>) => defaultCommands(env, undefined, silent);
      const io: CliIo = { out: () => undefined, err: () => undefined };

      expect(
        await runOpsCli(['release-state', '1901', 'begin', `--env=${ENV}`, '--kind=release'], commands({ DATABASE_URL: database.connectionUri }), io),
      ).toBe(1);
      expect(await locks()).toEqual([]);

      expect(
        await runOpsCli(
          ['release-state', '1901', 'begin', `--env=${ENV}`, '--kind=release'],
          commands({ DATABASE_URL: database.connectionUri, CONFIG_FILE: file }),
          io,
        ),
      ).toBe(0);
      expect((await locks()).map((row) => row.holder_run_id)).toEqual(['1901']);
      // 900 giây từ `15m`: khóa vừa lấy không quá hạn nên run khác bị từ chối.
      expect(
        await runOpsCli(
          ['release-state', '1902', 'begin', `--env=${ENV}`, '--kind=release'],
          commands({ DATABASE_URL: database.connectionUri, CONFIG_FILE: file }),
          io,
        ),
      ).toBe(1);
    });

    it.each([
      ['thiếu --kind', ['1', 'begin', '--env=production']],
      ['thiếu --env', ['1', 'begin', '--kind=release']],
      ['kind lạ', ['1', 'begin', '--env=production', '--kind=deploy']],
      ['cờ lặp', ['1', 'begin', '--env=production', '--env=production', '--kind=release']],
      ['cờ lạ', ['1', 'begin', '--env=production', '--kind=release', '--force=true']],
      ['env không hợp lệ', ['1', 'begin', '--env=Production;DROP', '--kind=release']],
      ['run_id không phải số', ['abc', 'begin', '--env=production', '--kind=release']],
      ['heartbeat thiếu --env', ['1', 'heartbeat']],
      ['heartbeat thừa cờ', ['1', 'heartbeat', '--env=production', '--kind=release']],
      ['end thiếu --env', ['1', 'end']],
      ['abandon thiếu holder', ['abandon', 'production']],
      ['abandon thừa đối số', ['abandon', 'production', '1', 'x']],
      ['abandon holder không phải số', ['abandon', 'production', 'abc']],
      ['abandon env không hợp lệ', ['abandon', 'Prod uction', '1']],
    ])('RZ-78: %s thì exit 2, in cú pháp và không mở kho', async (_label, argv) => {
      const t = runner();

      expect(await t.run(...argv)).toBe(2);

      expect(t.opened()).toBe(0);
      expect(t.err.join('\n')).toContain('Usage: ops-cli release-state');
      expect(t.err.join('\n')).toContain('begin --env=');
      expect(t.err.join('\n')).toContain('abandon <env> <holder_run_id>');
    });

    it('RZ-78: kho khóa lỗi thì exit 1 với câu cố định; màn hình và log không lộ run_id, chuỗi kết nối hay chi tiết lỗi', async () => {
      const broken = new Pool({ connectionString: 'postgres://user:s3cret@127.0.0.1:1/x', connectionTimeoutMillis: 500 });
      extraPools.push(broken);
      const t = runner(broken);

      for (const argv of [
        ['1999', 'begin', `--env=${ENV}`, '--kind=release'],
        ['1999', 'heartbeat', `--env=${ENV}`],
        ['1999', 'end', `--env=${ENV}`],
        ['abandon', ENV, '1999'],
      ]) {
        expect(await t.run(...argv)).toBe(1);
      }

      expect(t.err).toEqual(Array(4).fill('release-state: kho bản ghi lỗi'));
      const seen = `${t.err.join('')}${t.log()}`;
      expect(seen).not.toContain('s3cret');
      expect(seen).not.toContain('1999');
    });

    it('RZ-78: lệnh thành công hay bị từ chối không ghi run_id vào log', async () => {
      const t = runner();

      await t.run('2999', 'begin', `--env=${ENV}`, '--kind=release');
      await t.run('2998', 'begin', `--env=${ENV}`, '--kind=release');
      await t.run('2999', 'heartbeat', `--env=${ENV}`);
      await t.run('2999', 'end', `--env=${ENV}`);

      expect(t.log()).not.toMatch(/2999|2998/);
    });
  });
});
