import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { defaultCommands, runOpsCli, type CliIo } from '../../src/ops-cli/main';
import {
  PostgresReleaseRepository,
  type BuiltReleaseInput,
  type ReleaseStore,
  type ReleaseVersion,
} from '../../src/ops-cli/release/release.repository';
import type { ReleaseLockStore } from '../../src/ops-cli/release/release-lock.repository';
import { createReleaseStateCommand } from '../../src/ops-cli/release/release-state.command';
import {
  ReleaseStateMachine,
  ReleaseTransitionError,
  type ReleaseChange,
  type ReleaseRecord,
  type ReleaseRepository,
  type ReleaseState,
} from '../../src/ops-cli/release/release-state.machine';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const DIGEST = `sha256:${'a'.repeat(64)}`;
const OTHER_DIGEST = `sha256:${'b'.repeat(64)}`;
const SHA = 'c'.repeat(40);
const PREVIOUS_SHA = 'e'.repeat(40);
const RUN = '9876543210';
const UUID_A = '00000000-0000-4000-8000-00000000000a';
const UUID_B = '00000000-0000-4000-8000-00000000000b';
const UUID_C = '00000000-0000-4000-8000-00000000000c';
const UUID_MISSING = '00000000-0000-4000-8000-0000000000ff';

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      logLines.push(String(chunk));
      done();
    },
  });
  const io: CliIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
  return {
    io,
    out,
    err,
    logger: createLogger({ stream }),
    log: () => logLines.join(''),
    logged: () => logLines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

// Khóa phát hành giả: mọi run đều là holder, để test của TK-33 chỉ kiểm máy trạng thái và lệnh. Việc kiểm holder_run_id của
// TK-34 (DSN-1/RZ-78) được test thật trên PostgreSQL ở release-lock.test.ts.
const holderLocks: ReleaseLockStore = {
  begin: async () => ({ acquired: true, takenOver: false, failedReleases: 0 }),
  heartbeat: async () => true,
  touchHolder: async () => true,
  failUnfinished: async () => 0,
  end: async () => ({ released: true, failedReleases: 0 }),
  abandon: async () => ({ released: true, failedReleases: 0 }),
};

// Kho giả trong bộ nhớ (mẫu của test máy trạng thái), thêm createBuilt.
class MemoryReleaseStore implements ReleaseStore {
  readonly records = new Map<string, ReleaseRecord>();
  readonly built: BuiltReleaseInput[] = [];
  failOn: 'find' | 'findLive' | 'findLiveCheckFailed' | 'findDigest' | 'apply' | 'createBuilt' | null = null;
  closed = 0;
  opened = 0;
  nextId = UUID_C;

  add(id: string, state: ReleaseState, previousReleaseId: string | null = null, rolledBackOnce = false): void {
    this.records.set(id, { id, state, previousReleaseId, rolledBackOnce });
  }

  private maybeFail(method: string): void {
    if (this.failOn === method) throw new Error(`lỗi kho ${DIGEST} postgres://user:s3cret@db/x`);
  }

  async find(id: string): Promise<ReleaseRecord | null> {
    this.maybeFail('find');
    return this.records.get(id) ?? null;
  }

  async findLive(): Promise<ReleaseRecord | null> {
    this.maybeFail('findLive');
    return [...this.records.values()].find((record) => record.state === 'live') ?? null;
  }

  async findLiveCheckFailed(): Promise<ReleaseRecord | null> {
    this.maybeFail('findLiveCheckFailed');
    return [...this.records.values()].find((record) => record.state === 'live_check_failed') ?? null;
  }

  async apply(changes: readonly ReleaseChange[]): Promise<boolean> {
    this.maybeFail('apply');
    for (const change of changes) if (this.records.get(change.id)?.state !== change.from) return false;
    for (const change of changes) {
      const record = this.records.get(change.id) as ReleaseRecord;
      record.state = change.to;
      if (change.previousReleaseId !== undefined) record.previousReleaseId = change.previousReleaseId;
      if (change.rolledBackOnce !== undefined) record.rolledBackOnce = change.rolledBackOnce;
    }
    return true;
  }

  // Version và digest của từng bản (mặc định SHA, DIGEST); đặt riêng để phân biệt bản trước với bản đang phục vụ.
  readonly versions = new Map<string, ReleaseVersion>();

  async findDigest(id: string): Promise<ReleaseVersion | null> {
    this.maybeFail('findDigest');
    if (!this.records.has(id)) return null;
    return this.versions.get(id) ?? { versionId: SHA, digest: DIGEST };
  }

  async createBuilt(input: BuiltReleaseInput): Promise<string> {
    this.maybeFail('createBuilt');
    this.built.push(input);
    this.add(this.nextId, 'built');
    return this.nextId;
  }

  snapshot(): string {
    return JSON.stringify([...this.records.values()]);
  }
}

function setup(store: MemoryReleaseStore) {
  const cap = capture();
  const command = createReleaseStateCommand({
    open: () => {
      store.opened += 1;
      return {
        store,
        locks: holderLocks,
        close: async () => {
          store.closed += 1;
        },
      };
    },
    logger: cap.logger,
  });
  return { ...cap, run: (argv: string[]) => runOpsCli(['release-state', ...argv], [command], cap.io) };
}

describe('lệnh release-state với kho giả', () => {
  it('API-97: event built tạo bản ghi built từ run_id, version_id và digest rồi in release_id, exit 0', async () => {
    const store = new MemoryReleaseStore();
    const t = setup(store);

    const code = await t.run([RUN, 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`]);

    expect(code).toBe(0);
    expect(store.built).toEqual([{ runId: RUN, versionId: SHA, digest: DIGEST }]);
    expect(t.out).toEqual([`release_id=${UUID_C}`]);
    expect(t.err).toEqual([]);
    expect(store.closed).toBe(1);
  });

  it('API-97: run_staging đưa built sang passed_staging khi staging_ok, sang failed khi không', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'built');
    store.add(UUID_B, 'built');
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'run_staging', '--staging-ok=true'])).toBe(0);
    expect(await t.run([RUN, UUID_B, 'run_staging', '--staging-ok=false'])).toBe(0);

    expect(store.records.get(UUID_A)?.state).toBe('passed_staging');
    expect(store.records.get(UUID_B)?.state).toBe('failed');
    expect(t.out).toEqual(['from_state=built', 'to_state=passed_staging', 'from_state=built', 'to_state=failed']);
  });

  it('API-97: deploy_production ghi previous_release_id là bản đang live và đổi bản đó sang replaced', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'live');
    store.add(UUID_B, 'passed_staging');
    const t = setup(store);

    const code = await t.run([RUN, UUID_B, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true']);

    expect(code).toBe(0);
    expect(store.records.get(UUID_B)).toMatchObject({ state: 'live', previousReleaseId: UUID_A });
    expect(store.records.get(UUID_A)?.state).toBe('replaced');
  });

  it('API-97: rerun_live_check đưa live_check_failed về live khi live_check_ok', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    store.add(UUID_B, 'live_check_failed', UUID_A);
    const t = setup(store);

    expect(await t.run([RUN, UUID_B, 'rerun_live_check', '--live-check-ok=true'])).toBe(0);

    expect(store.records.get(UUID_B)?.state).toBe('live');
    expect(store.records.get(UUID_A)?.state).toBe('replaced');
  });

  it('API-97: rollback nhận release_id đích, tự tìm bản đang phục vụ, đặt rolled_back_once trên bản đích khi rollback từ live', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    store.add(UUID_B, 'live', UUID_A);
    store.versions.set(UUID_A, { versionId: PREVIOUS_SHA, digest: OTHER_DIGEST });
    const t = setup(store);

    const code = await t.run([RUN, UUID_A, 'rollback']);

    expect(code).toBe(0);
    expect(store.records.get(UUID_B)?.state).toBe('rolled_back');
    expect(store.records.get(UUID_A)).toMatchObject({ state: 'live', rolledBackOnce: true });
    // key=value để chuyển thẳng vào $GITHUB_OUTPUT; TK-44 triển khai lại bản trước bằng version_id và digest này.
    expect(t.out).toEqual([
      'from_state=live',
      'to_state=rolled_back',
      `restored_release_id=${UUID_A}`,
      `restored_version_id=${PREVIOUS_SHA}`,
      `restored_digest=${OTHER_DIGEST}`,
    ]);
    // version_id và digest được in ra stdout nhưng không vào log.
    expect(t.log()).not.toContain(OTHER_DIGEST);
    expect(t.log()).not.toContain(PREVIOUS_SHA);
  });

  it('API-97: rollback khi có bản live_check_failed thì bản đang phục vụ là bản đó, không đặt rolled_back_once', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    store.add(UUID_B, 'live_check_failed', UUID_A);
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'rollback'])).toBe(0);

    expect(store.records.get(UUID_B)?.state).toBe('rolled_back');
    expect(store.records.get(UUID_A)).toMatchObject({ state: 'live', rolledBackOnce: false });
  });

  it('API-97: rollback khi bản live_check_failed còn bản trước ở live thì chọn bản live_check_failed làm bản đang phục vụ, bản trước giữ live', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'live');
    store.add(UUID_B, 'live_check_failed', UUID_A);
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'rollback'])).toBe(0);

    expect(store.records.get(UUID_B)?.state).toBe('rolled_back');
    expect(store.records.get(UUID_A)).toMatchObject({ state: 'live', rolledBackOnce: false });
  });

  it('API-97: không đọc được version_id và digest của bản đích thì rollback exit 1 và chưa đổi gì (đọc trước khi ghi)', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    store.add(UUID_B, 'live', UUID_A);
    store.failOn = 'findDigest';
    const before = store.snapshot();
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'rollback'])).toBe(1);

    expect(store.snapshot()).toBe(before);
    expect(t.out).toEqual([]);
    expect(t.err).toEqual(['release-state: kho bản ghi lỗi']);
  });

  it('API-97: rollback với release_id không tồn tại thì exit 1 và chưa đổi gì', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    store.add(UUID_B, 'live', UUID_A);
    const before = store.snapshot();
    const t = setup(store);

    expect(await t.run([RUN, UUID_MISSING, 'rollback'])).toBe(1);

    expect(store.snapshot()).toBe(before);
  });

  it('API-97: rollback không có bản đang phục vụ thì exit 1 và không đổi gì', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'replaced');
    const before = store.snapshot();
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'rollback'])).toBe(1);

    expect(store.snapshot()).toBe(before);
    expect(t.err).toEqual(['release-state: không tìm thấy bản phát hành']);
  });

  it('API-97: event bị lưới từ chối thì exit 1, kho không đổi và thông báo là câu cố định', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'live');
    const before = store.snapshot();
    const t = setup(store);

    const code = await t.run([RUN, UUID_A, 'run_staging', '--staging-ok=true']);

    expect(code).toBe(1);
    expect(store.snapshot()).toBe(before);
    expect(t.err).toEqual(['release-state: lưới trạng thái từ chối sự kiện này ở trạng thái hiện tại']);
    expect(t.out).toEqual([]);
    expect(store.closed).toBe(1);
  });

  it('API-97: bản phát hành không tồn tại thì exit 1', async () => {
    const store = new MemoryReleaseStore();
    const t = setup(store);

    expect(await t.run([RUN, UUID_MISSING, 'run_staging', '--staging-ok=true'])).toBe(1);

    expect(t.err).toEqual(['release-state: không tìm thấy bản phát hành']);
  });

  it('API-97: bản ghi bị đổi bởi lần ghi khác thì exit 1 với concurrent_change', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'built');
    store.apply = async () => false;
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'run_staging', '--staging-ok=true'])).toBe(1);

    expect(t.err).toEqual(['release-state: bản phát hành vừa bị đổi bởi một lần ghi khác']);
  });

  it('API-97: usage chỉ nêu các cờ có thật (không có --guard)', async () => {
    const t = setup(new MemoryReleaseStore());

    expect(await runOpsCli([], [createReleaseStateCommand({ open: () => { throw new Error('x'); }, logger: t.logger })], t.io)).toBe(2);

    const usage = t.err.join('\n');
    for (const flag of ['--version-id', '--digest', '--staging-ok', '--deploy-ok', '--live-check-ok']) expect(usage).toContain(flag);
    expect(usage).not.toContain('--guard');
  });

  it('API-97: newer_release_live là sự kiện nội bộ của máy, lệnh không nhận (dùng sai, exit 2)', async () => {
    const store = new MemoryReleaseStore();
    store.add(UUID_A, 'live');
    const before = store.snapshot();
    const t = setup(store);

    expect(await t.run([RUN, UUID_A, 'newer_release_live'])).toBe(2);

    expect(store.snapshot()).toBe(before);
    expect(store.opened).toBe(0);
  });

  describe.each([
    ['thiếu tham số', []],
    ['thiếu event', [RUN, UUID_A]],
    ['run_id không phải số', ['run-1', UUID_A, 'run_staging', '--staging-ok=true']],
    ['run_id quá dài', ['1'.repeat(21), UUID_A, 'run_staging', '--staging-ok=true']],
    ['release_id không phải uuid', [RUN, 'not-a-uuid', 'run_staging', '--staging-ok=true']],
    ['event lạ', [RUN, UUID_A, 'explode']],
    ['thiếu guard', [RUN, UUID_A, 'run_staging']],
    ['guard không phải true hoặc false', [RUN, UUID_A, 'run_staging', '--staging-ok=yes']],
    ['guard lặp', [RUN, UUID_A, 'run_staging', '--staging-ok=true', '--staging-ok=false']],
    ['guard của event khác', [RUN, UUID_A, 'run_staging', '--staging-ok=true', '--deploy-ok=true']],
    ['deploy_ok true thiếu live_check_ok', [RUN, UUID_A, 'deploy_production', '--deploy-ok=true']],
    ['tham số vị trí thừa', [RUN, UUID_A, 'run_staging', 'extra', '--staging-ok=true']],
    ['cờ lạ', [RUN, UUID_A, 'rollback', '--force=true']],
    ['built thiếu digest', [RUN, 'built', `--version-id=${SHA}`]],
    ['built digest sai định dạng', [RUN, 'built', `--version-id=${SHA}`, `--digest=sha256:${'a'.repeat(63)}`]],
    ['built digest chữ hoa', [RUN, 'built', `--version-id=${SHA}`, `--digest=sha256:${'A'.repeat(64)}`]],
    ['built version_id sai định dạng', [RUN, 'built', '--version-id=main', `--digest=${DIGEST}`]],
    ['built kèm release_id', [RUN, UUID_A, 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`]],
  ] as const)('dùng sai: %s', (_label, argv) => {
    it('API-97: exit 2, in cú pháp và không mở kho', async () => {
      const store = new MemoryReleaseStore();
      const t = setup(store);

      expect(await t.run([...argv])).toBe(2);

      expect(store.opened).toBe(0);
      expect(store.built).toEqual([]);
      expect(t.err.length).toBeGreaterThan(0);
      expect(t.out).toEqual([]);
    });
  });

  it('API-97: kho lỗi thì exit 1, thông báo cố định, đóng kho, và màn hình lẫn log của lệnh không lộ digest, run_id hay chuỗi kết nối', async () => {
    for (const method of ['find', 'findLive', 'apply', 'createBuilt'] as const) {
      const store = new MemoryReleaseStore();
      store.add(UUID_A, 'live');
      store.add(UUID_B, 'passed_staging');
      store.failOn = method;
      const t = setup(store);
      const argv =
        method === 'createBuilt'
          ? [RUN, 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`]
          : [RUN, UUID_B, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true'];

      const code = await t.run(argv);

      expect(code, method).toBe(1);
      expect(t.err, method).toEqual(['release-state: kho bản ghi lỗi']);
      expect(store.closed, method).toBe(1);
      const everything = `${t.err.join('\n')}${t.log()}${t.out.join('\n')}`;
      for (const secret of [DIGEST, RUN, 's3cret', 'postgres://']) expect(everything, method).not.toContain(secret);
    }
  });

  it('API-97: thành công hay bị từ chối đều không ghi digest, version_id hay run_id vào log (chạy lệnh thật với đối số chứa chúng)', async () => {
    const store = new MemoryReleaseStore();
    store.nextId = UUID_A;
    store.add(UUID_B, 'replaced');
    store.add(UUID_C, 'live', UUID_B);
    store.versions.set(UUID_B, { versionId: PREVIOUS_SHA, digest: OTHER_DIGEST });
    const t = setup(store);

    expect(await t.run([RUN, 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`])).toBe(0);
    expect(await t.run([RUN, UUID_A, 'run_staging', '--staging-ok=true'])).toBe(0);
    expect(await t.run([RUN, UUID_B, 'rollback'])).toBe(0);
    expect(await t.run([RUN, UUID_C, 'run_staging', '--staging-ok=true'])).toBe(1);

    expect(t.log()).not.toBe('');
    for (const value of [DIGEST, OTHER_DIGEST, SHA, PREVIOUS_SHA, RUN]) expect(t.log()).not.toContain(value);
  });

  it('API-97: không dựng được kết nối kho thì exit 1 với thông báo cố định', async () => {
    const cap = capture();
    const command = createReleaseStateCommand({
      open: () => {
        throw new Error('Thiếu DATABASE_URL postgres://user:s3cret@db/x');
      },
      logger: cap.logger,
    });

    const code = await runOpsCli(['release-state', RUN, UUID_A, 'run_staging', '--staging-ok=true'], [command], cap.io);

    expect(code).toBe(1);
    expect(cap.err).toEqual(['release-state: không dựng được kết nối tới kho bản ghi, kiểm tra DATABASE_URL']);
    expect(`${cap.err.join('')}${cap.log()}`).not.toContain('s3cret');
  });

  it('API-97: defaultCommands đăng ký release-state; thiếu DATABASE_URL thì exit 1, không sập', async () => {
    const cap = capture();

    const code = await runOpsCli(
      ['release-state', RUN, UUID_A, 'run_staging', '--staging-ok=true'],
      defaultCommands({}, undefined, cap.logger),
      cap.io,
    );

    expect(code).toBe(1);
    expect(cap.err).toEqual(['release-state: không dựng được kết nối tới kho bản ghi, kiểm tra DATABASE_URL']);
  });
});

