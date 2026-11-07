import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkMigration, MIGRATIONS_DIR } from './check.mjs';

const CHECK = join(__dirname, 'check.mjs');
const rulesOf = (sql: string): string[] => checkMigration(sql).map((v: { rule: string }) => v.rule);

function runCli(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'migration-lint-'));
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return spawnSync('node', [CHECK, dir], { encoding: 'utf8' });
}

// SPEC-4/R-03, DSN-1/RZ-79: migration chỉ mở rộng (expand-contract) để bản trước đọc được dữ liệu.
describe('migration-lint (SPEC-4/R-03, DSN-1/RZ-79)', () => {
  it('SPEC-4/AC-11: migration đổi tên cột bị từ chối, CLI exit 1 và nêu tệp', () => {
    expect(rulesOf('ALTER TABLE account RENAME COLUMN address TO email;')).toEqual(['RENAME']);
    const result = runCli({ '0052_rename.sql': 'ALTER TABLE account RENAME COLUMN address TO email;\n' });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('0052_rename.sql');
  });

  it.each([
    ['ALTER TABLE account RENAME address TO email;', 'RENAME'],
    ['ALTER TABLE account RENAME TO user_account;', 'RENAME'],
    ['ALTER INDEX a_idx RENAME TO b_idx;', 'RENAME'],
    ['ALTER TABLE account ALTER COLUMN address TYPE varchar(10);', 'TYPE'],
    ['ALTER TABLE account ALTER address SET DATA TYPE varchar(10);', 'TYPE'],
    ['ALTER TABLE account ALTER COLUMN note SET NOT NULL;', 'NOT_NULL'],
    ['ALTER TABLE account ADD COLUMN note text NOT NULL;', 'NOT_NULL'],
    ['alter table account\n  add note text not null;', 'NOT_NULL'],
    ['ALTER TABLE a ADD COLUMN x int NULL, ADD COLUMN y int NOT NULL;', 'NOT_NULL'],
    ['DROP TABLE hub;', 'DROP'],
    ['ALTER TABLE account DROP COLUMN note;', 'DROP'],
  ])('từ chối %j (%s)', (sql, rule) => {
    expect(rulesOf(sql)).toEqual([rule]);
  });

  it.each([
    ['CREATE TABLE t (id uuid NOT NULL PRIMARY KEY, n text NOT NULL);'],
    ['ALTER TABLE account ADD COLUMN note text NULL;'],
    ['ALTER TABLE account ADD COLUMN note text;'],
    ["ALTER TABLE account ADD COLUMN flags jsonb NOT NULL DEFAULT '{}'::jsonb;"],
    ['ALTER TABLE a ADD COLUMN n int NOT NULL DEFAULT 0, ADD COLUMN m int NULL CHECK (m IS NOT NULL OR n > 0);'],
    ["ALTER TABLE a ADD COLUMN s text NULL CONSTRAINT s_check CHECK (s IN ('renamed', 'type'));"],
    ['CREATE INDEX a_idx ON a (id);'],
    ['-- ALTER TABLE a RENAME COLUMN x TO y;\nCREATE TABLE b (id int);'],
    ['ALTER TABLE a ALTER COLUMN x SET DEFAULT 0;'],
  ])('nhận %j', (sql) => {
    expect(checkMigration(sql)).toEqual([]);
  });

  it('mọi migration hiện có trong apps/api/src/db/migrations qua được, CLI exit 0', () => {
    const result = spawnSync('node', [CHECK, MIGRATIONS_DIR], { encoding: 'utf8' });
    expect(result.stdout + result.stderr).not.toMatch(/RZ-79/);
    expect(result.status).toBe(0);
  });

  it('thông báo nêu luật và RZ-79', () => {
    const [violation] = checkMigration('ALTER TABLE a RENAME COLUMN x TO y;');
    expect(violation.message).toContain('DSN-1/RZ-79');
    expect(violation.statement).toBe('ALTER TABLE a RENAME COLUMN x TO y');
  });
});
