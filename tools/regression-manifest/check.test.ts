import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTree } from './check.mjs';

const CHECK = join(__dirname, 'check.mjs');
const manifest = JSON.parse(readFileSync(join(__dirname, 'regression-manifest.json'), 'utf8')) as {
  categories: { name: string; acs: string[] }[];
};

const FULL: Record<string, string> = {
  'api/login.test.ts': "it('SPEC-1/AC-05 mật khẩu sai', () => {});\n",
  'api/isolation.suite.ts': "  it('SPEC-4/AC-41 404 giữa alias', async () => {});\n",
  'api/roles.test.ts':
    "it('SPEC-1/AC-29 a', () => {});\nit('SPEC-1/AC-32 b', () => {});\ntest(\"SPEC-1/AC-37 c\", () => {});\n",
  'api/update.test.ts': 'it(`SPEC-1/AC-38 đổi một trường`, () => {});\n',
};

function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'regression-manifest-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const runCli = (dir: string) => spawnSync('node', [CHECK, dir], { encoding: 'utf8' });

// SPEC-4/R-21, DSN-1/RZ-97: bốn loại regression test nêu tên phải có trong bộ test của bản clone mới.
describe('regression-manifest (SPEC-4/R-21, DSN-1/RZ-97)', () => {
  it('SPEC-4/AC-59 bản kê có đủ bốn loại bằng mã AC', () => {
    expect(manifest.categories.map((c) => c.name)).toEqual([
      'sai mật khẩu',
      '404 giữa alias',
      'tách vai trò',
      'đổi một trường',
    ]);
    expect(manifest.categories.flatMap((c) => c.acs)).toEqual([
      'SPEC-1/AC-05',
      'SPEC-4/AC-41',
      'SPEC-1/AC-29',
      'SPEC-1/AC-32',
      'SPEC-1/AC-37',
      'SPEC-1/AC-38',
    ]);
  });

  it('SPEC-4/AC-59 cây mẫu đủ bốn loại qua: exit 0', () => {
    expect(checkTree(tree(FULL))).toEqual([]);
    expect(runCli(tree(FULL)).status).toBe(0);
  });

  it('SPEC-4/AC-59 cây thiếu một loại bị báo tên loại và mã AC, exit 1', () => {
    const missing = { ...FULL };
    delete missing['api/update.test.ts'];
    expect(checkTree(tree(missing))).toEqual([{ category: 'đổi một trường', ac: 'SPEC-1/AC-38', reason: 'thiếu' }]);
    const result = runCli(tree(missing));
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('đổi một trường');
    expect(result.stdout + result.stderr).toContain('SPEC-1/AC-38');
  });

  it.each([
    ["it.skip('SPEC-1/AC-05 x', () => {});"],
    ["test.skip('SPEC-1/AC-05 x', () => {});"],
    ["it.todo('SPEC-1/AC-05 x');"],
    ["xit('SPEC-1/AC-05 x', () => {});"],
  ])('SPEC-4/AC-59 test bị skip vẫn bị báo: %s', (line) => {
    const problems = checkTree(tree({ ...FULL, 'api/login.test.ts': `${line}\n` }));
    expect(problems).toEqual([{ category: 'sai mật khẩu', ac: 'SPEC-1/AC-05', reason: 'bị skip' }]);
  });

  it('SPEC-4/AC-59 mã AC chỉ khớp ở đầu tiêu đề test, không khớp mã dài hơn (AC-050) hay tệp không phải test', () => {
    const problems = checkTree(
      tree({ ...FULL, 'api/login.test.ts': "it('SPEC-1/AC-050 x', () => {});\n", 'api/note.ts': "it('SPEC-1/AC-05 x')\n" }),
    );
    expect(problems).toEqual([{ category: 'sai mật khẩu', ac: 'SPEC-1/AC-05', reason: 'thiếu' }]);
  });

  it('SPEC-4/AC-59 cây thật của repo đủ bốn loại', () => {
    expect(checkTree(join(__dirname, '../..'))).toEqual([]);
  });
});
