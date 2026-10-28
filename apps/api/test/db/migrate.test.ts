import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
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

  it('số có khoảng trống (0001, 0003) vẫn chạy bình thường', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0003_third.sql', 'CREATE TABLE third_t (id integer PRIMARY KEY);');

    expect(await runMigrations(pool, { dir })).toEqual(['0001_first', '0003_third']);
    expect((await applied()).map((row) => row.version)).toEqual(['0001', '0003']);
  });

  it('tệp chưa áp dụng có số thấp hơn số cao nhất đã áp dụng bị từ chối, không chạy tệp nào (kể cả tệp hợp lệ sau nó)', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0003_third.sql', 'CREATE TABLE third_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY);');
    writeMigration('0004_fourth.sql', 'CREATE TABLE fourth_t (id integer PRIMARY KEY);');

    const attempt = runMigrations(pool, { dir });

    await expect(attempt).rejects.toThrow(MigrationError);
    await expect(attempt).rejects.toThrow(
      'Migration 0002_second có số 0002 thấp hơn số đã áp dụng cao nhất 0003: sai thứ tự, hãy đánh số lại lớn hơn 0003',
    );
    expect((await applied()).map((row) => row.version)).toEqual(['0001', '0003']);
    const tables = await pool.query("SELECT to_regclass('public.second_t') AS second, to_regclass('public.fourth_t') AS fourth");
    expect(tables.rows).toEqual([{ second: null, fourth: null }]);
  });

  it('phiên bản đã áp dụng mà tệp không còn trong thư mục thì từ chối', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    unlinkSync(join(dir, '0001_first.sql'));
    writeMigration('0003_third.sql', 'CREATE TABLE third_t (id integer PRIMARY KEY);');

    await expect(runMigrations(pool, { dir })).rejects.toThrow(
      'Migration 0001_first đã áp dụng nhưng tệp không còn trong thư mục',
    );
    expect((await applied()).map((row) => row.version)).toEqual(['0001', '0002']);
  });

  it('thư mục rỗng mà schema_migration có dòng đã áp dụng cũng bị từ chối', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (id integer PRIMARY KEY);');
    await runMigrations(pool, { dir });
    unlinkSync(join(dir, '0001_first.sql'));

    await expect(runMigrations(pool, { dir })).rejects.toThrow('Migration 0001_first đã áp dụng nhưng tệp không còn');
  });

  it('thư mục rỗng trên cơ sở dữ liệu mới trả [] (không có gì để chạy)', async () => {
    expect(await runMigrations(pool, { dir })).toEqual([]);
  });

  it('khác biệt CRLF/LF không phải sửa đổi: checksum tính trên nội dung đã chuẩn hóa về LF', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (\n  id integer PRIMARY KEY\n);\n');
    await runMigrations(pool, { dir });
    const before = await applied();

    writeMigration('0001_first.sql', 'CREATE TABLE first_t (\r\n  id integer PRIMARY KEY\r\n);\r\n');
    expect(await runMigrations(pool, { dir })).toEqual([]);

    writeMigration('0002_second.sql', 'CREATE TABLE second_t (\r\n  id integer PRIMARY KEY\r\n);\r\n');
    expect(await runMigrations(pool, { dir })).toEqual(['0002_second']);
    writeMigration('0002_second.sql', 'CREATE TABLE second_t (\n  id integer PRIMARY KEY\n);\n');
    expect(await runMigrations(pool, { dir })).toEqual([]);
    expect((await applied()).slice(0, 1)).toEqual(before);
  });

  it('đổi nội dung thật (không chỉ xuống dòng) vẫn bị phát hiện dù tệp dùng CRLF', async () => {
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (\r\n  id integer PRIMARY KEY\r\n);\r\n');
    await runMigrations(pool, { dir });
    writeMigration('0001_first.sql', 'CREATE TABLE first_t (\r\n  id integer PRIMARY KEY, extra text\r\n);\r\n');

    await expect(runMigrations(pool, { dir })).rejects.toThrow('đã áp dụng nhưng nội dung đã bị sửa');
  });

  describe('MigrationError', () => {
    it('giữ lỗi gốc của pg làm cause cùng mã và vị trí, không có chuỗi kết nối', async () => {
      writeMigration('0001_syntax.sql', 'CREATE TABLE ok_t (id integer);\nSELEKT 1;');

      const error = await runMigrations(pool, { dir }).then(
        () => undefined,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(MigrationError);
      const migrationError = error as MigrationError;
      expect(migrationError.message).toBe('Migration 0001_syntax thất bại: syntax error at or near "SELEKT"');
      expect(migrationError.code).toBe('42601');
      expect(migrationError.position).toBe('33');
      expect(migrationError.cause).toBeInstanceOf(Error);
      expect((migrationError.cause as Error).message).toBe('syntax error at or near "SELEKT"');
      const serialized = `${migrationError.stack ?? ''}${migrationError.message}${JSON.stringify(migrationError)}`;
      expect(serialized).not.toContain(database.connectionUri);
      expect(serialized).not.toMatch(/postgres(ql)?:\/\//);
    });

    it('lỗi do bộ chạy tự phát hiện (sửa nội dung, sai thứ tự) không có code hay position', async () => {
      writeMigration('0002_second.sql', 'SELECT 1;');
      await runMigrations(pool, { dir });
      writeMigration('0001_first.sql', 'SELECT 1;');

      const error = (await runMigrations(pool, { dir }).catch((caught: unknown) => caught)) as MigrationError;

      expect(error).toBeInstanceOf(MigrationError);
      expect(error.code).toBeUndefined();
      expect(error.position).toBeUndefined();
    });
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