// Chỉ áp tệp 0008_release.sql (chép sang thư mục riêng) để test không phụ thuộc migration khác.
describe('kho release trên PostgreSQL (DSN-1/DM-36, DSN-1/DM-45)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  const extraPools: Pool[] = [];

  const newPool = (): Pool => {
    const created = new Pool({ connectionString: database.connectionUri });
    extraPools.push(created);
    return created;
  };

  const insert = async (id: string, state: ReleaseState, previous: string | null = null, once = false): Promise<void> => {
    await pool.query(
      'INSERT INTO release (id, version_id, digest, state, run_id, previous_release_id, rolled_back_once) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, `v-${id.slice(-1)}`, DIGEST, state, '1001', previous, once],
    );
  };

  const row = async (id: string) =>
    (
      await pool.query<{ state: string; previous_release_id: string | null; rolled_back_once: boolean; digest: string; run_id: string }>(
        'SELECT state, previous_release_id, rolled_back_once, digest, run_id FROM release WHERE id = $1',
        [id],
      )
    ).rows[0];

  const dump = async (): Promise<string> =>
    JSON.stringify((await pool.query('SELECT * FROM release ORDER BY id')).rows);

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'release-repo-'));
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

  it('DM-36: createBuilt ghi bản ghi built với version_id, digest, run_id, thời điểm, không bản trước, rolled_back_once false', async () => {
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    const id = await repo.createBuilt({ versionId: SHA, digest: DIGEST, runId: RUN });

    const stored = (
      await pool.query<Record<string, unknown>>('SELECT *, created_at <= now() AS created_ok FROM release WHERE id = $1', [id])
    ).rows[0];
    expect(stored).toMatchObject({
      id,
      version_id: SHA,
      digest: DIGEST,
      state: 'built',
      run_id: RUN,
      previous_release_id: null,
      rolled_back_once: false,
      created_ok: true,
    });
  });

  it('DM-45: một run có thể có nhiều bản ghi (GitHub re-run giữ run_id)', async () => {
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    const first = await repo.createBuilt({ versionId: SHA, digest: DIGEST, runId: RUN });
    const second = await repo.createBuilt({ versionId: SHA, digest: OTHER_DIGEST, runId: RUN });

    expect(second).not.toBe(first);
    expect((await row(first))?.run_id).toBe(RUN);
    expect((await row(second))?.run_id).toBe(RUN);
  });

  it('DM-36: giá trị chứa ký tự SQL được lưu nguyên văn (tham số hóa, không nối chuỗi)', async () => {
    const repo = new PostgresReleaseRepository(pool, capture().logger);
    const hostile = "x'); DROP TABLE release;--";

    const id = await repo.createBuilt({ versionId: hostile, digest: hostile, runId: hostile });

    const stored = (await pool.query<{ version_id: string; digest: string; run_id: string }>('SELECT version_id, digest, run_id FROM release WHERE id = $1', [id])).rows[0];
    expect(stored).toEqual({ version_id: hostile, digest: hostile, run_id: hostile });
  });

  it('DM-45: find trả id, state, previousReleaseId và rolledBackOnce là boolean thật từ cột rolled_back_once', async () => {
    await insert(UUID_A, 'replaced');
    await insert(UUID_B, 'live', UUID_A, true);
    await insert(UUID_C, 'built');
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    expect(await repo.find(UUID_B)).toEqual({ id: UUID_B, state: 'live', previousReleaseId: UUID_A, rolledBackOnce: true });
    expect(await repo.find(UUID_C)).toEqual({ id: UUID_C, state: 'built', previousReleaseId: null, rolledBackOnce: false });
    expect(await repo.find(UUID_MISSING)).toBeNull();
  });

  it('DM-36: findDigest trả version_id và digest của bản, không có bản thì null', async () => {
    await pool.query("INSERT INTO release (id, version_id, digest, state, run_id) VALUES ($1, $2, $3, 'replaced', '1')", [UUID_A, SHA, OTHER_DIGEST]);
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    expect(await repo.findDigest(UUID_A)).toEqual({ versionId: SHA, digest: OTHER_DIGEST });
    expect(await repo.findDigest(UUID_MISSING)).toBeNull();
  });

  it('DM-45: findLive và findLiveCheckFailed tìm theo state, không có thì null', async () => {
    await insert(UUID_A, 'replaced');
    const repo = new PostgresReleaseRepository(pool, capture().logger);
    expect(await repo.findLive()).toBeNull();
    expect(await repo.findLiveCheckFailed()).toBeNull();

    await insert(UUID_B, 'live', UUID_A);
    expect((await repo.findLive())?.id).toBe(UUID_B);
    expect(await repo.findLiveCheckFailed()).toBeNull();

    await pool.query("UPDATE release SET state = 'live_check_failed' WHERE id = $1", [UUID_B]);
    expect(await repo.findLive()).toBeNull();
    expect((await repo.findLiveCheckFailed())?.id).toBe(UUID_B);
  });

  it('DM-45: có hai bản cùng live (dữ liệu bất nhất) thì findLive ném lỗi thay vì chọn bừa, và ghi log', async () => {
    await insert(UUID_A, 'live');
    await insert(UUID_B, 'live');
    const cap = capture();
    const repo = new PostgresReleaseRepository(pool, cap.logger);

    await expect(repo.findLive()).rejects.toThrow();

    expect(cap.logged().some((line) => line.level === 50)).toBe(true);
  });

  it('DM-45: apply ghi state, previous_release_id và rolled_back_once chỉ khi có mặt, và trả đúng true', async () => {
    await insert(UUID_A, 'replaced', null, false);
    await insert(UUID_B, 'live', UUID_A, true);
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    const applied = await repo.apply([
      { id: UUID_B, from: 'live', to: 'rolled_back' },
      { id: UUID_A, from: 'replaced', to: 'live', rolledBackOnce: true },
    ]);

    expect(applied).toBe(true);
    expect(await row(UUID_B)).toMatchObject({ state: 'rolled_back', previous_release_id: UUID_A, rolled_back_once: true });
    expect(await row(UUID_A)).toMatchObject({ state: 'live', previous_release_id: null, rolled_back_once: true });
  });

  it('DM-45: apply ghi previous_release_id kể cả null và rolled_back_once false khi ReleaseChange nêu rõ', async () => {
    await insert(UUID_A, 'replaced');
    await insert(UUID_B, 'passed_staging', UUID_A, true);
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    expect(
      await repo.apply([{ id: UUID_B, from: 'passed_staging', to: 'live', previousReleaseId: null, rolledBackOnce: false }]),
    ).toBe(true);

    expect(await row(UUID_B)).toMatchObject({ state: 'live', previous_release_id: null, rolled_back_once: false });
  });

  it('DM-45: apply trả false và không ghi gì (kể cả dòng khác trong cùng lần) khi một dòng không còn ở from', async () => {
    await insert(UUID_A, 'live');
    await insert(UUID_B, 'passed_staging');
    const repo = new PostgresReleaseRepository(pool, capture().logger);
    const before = await dump();

    const applied = await repo.apply([
      { id: UUID_B, from: 'passed_staging', to: 'live', previousReleaseId: UUID_A },
      { id: UUID_A, from: 'passed_staging', to: 'replaced' },
    ]);

    expect(applied).toBe(false);
    expect(await dump()).toBe(before);
  });

  it('DM-45: apply trả false khi dòng không tồn tại', async () => {
    await insert(UUID_A, 'built');
    const repo = new PostgresReleaseRepository(pool, capture().logger);
    const before = await dump();

    expect(
      await repo.apply([
        { id: UUID_A, from: 'built', to: 'failed' },
        { id: UUID_MISSING, from: 'built', to: 'failed' },
      ]),
    ).toBe(false);
    expect(await dump()).toBe(before);
  });

  it('DM-45: apply bị lỗi giữa chừng (khóa ngoại) thì giao dịch rollback, ném lỗi và log nguyên nhân gốc đã che', async () => {
    await insert(UUID_A, 'built');
    await insert(UUID_B, 'built');
    const cap = capture();
    const repo = new PostgresReleaseRepository(pool, cap.logger);
    const before = await dump();

    await expect(
      repo.apply([
        { id: UUID_A, from: 'built', to: 'failed' },
        { id: UUID_B, from: 'built', to: 'failed', previousReleaseId: UUID_MISSING },
      ]),
    ).rejects.toThrow();

    expect(await dump()).toBe(before);
    const errors = cap.logged().filter((line) => line.level === 50);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ operation: 'apply', errCode: '23503' });
    expect(cap.log()).not.toContain(UUID_MISSING);
  });

  it('DM-45: lỗi kết nối được log bằng mã lỗi, không lộ chuỗi kết nối, mật khẩu hay địa chỉ máy', async () => {
    const broken = new Pool({ connectionString: 'postgres://user:s3cret-pw@127.0.0.1:1/db', connectionTimeoutMillis: 2_000 });
    broken.on('error', () => undefined);
    const cap = capture();
    const repo = new PostgresReleaseRepository(broken, cap.logger);

    try {
      await expect(repo.find(UUID_A)).rejects.toThrow();
    } finally {
      await broken.end();
    }

    const errors = cap.logged().filter((line) => line.level === 50);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ operation: 'find', errCode: 'ECONNREFUSED' });
    for (const secret of ['s3cret-pw', '127.0.0.1', 'postgres://']) expect(cap.log()).not.toContain(secret);
  });

  it('DM-45: apply từ chối danh sách có hai thay đổi cho cùng một dòng', async () => {
    await insert(UUID_A, 'built');
    const repo = new PostgresReleaseRepository(pool, capture().logger);

    await expect(
      repo.apply([
        { id: UUID_A, from: 'built', to: 'failed' },
        { id: UUID_A, from: 'built', to: 'passed_staging' },
      ]),
    ).rejects.toThrow();

    expect((await row(UUID_A))?.state).toBe('built');
  });

  it('API-97: hai lệnh cùng lúc đổi một bản (mỗi lệnh một kết nối thật): một thắng, một bị từ chối concurrent_change, dòng ở trạng thái của bên thắng', async () => {
    await insert(UUID_A, 'built');
    // Rào chắn: cả hai máy đọc xong bản ghi (cùng thấy `built`) rồi mới ghi, nên cuộc đua chỉ do so-sánh-rồi-ghi quyết định.
    let arrived = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    const gated = (inner: ReleaseRepository): ReleaseRepository => ({
      find: async (id) => {
        const record = await inner.find(id);
        arrived += 1;
        if (arrived === 2) release();
        await both;
        return record;
      },
      findLive: () => inner.findLive(),
      findLiveCheckFailed: () => inner.findLiveCheckFailed(),
      apply: (changes) => inner.apply(changes),
    });
    const machineA = new ReleaseStateMachine(gated(new PostgresReleaseRepository(newPool(), capture().logger)));
    const machineB = new ReleaseStateMachine(gated(new PostgresReleaseRepository(newPool(), capture().logger)));

    const results = await Promise.allSettled([
      machineA.apply(UUID_A, { event: 'run_staging', staging_ok: true }),
      machineB.apply(UUID_A, { event: 'run_staging', staging_ok: false }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(ReleaseTransitionError);
    expect((rejected[0]?.reason as ReleaseTransitionError).code).toBe('concurrent_change');
    const winner = results[0]?.status === 'fulfilled' ? 'passed_staging' : 'failed';
    expect((await row(UUID_A))?.state).toBe(winner);
  });

  // `FOR UPDATE ... ORDER BY id` khóa các dòng theo một thứ tự chung nên hai `apply` đổi hai bản theo thứ tự ngược nhau không
  // khóa chết nhau. Trigger thử (chỉ trong test này) làm mỗi UPDATE chậm đi để hai giao dịch chắc chắn chen nhau.
  it('DM-45: hai apply song song đổi cùng hai bản theo thứ tự ngược nhau không khóa chết (không 40P01): đúng một bên true, dòng đúng', async () => {
    await pool.query(`CREATE FUNCTION slow_release_update() RETURNS trigger LANGUAGE plpgsql AS
      $fn$ BEGIN PERFORM pg_sleep(0.03); RETURN NEW; END $fn$`);
    await pool.query(
      'CREATE TRIGGER slow_release_update BEFORE UPDATE ON release FOR EACH ROW EXECUTE FUNCTION slow_release_update()',
    );
    try {
      const repoA = new PostgresReleaseRepository(newPool(), capture().logger);
      const repoB = new PostgresReleaseRepository(newPool(), capture().logger);
      for (let round = 0; round < 8; round += 1) {
        await pool.query('TRUNCATE release, release_lock CASCADE');
        await insert(UUID_A, 'built');
        await insert(UUID_B, 'built');

        const results = await Promise.allSettled([
          repoA.apply([
            { id: UUID_A, from: 'built', to: 'failed' },
            { id: UUID_B, from: 'built', to: 'failed' },
          ]),
          repoB.apply([
            { id: UUID_B, from: 'built', to: 'passed_staging' },
            { id: UUID_A, from: 'built', to: 'passed_staging' },
          ]),
        ]);

        const codes = results.map((result) => (result.status === 'rejected' ? (result.reason as { code?: string }).code : 'ok'));
        expect(codes, `vòng ${round}`).not.toContain('40P01');
        expect(results.map((result) => (result.status === 'fulfilled' ? result.value : 'lỗi')).sort(), `vòng ${round}`).toEqual([false, true]);
        const winner = results[0]?.status === 'fulfilled' && results[0].value === true ? 'failed' : 'passed_staging';
        expect((await row(UUID_A))?.state, `vòng ${round}`).toBe(winner);
        expect((await row(UUID_B))?.state, `vòng ${round}`).toBe(winner);
      }
    } finally {
      await pool.query('DROP TRIGGER slow_release_update ON release');
      await pool.query('DROP FUNCTION slow_release_update()');
    }
  });

  describe('rollback với đối số sai trên PostgreSQL thật: exit 1 và dòng không đổi (đọc lại từ DB)', () => {
    const runRollback = async (target: string): Promise<{ code: number; err: string[]; out: string[] }> => {
      const cap = capture();
      const command = createReleaseStateCommand({
        open: () => ({ store: new PostgresReleaseRepository(pool, cap.logger), locks: holderLocks, close: async () => undefined }),
        logger: cap.logger,
      });
      const code = await runOpsCli(['release-state', RUN, target, 'rollback'], [command], cap.io);
      return { code, err: cap.err, out: cap.out };
    };
    const UUID_D = '00000000-0000-4000-8000-00000000000d';
    const UUID_E = '00000000-0000-4000-8000-00000000000e';

    it.each([
      ['đích là chính bản đang phục vụ', UUID_B],
      ['đích là bản không liên quan', UUID_C],
      ['đích là bản trước của một bản khác', UUID_D],
      ['đích không tồn tại', UUID_MISSING],
    ])('API-97: %s', async (_label, target) => {
      await insert(UUID_A, 'replaced');
      await insert(UUID_B, 'live', UUID_A);
      await insert(UUID_C, 'failed');
      await insert(UUID_D, 'replaced');
      await insert(UUID_E, 'rolled_back', UUID_D);
      const before = await dump();

      const result = await runRollback(target);

      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(result.err).toHaveLength(1);
      expect(await dump()).toBe(before);
    });

    it('API-97: hai bản cùng ở live_check_failed (dữ liệu bất nhất) thì exit 1 và dòng không đổi', async () => {
      await insert(UUID_A, 'replaced');
      await insert(UUID_B, 'live_check_failed', UUID_A);
      await insert(UUID_C, 'live_check_failed', UUID_A);
      const before = await dump();

      const result = await runRollback(UUID_A);

      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(await dump()).toBe(before);
    });
  });

  it('API-97: lệnh trên PostgreSQL thật: event bị lưới từ chối thì exit 1 và dòng không đổi (đọc lại từ DB)', async () => {
    await insert(UUID_A, 'live');
    await insert(UUID_B, 'passed_staging', UUID_A);
    const before = await dump();
    const cap = capture();
    const command = createReleaseStateCommand({
      open: () => ({ store: new PostgresReleaseRepository(pool, cap.logger), locks: holderLocks, close: async () => undefined }),
      logger: cap.logger,
    });
    const run = (argv: string[]) => runOpsCli(['release-state', ...argv], [command], cap.io);

    expect(await run([RUN, UUID_A, 'run_staging', '--staging-ok=true'])).toBe(1);
    expect(await run([RUN, UUID_B, 'rerun_live_check', '--live-check-ok=true'])).toBe(1);
    expect(await run([RUN, UUID_B, 'rollback'])).toBe(1);

    expect(await dump()).toBe(before);
    expect(cap.err).toHaveLength(3);
  });

  it('API-97: lệnh trên PostgreSQL thật đi hết chuỗi built, staging, production, rồi rollback về bản trước', async () => {
    const cap = capture();
    const command = createReleaseStateCommand({
      open: () => ({ store: new PostgresReleaseRepository(pool, cap.logger), locks: holderLocks, close: async () => undefined }),
      logger: cap.logger,
    });
    const run = (argv: string[]) => runOpsCli(['release-state', ...argv], [command], cap.io);
    const idOf = (): string => cap.out[cap.out.length - 1]!.replace('release_id=', '');

    expect(await run(['1', 'built', `--version-id=${SHA}`, `--digest=${DIGEST}`])).toBe(0);
    const first = idOf();
    expect(await run(['1', first, 'run_staging', '--staging-ok=true'])).toBe(0);
    expect(await run(['1', first, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true'])).toBe(0);
    expect(await run(['2', 'built', `--version-id=${'d'.repeat(40)}`, `--digest=${OTHER_DIGEST}`])).toBe(0);
    const second = idOf();
    expect(await run(['2', second, 'run_staging', '--staging-ok=true'])).toBe(0);
    expect(await run(['2', second, 'deploy_production', '--deploy-ok=true', '--live-check-ok=true'])).toBe(0);

    expect(await row(second)).toMatchObject({ state: 'live', previous_release_id: first, digest: OTHER_DIGEST, run_id: '2' });
    expect((await row(first))?.state).toBe('replaced');

    expect(await run(['3', first, 'rollback'])).toBe(0);

    expect(await row(second)).toMatchObject({ state: 'rolled_back' });
    expect(await row(first)).toMatchObject({ state: 'live', rolled_back_once: true });
    // stdout của rollback mang version_id và digest của bản được khôi phục (bản đầu) để TK-44 triển khai lại.
    expect(cap.out.slice(-5)).toEqual([
      'from_state=live',
      'to_state=rolled_back',
      `restored_release_id=${first}`,
      `restored_version_id=${SHA}`,
      `restored_digest=${DIGEST}`,
    ]);
    expect(cap.log()).not.toContain(DIGEST);
  });
});
