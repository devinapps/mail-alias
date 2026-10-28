import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const DIGEST = `sha256:${'a'.repeat(64)}`;

interface ColumnRow {
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
}

interface ReleaseValues {
  version_id: string | null;
  digest: string | null;
  state: string | null;
  run_id: string | null;
  previous_release_id: string | null;
}

// Chỉ áp dụng đúng tệp 0008_release.sql (chép sang thư mục riêng) để test không phụ thuộc migration khác.
describe('migration 0008 phát hành (DSN-1/DM-36, DSN-1/DM-45)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  const columns = async (table: string): Promise<ColumnRow[]> =>
    (
      await pool.query<ColumnRow>(
        `SELECT column_name, data_type, udt_name, is_nullable, column_default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      )
    ).rows;

  const column = async (table: string, name: string): Promise<ColumnRow> => {
    const found = (await columns(table)).find((row) => row.column_name === name);
    if (!found) throw new Error(`Không có cột ${table}.${name}`);
    return found;
  };

  // SQLSTATE của câu lệnh, hoặc undefined khi câu lệnh thành công.
  const sqlstate = async (sql: string, params: unknown[] = []): Promise<string | undefined> => {
    try {
      await pool.query(sql, params);
      return undefined;
    } catch (error) {
      return (error as { code?: string }).code;
    }
  };

  const INSERT_RELEASE =
    'INSERT INTO release (version_id, digest, state, run_id, previous_release_id) VALUES ($1, $2, $3, $4, $5) RETURNING id';
  const releaseParams = (overrides: Partial<ReleaseValues> = {}): (string | null)[] => {
    const values: ReleaseValues = {
      version_id: 'v1',
      digest: DIGEST,
      state: 'built',
      run_id: '1001',
      previous_release_id: null,
      ...overrides,
    };
    return [values.version_id, values.digest, values.state, values.run_id, values.previous_release_id];
  };
  const insertRelease = async (overrides: Partial<ReleaseValues> = {}): Promise<string> => {
    const result = await pool.query<{ id: string }>(INSERT_RELEASE, releaseParams(overrides));
    return result.rows[0]?.id ?? '';
  };

  const INSERT_LOCK = 'INSERT INTO release_lock (env, holder_run_id, kind) VALUES ($1, $2, $3)';

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0008-'));
    copyFileSync(join(MIGRATIONS_DIR, '0008_release.sql'), join(dir, '0008_release.sql'));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  // Schema dựng một lần ở beforeAll; mỗi test bắt đầu từ hai bảng rỗng nên không phụ thuộc thứ tự.
  beforeEach(async () => {
    await pool.query('TRUNCATE release, release_lock CASCADE');
  });

  it('DM-36: áp dụng tệp 0008_release và tạo hai bảng release, release_lock', async () => {
    const applied = await pool.query('SELECT version, name FROM schema_migration');
    expect(applied.rows).toEqual([{ version: '0008', name: 'release' }]);
    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'release%' ORDER BY 1",
    );
    expect(tables.rows).toEqual([{ table_name: 'release' }, { table_name: 'release_lock' }]);
  });

  describe('bảng release (DM-36)', () => {
    it('DM-36: đúng các cột của DM, không cột nào ngoài DM', async () => {
      const rows = await columns('release');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['version_id', 'text', 'NO'],
        ['digest', 'text', 'NO'],
        ['created_at', 'timestamptz', 'NO'],
        ['state', 'release_state', 'NO'],
        ['run_id', 'text', 'NO'],
        ['previous_release_id', 'uuid', 'YES'],
        ['rolled_back_once', 'bool', 'NO'],
      ]);
    });

    it('DM-36: id tự sinh uuid, thời điểm tự ghi, dòng đọc lại đúng version_id, digest, state, run_id', async () => {
      const id = await insertRelease({ version_id: '2026.11.01-1', run_id: '987654321' });
      const row = (await pool.query('SELECT * FROM release WHERE id = $1', [id])).rows[0];
      // So với now() của chính DB, không dùng đồng hồ máy chạy test.
      const recent = await pool.query(
        "SELECT created_at <= now() AND created_at > now() - interval '1 minute' AS ok FROM release WHERE id = $1",
        [id],
      );
      expect(recent.rows).toEqual([{ ok: true }]);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(row).toMatchObject({
        version_id: '2026.11.01-1',
        digest: DIGEST,
        state: 'built',
        run_id: '987654321',
        previous_release_id: null,
        rolled_back_once: false,
      });
    });

    it.each([['version_id'], ['digest'], ['run_id'], ['state']])(
      'DM-36: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        expect(await sqlstate(INSERT_RELEASE, releaseParams())).toBeUndefined();
        expect(await sqlstate(INSERT_RELEASE, releaseParams({ [name]: null }))).toBe('23502');
      },
    );

    it('DM-36: version_id, digest, state, run_id không có giá trị mặc định (không đoán bản ở trạng thái nào)', async () => {
      for (const name of ['version_id', 'digest', 'state', 'run_id']) {
        expect((await column('release', name)).column_default).toBeNull();
      }
    });
  });

  describe('enum state (DM-45)', () => {
    it('DM-45: state là enum đúng bảy giá trị theo thứ tự của DM', async () => {
      const labels = await pool.query<{ enumlabel: string }>(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = 'release_state' ORDER BY e.enumsortorder`,
      );
      expect(labels.rows.map((row) => row.enumlabel)).toEqual([
        'built',
        'passed_staging',
        'live',
        'live_check_failed',
        'failed',
        'rolled_back',
        'replaced',
      ]);
    });

    it.each(['built', 'passed_staging', 'live', 'live_check_failed', 'failed', 'rolled_back', 'replaced'])(
      'DM-45: state nhận giá trị %s',
      async (state) => {
        expect(await sqlstate(INSERT_RELEASE, releaseParams({ state }))).toBeUndefined();
      },
    );

    it.each([['outdated'], ['live, kiểm lỗi'], ['Built'], ['']])(
      'DM-45: state "%s" ngoài enum bị từ chối (22P02)',
      async (state) => {
        expect(await sqlstate(INSERT_RELEASE, releaseParams({ state }))).toBe('22P02');
      },
    );
  });

  describe('previous_release_id (DM-45)', () => {
    it('DM-45: previous_release_id là uuid NULL không mặc định, bản đầu tiên không có bản trước', async () => {
      const col = await column('release', 'previous_release_id');
      expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['uuid', 'YES', null]);
      const id = await insertRelease();
      const row = (await pool.query('SELECT previous_release_id FROM release WHERE id = $1', [id])).rows[0];
      expect(row.previous_release_id).toBeNull();
    });

    it('DM-45: previous_release_id là khóa ngoại tới release.id với ON DELETE RESTRICT', async () => {
      const fk = await pool.query(
        `SELECT c.confdeltype, c.confrelid::regclass::text AS target, a.attname AS referenced
           FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = ANY (c.confkey)
          WHERE c.contype = 'f' AND c.conrelid = 'release'::regclass`,
      );
      expect(fk.rows).toEqual([{ confdeltype: 'r', target: 'release', referenced: 'id' }]);
    });

    it('DM-45: bản trước phải là một dòng release có thật (23503)', async () => {
      const previous = await insertRelease({ version_id: 'v1' });
      expect(await sqlstate(INSERT_RELEASE, releaseParams({ version_id: 'v2', previous_release_id: previous }))).toBeUndefined();
      const missing = '00000000-0000-4000-8000-000000000000';
      expect(await sqlstate(INSERT_RELEASE, releaseParams({ version_id: 'v3', previous_release_id: missing }))).toBe('23503');
    });

    it('DM-45: xóa bản đang là bản trước của bản khác bị từ chối (23503), bản không được tham chiếu thì xóa được', async () => {
      const v1 = await insertRelease({ version_id: 'v1' });
      const v2 = await insertRelease({ version_id: 'v2', run_id: '1002', previous_release_id: v1 });
      expect(await sqlstate('DELETE FROM release WHERE id = $1', [v1])).toBe('23503');
      expect((await pool.query('SELECT 1 FROM release WHERE id = $1', [v1])).rowCount).toBe(1);
      expect(await sqlstate('DELETE FROM release WHERE id = $1', [v2])).toBeUndefined();
    });
  });

  describe('rolled_back_once (DM-45)', () => {
    it('DM-45: rolled_back_once là boolean bắt buộc, mặc định false, NULL bị từ chối (23502)', async () => {
      const col = await column('release', 'rolled_back_once');
      expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['bool', 'NO', 'false']);
      const id = await insertRelease();
      const row = (await pool.query('SELECT rolled_back_once FROM release WHERE id = $1', [id])).rows[0];
      expect(row).toEqual({ rolled_back_once: false });
      expect(await sqlstate('UPDATE release SET rolled_back_once = NULL WHERE id = $1', [id])).toBe('23502');
      expect(await sqlstate('UPDATE release SET rolled_back_once = true WHERE id = $1', [id])).toBeUndefined();
    });
  });

  describe('bảng release_lock (DM-45)', () => {
    it('DM-45: đúng các cột của DM, không cột nào ngoài DM', async () => {
      const rows = await columns('release_lock');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['env', 'text', 'NO'],
        ['holder_run_id', 'text', 'NO'],
        ['kind', 'text', 'NO'],
        ['acquired_at', 'timestamptz', 'NO'],
        ['heartbeat_at', 'timestamptz', 'NO'],
      ]);
    });

    it('DM-45: khóa chính là env, mỗi môi trường tối đa một dòng (23505)', async () => {
      const pk = await pool.query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = 'release_lock'::regclass`,
      );
      expect(pk.rows).toEqual([{ attname: 'env' }]);
      expect(await sqlstate(INSERT_LOCK, ['production', '1001', 'release'])).toBeUndefined();
      expect(await sqlstate(INSERT_LOCK, ['production', '1002', 'rollback'])).toBe('23505');
      expect(await sqlstate(INSERT_LOCK, ['staging', '1003', 'release'])).toBeUndefined();
      expect((await pool.query('SELECT count(*)::int AS n FROM release_lock')).rows[0]).toEqual({ n: 2 });
    });

    it.each([['release'], ['rollback'], ['rerun_live_check']])('DM-45: kind nhận giá trị %s', async (kind) => {
      expect(await sqlstate(INSERT_LOCK, ['production', '1001', kind])).toBeUndefined();
    });

    it.each([['abandon'], ['Release'], ['rerun-live-check'], ['']])(
      'DM-45: kind "%s" ngoài ba giá trị bị từ chối (23514)',
      async (kind) => {
        expect(await sqlstate(INSERT_LOCK, ['production', '1001', kind])).toBe('23514');
      },
    );

    it('DM-45: env, holder_run_id, kind bắt buộc, NULL bị từ chối (23502)', async () => {
      expect(await sqlstate(INSERT_LOCK, [null, '1001', 'release'])).toBe('23502');
      expect(await sqlstate(INSERT_LOCK, ['production', null, 'release'])).toBe('23502');
      expect(await sqlstate(INSERT_LOCK, ['production', '1001', null])).toBe('23502');
    });

    it('DM-45: acquired_at và heartbeat_at bắt buộc (NULL sẽ làm khóa không bao giờ quá hạn), mặc định là lúc ghi dòng', async () => {
      await pool.query(INSERT_LOCK, ['production', '1001', 'release']);
      const recent = await pool.query(
        `SELECT acquired_at <= now() AND acquired_at > now() - interval '1 minute' AS acquired_ok,
                heartbeat_at <= now() AND heartbeat_at > now() - interval '1 minute' AS heartbeat_ok
           FROM release_lock`,
      );
      expect(recent.rows).toEqual([{ acquired_ok: true, heartbeat_ok: true }]);
      expect(await sqlstate("UPDATE release_lock SET heartbeat_at = NULL WHERE env = 'production'")).toBe('23502');
      expect(await sqlstate("UPDATE release_lock SET acquired_at = NULL WHERE env = 'production'")).toBe('23502');
    });

    it('DM-45: begin của RZ-78 (INSERT ... ON CONFLICT (env) DO UPDATE ... WHERE heartbeat_at quá hạn) chỉ tiếp quản khóa quá hạn', async () => {
      const begin = async (holder: string): Promise<number | null> =>
        (
          await pool.query(
            `INSERT INTO release_lock (env, holder_run_id, kind) VALUES ('production', $1, 'release')
             ON CONFLICT (env) DO UPDATE SET holder_run_id = EXCLUDED.holder_run_id, kind = EXCLUDED.kind,
               acquired_at = now(), heartbeat_at = now()
             WHERE release_lock.heartbeat_at < now() - interval '15 minutes' RETURNING env`,
            [holder],
          )
        ).rowCount;
      expect(await begin('1001')).toBe(1);
      expect(await begin('1002')).toBe(0);
      await pool.query("UPDATE release_lock SET heartbeat_at = now() - interval '16 minutes' WHERE env = 'production'");
      expect(await begin('1002')).toBe(1);
      expect((await pool.query('SELECT holder_run_id FROM release_lock')).rows).toEqual([{ holder_run_id: '1002' }]);
    });
  });

  describe('release.lock_stale_after (DM-45)', () => {
    it('DM-45: release.lock_stale_after là khóa cấu hình của tệp DM-37, schema không có cột hay mặc định thời hạn khóa', async () => {
      const all = [...(await columns('release')), ...(await columns('release_lock'))];
      expect(all.filter((row) => /stale/i.test(row.column_name))).toEqual([]);
      const withDefault = all.filter((row) => row.column_default !== null);
      expect(withDefault.map((row) => row.column_name).sort()).toEqual([
        'acquired_at',
        'created_at',
        'heartbeat_at',
        'id',
        'rolled_back_once',
      ]);
      for (const row of withDefault) expect(String(row.column_default)).not.toMatch(/interval|minute|second|hour/i);
    });
  });
});
