import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: tools/iam-audit/audit.mjs không có khai báo kiểu
import { auditWorkflows } from '../../tools/iam-audit/audit.mjs';

// PLAN-5/TK-22, SPEC-4/AC-46, R-16, DSN-1/RZ-92: các workflow thật của repo chỉ dùng role OIDC, không có thông tin đăng nhập cá nhân.
const WORKFLOWS = resolve(__dirname, '../../.github/workflows');
// GitHub chạy cả .yml lẫn .yaml: kiểm cả hai đuôi, nếu không workflow .yaml chứa khóa cá nhân lọt qua.
const files = readdirSync(WORKFLOWS).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));

describe('workflow của repo không dùng thông tin đăng nhập cá nhân', () => {
  it('SPEC-4/AC-46 mọi workflow thật qua kiểm: không khóa AWS tĩnh, mọi bước đăng nhập AWS có role-to-assume', () => {
    expect(files).toContain('release.yml');
    const findings = auditWorkflows(files.map((name) => ({ name, text: readFileSync(join(WORKFLOWS, name), 'utf8') })));
    expect(findings).toEqual([]);
  });

  it('SPEC-4/AC-46 release.yml chỉ lấy quyền AWS bằng role OIDC từ biến của repo, không từ secret', () => {
    const text = readFileSync(join(WORKFLOWS, 'release.yml'), 'utf8').replace(/^\s*#.*$/gm, '');
    expect(text).toMatch(/role-to-assume:\s*\$\{\{\s*vars\.AWS_OIDC_ROLE_ARN\s*\}\}/);
    expect(text).not.toMatch(/secrets\.AWS_/);
  });
});
