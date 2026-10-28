import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findForbiddenStatements, MIGRATIONS_DIR } from '../../src/db/migrate';

// DSN-1/RZ-79: migration chỉ theo kiểu expand-contract để bản trước đọc được dữ liệu; mọi lệnh DROP bị cấm.
describe('migration chỉ mở rộng, không DROP (DSN-1/RZ-79)', () => {
  it('mọi tệp trong apps/api/src/db/migrations không có lệnh DROP', async () => {
    // Thư mục chỉ có từ migration đầu tiên (PLAN-1/TK-15); bộ dò được kiểm riêng ở dưới.
    if (!existsSync(MIGRATIONS_DIR)) return;
    const violations: string[] = [];
    for (const file of (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort()) {
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
      for (const statement of findForbiddenStatements(sql)) violations.push(`${file}: ${statement}`);
    }
    expect(violations).toEqual([]);
  });

  describe('bộ dò lệnh DROP', () => {
    it.each([
      ['DROP TABLE hub;', ['DROP TABLE hub']],
      ['drop table if exists hub cascade;', ['drop table if exists hub cascade']],
      ['ALTER TABLE account DROP COLUMN note;', ['ALTER TABLE account DROP COLUMN note']],
      [
        'ALTER TABLE account\n  DROP CONSTRAINT account_pkey;',
        ['ALTER TABLE account\n  DROP CONSTRAINT account_pkey'],
      ],
      ['CREATE TABLE a (id int);\nDROP INDEX a_idx;\nDROP TYPE t;', ['DROP INDEX a_idx', 'DROP TYPE t']],
      ['DROP\tTRIGGER x ON y', ['DROP\tTRIGGER x ON y']],
    ])('bắt %j', (sql, expected) => {
      expect(findForbiddenStatements(sql)).toEqual(expected);
    });

    it.each([
      ['CREATE TABLE hub (id int);'],
      ['ALTER TABLE hub ADD COLUMN note text;'],
      ['CREATE INDEX hub_idx ON hub (id);'],
      ['-- DROP TABLE hub;\nCREATE TABLE a (id int);'],
      ['/* DROP TABLE hub; */ CREATE TABLE a (id int);'],
      ["INSERT INTO log VALUES ('DROP TABLE hub');"],
      ['CREATE TABLE drop_log (dropped int, backdrop int);'],
    ])('không bắt %j', (sql) => {
      expect(findForbiddenStatements(sql)).toEqual([]);
    });
  });
});
