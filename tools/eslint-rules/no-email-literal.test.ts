import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import rule from './no-email-literal.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function lintWithRule(code: string): Linter.LintMessage[] {
  return new Linter().verify(code, [
    {
      files: ['**/*.js'],
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
      plugins: { local: { rules: { 'no-email-literal': rule } } },
      rules: { 'local/no-email-literal': 'error' },
    },
  ], 'sample.js');
}

async function lintWithRepoConfig(code: string, filePath: string) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, { filePath, warnIgnored: false });
  return result?.messages.filter((message) => message.ruleId === 'local/no-email-literal') ?? [];
}

describe('luật no-email-literal', () => {
  it('SPEC-4/AC-95 báo literal chuỗi là địa chỉ email', () => {
    const messages = lintWithRule("const mailbox = 'someone@example.com';");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.messageId).toBe('emailLiteral');
  });

  it('SPEC-4/AC-95 báo địa chỉ email nằm trong chuỗi dài và trong template literal', () => {
    expect(lintWithRule("const text = 'liên hệ ops.team+alert@mail.example.org ngay';")).toHaveLength(1);
    expect(lintWithRule('const text = `gửi tới ${name} hoặc a.b@c.io`;')).toHaveLength(1);
  });

  it('SPEC-4/AC-95 báo địa chỉ email viết thành chữ trong JSX', () => {
    expect(lintWithRule('const view = <p>admin@example.com</p>;')).toHaveLength(1);
  });

  it('SPEC-4/AC-95 không báo chuỗi không phải địa chỉ email', () => {
    const clean = [
      "import { Module } from '@nestjs/common';",
      "const scope = '@mail-alias/api';",
      "const pinned = 'zod@4.0.0';",
      "const at = '@';",
      "const key = 'ops.mailbox';",
    ].join('\n');
    expect(lintWithRule(clean)).toHaveLength(0);
  });
});

describe('cấu hình ESLint của repo', () => {
  it('SPEC-4/AC-95 mã không phải test mà chứa literal email thì lint báo lỗi', async () => {
    const messages = await lintWithRepoConfig("export const mailbox = 'someone@example.com';", 'apps/api/src/sample.ts');
    expect(messages).toHaveLength(1);
  });

  it('SPEC-4/AC-95 file test được dùng literal email làm dữ liệu mẫu', async () => {
    expect(await lintWithRepoConfig("export const mailbox = 'someone@example.com';", 'apps/api/src/sample.test.ts')).toHaveLength(0);
    expect(await lintWithRepoConfig("export const mailbox = 'someone@example.com';", 'apps/api/test/support/sample.ts')).toHaveLength(0);
  });

  it('SPEC-4/AC-95 quét mã nguồn của app không còn literal email', async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    const results = await eslint.lintFiles(['apps/**/src/**/*.{ts,tsx}']);
    expect(results.length).toBeGreaterThan(0);
    const offenders = results.flatMap((result) =>
      result.messages
        .filter((message) => message.ruleId === 'local/no-email-literal')
        .map((message) => `${result.filePath}:${message.line}`),
    );
    expect(offenders).toEqual([]);
  });
});
