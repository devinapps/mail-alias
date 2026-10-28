import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, MigrationError, runMigrations } from '../../src/db/migrate';
import { runMigrateCli } from '../../src/db/migrate-cli';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;

interface AppliedRow {
  version: string;
  name: string;
  checksum: string;
  applied_at: Date;
}

describe('bộ chạy migration SQL (DSN-1/CMP-15)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  const writeMigration = (file: string, sql: string): void => writeFileSync(join(dir, file), sql);
  const applied = async (): Promise<AppliedRow[]> =>
    (await pool.query<AppliedRow>('SELECT version, name, checksum, applied_at FROM schema_migration ORDER BY version'))
      .rows;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'migrations-'));
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('áp dụng các tệp đánh số theo thứ tự số và ghi mỗi tệp một dòng vào schema_migration', async () => {
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY REFERENCES first_t(id));');
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0010_tenth.sql', 'ALTER TABLE second_t ADD COLUMN note text;');

    const result = await runMigrations(pool, { dir });

    expect(result).toEqual(['0001_first', '0002_second', '0010_tenth']);
    const rows = await applied();
    expect(rows.map((row) => [row.version, row.name])).toEqual([
      ['0001', 'first'],
      ['0002', 'second'],
      ['0010', 'tenth'],
    ]);
    expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.checksum))).toBe(true);
    const columns = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'second_t' ORDER BY 1",
    );
    expect(columns.rows).toEqual([{ column_name: 'id' }, { column_name: 'note' }]);
  });

  it('chạy lại không đổi gì: không tệp nào chạy lần hai, schema_migration giữ nguyên từng dòng', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    const before = await applied();

    const again = await runMigrations(pool, { dir });

    expect(again).toEqual([]);
    expect(await applied()).toEqual(before);
  });

  it('tệp thêm sau lần chạy trước là tệp duy nhất được chạy', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY);');

    expect(await runMigrations(pool, { dir })).toEqual(['0002_second']);
    expect((await applied()).map((row) => row.version)).toEqual(['0001', '0002']);
  });

  it('tệp lỗi bị hoàn tác trọn vẹn, không ghi schema_migration, các tệp trước đó giữ nguyên', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0002_broken.sql', 'CREATE TABLE half_t (id integer); SELECT 1/0;');
    writeMigration('0003_after.sql', 'CREATE TABLE after_t (id integer);');

    await expect(runMigrations(pool, { dir })).rejects.toThrow(/0002_broken/);

    expect((await applied()).map((row) => row.version)).toEqual(['0001']);
    const tables = await pool.query(
      "SELECT to_regclass('public.half_t') AS half, to_regclass('public.after_t') AS after",
    );
    expect(tables.rows).toEqual([{ half: null, after: null }]);
  });

  it('hai bộ chạy song song: mỗi tệp chạy đúng một lần', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY); INSERT INTO first_t VALUES (1);');
    writeMigration(
      '0002_second.sql',
      'CREATE TABLE second_t (id integer PRIMARY KEY); INSERT INTO second_t VALUES (1);',
    );

    const results = await Promise.all([runMigrations(pool, { dir }), runMigrations(pool, { dir })]);

    expect(results.flat().sort()).toEqual(['0001_first', '0002_second']);
    expect((await applied()).map((row) => row.version)).toEqual(['0001', '0002']);
  });

  it('tên tệp sai dạng NNNN_ten.sql bị từ chối trước khi chạy tệp nào', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('2_late.sql', 'SELECT 1;');

    await expect(runMigrations(pool, { dir })).rejects.toThrow(MigrationError);
    await expect(runMigrations(pool, { dir })).rejects.toThrow('2_late.sql');
    const tables = await pool.query("SELECT to_regclass('public.first_t') AS first");
    expect(tables.rows).toEqual([{ first: null }]);
  });

  it('hai tệp cùng số bị từ chối', async () => {
    writeMigration('0001_a.sql', 'SELECT 1;');
    writeMigration('0001_b.sql', 'SELECT 2;');

    await expect(runMigrations(pool, { dir })).rejects.toThrow('Trùng số migration 0001: 0001_a.sql, 0001_b.sql');
  });

  it('tệp đã áp dụng bị sửa nội dung thì từ chối, không chạy gì thêm', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY, extra text);');
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY);');

    await expect(runMigrations(pool, { dir })).rejects.toThrow(
      'Migration 0001_first đã áp dụng nhưng nội dung đã bị sửa',
    );
    expect((await applied()).map((row) => row.version)).toEqual(['0001']);
  });

  it('thư mục migration không tồn tại thì báo lỗi, không coi là không có gì để chạy', async () => {
    await expect(runMigrations(pool, { dir: join(dir, 'khong-co') })).rejects.toThrow(/ENOENT/);
  });

  it('thư mục mặc định là apps/api/src/db/migrations', () => {
    expect(MIGRATIONS_DIR.endsWith(join('apps', 'api', 'src', 'db', 'migrations'))).toBe(true);
  });

  it('nest-cli.json chép tệp .sql của db/migrations vào dist khi build', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '../../nest-cli.json'), 'utf8')) as {
      compilerOptions?: { assets?: { include: string; outDir?: string }[] };
    };
    expect(config.compilerOptions?.assets).toEqual([{ include: 'db/migrations/*.sql', outDir: 'dist' }]);
  });

  describe('lệnh migrate-cli', () => {
    const logs: string[] = [];
    const log = (message: string): void => void logs.push(message);
    const migrationsDir = (): string => join(dir, 'm');

    beforeEach(() => {
      logs.length = 0;
      mkdirSync(migrationsDir());
    });

    it('chạy migration trên DATABASE_URL, in tên từng tệp đã áp dụng và trả mã 0', async () => {
      writeFileSync(join(migrationsDir(), '0001_first.sql'), 'CREATE TABLE first_t (id integer PRIMARY KEY);');

      const code = await runMigrateCli({ DATABASE_URL: database.connectionUri }, { dir: migrationsDir(), log });

      expect(code).toBe(0);
      expect(logs).toEqual(['Đã áp dụng 0001_first', 'Xong: 1 migration mới']);
      expect((await applied()).map((row) => row.version)).toEqual(['0001']);
    });

    it('chạy lại in "Không có migration mới" và trả mã 0', async () => {
      writeFileSync(join(migrationsDir(), '0001_first.sql'), 'CREATE TABLE first_t (id integer PRIMARY KEY);');
      await runMigrateCli({ DATABASE_URL: database.connectionUri }, { dir: migrationsDir(), log });
      logs.length = 0;

      const code = await runMigrateCli({ DATABASE_URL: database.connectionUri }, { dir: migrationsDir(), log });

      expect(code).toBe(0);
      expect(logs).toEqual(['Không có migration mới']);
    });

    it('thiếu DATABASE_URL thì trả mã 1 và nêu tên biến', async () => {
      const code = await runMigrateCli({}, { dir: migrationsDir(), log });

      expect(code).toBe(1);
      expect(logs).toEqual(['Thiếu biến môi trường DATABASE_URL (chuỗi kết nối PostgreSQL)']);
    });

    it('migration lỗi thì trả mã 1 và nêu tệp lỗi', async () => {
      writeFileSync(join(migrationsDir(), '0001_broken.sql'), 'SELECT 1/0;');

      const code = await runMigrateCli({ DATABASE_URL: database.connectionUri }, { dir: migrationsDir(), log });

      expect(code).toBe(1);
      expect(logs).toEqual(['Migration 0001_broken thất bại: division by zero']);
    });
  });
});
