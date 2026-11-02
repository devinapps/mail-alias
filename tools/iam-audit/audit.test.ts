import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditIamExport, auditWorkflows } from './audit.mjs';

// PLAN-5/TK-22, SPEC-4/R-16, DSN-1/RZ-92: kiểm danh tính có quyền trên hạ tầng từ bản xuất IAM và các workflow.
const AUDIT = join(__dirname, 'audit.mjs');

// Bản xuất IAM đã chuẩn hóa (do operator chạy `aws iam list-users`, `list-access-keys` và `list-roles` rồi gộp): người dùng kèm access key, và role.
const CLEAN_EXPORT = { users: [], roles: [{ name: 'mail-alias-ec2-staging' }, { name: 'mail-alias-github-oidc' }] };
const WITH_KEYS = {
  users: [
    { name: 'nguoi-a', accessKeys: [{ id: 'AKIA-DEMO-0001', status: 'Active' }] },
    { name: 'nguoi-b', accessKeys: [] },
    { name: 'nguoi-c', accessKeys: [{ id: 'AKIA-DEMO-0002', status: 'Inactive' }] },
  ],
  roles: [],
};

const OIDC_WORKFLOW = `
name: release
# Không dùng khóa: AWS_ACCESS_KEY_ID chỉ được nhắc trong ghi chú này.
permissions:
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-24.04
    steps:
      - uses: aws-actions/configure-aws-credentials@0123456789012345678901234567890123456789 # v4.3.1
        with:
          role-to-assume: \${{ vars.AWS_OIDC_ROLE_ARN }}
          aws-region: \${{ vars.AWS_REGION }}
`;

describe('kiểm danh tính có quyền trên hạ tầng', () => {
  it('SPEC-4/AC-46 bản xuất không có access key cá nhân nào thì không phát hiện gì', () => {
    expect(auditIamExport(CLEAN_EXPORT)).toEqual([]);
  });

  it('SPEC-4/AC-46 mọi access key dài hạn của một cá nhân bị báo, kể cả khóa Inactive; người không có khóa thì không', () => {
    expect(auditIamExport(WITH_KEYS)).toEqual([
      { kind: 'iam_access_key', subject: 'nguoi-a', detail: 'AKIA-DEMO-0001 (Active)' },
      { kind: 'iam_access_key', subject: 'nguoi-c', detail: 'AKIA-DEMO-0002 (Inactive)' },
    ]);
  });

  it('SPEC-4/AC-46 workflow chỉ dùng role OIDC thì không phát hiện gì (ghi chú nhắc tên biến không tính)', () => {
    expect(auditWorkflows([{ name: 'release.yml', text: OIDC_WORKFLOW }])).toEqual([]);
  });

  it.each([
    ['secret khóa truy cập', 'AWS_ACCESS_KEY_ID: ${{ secrets.AWS_ACCESS_KEY_ID }}'],
    ['khóa bí mật', 'aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}'],
    ['hồ sơ đăng nhập cá nhân', 'AWS_PROFILE: ca-nhan'],
  ])('SPEC-4/AC-46 workflow dùng %s thay vì OIDC bị báo, nêu tên tệp', (_name, line) => {
    const text = `${OIDC_WORKFLOW}\n      - run: echo\n        env:\n          ${line}\n`;
    const findings = auditWorkflows([{ name: 'bad.yml', text }]);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((finding) => finding.kind === 'workflow_static_credential' && finding.subject === 'bad.yml')).toBe(true);
  });

  it('SPEC-4/AC-46 bước configure-aws-credentials không có role-to-assume bị báo', () => {
    const text = OIDC_WORKFLOW.replace('role-to-assume: ${{ vars.AWS_OIDC_ROLE_ARN }}', 'aws-region-only: x');
    expect(auditWorkflows([{ name: 'norole.yml', text }])).toMatchObject([{ kind: 'workflow_no_oidc_role', subject: 'norole.yml' }]);
  });

  it('SPEC-4/AC-46 bản xuất thiếu dữ liệu không bị coi là sạch: thiếu users, hoặc một người dùng thiếu accessKeys, thì từ chối', () => {
    expect(() => auditIamExport({})).toThrow(/users/);
    expect(() => auditIamExport({ users: [{ name: 'nguoi-a' }] })).toThrow(/nguoi-a.*accessKeys/);
    expect(() => auditIamExport({ users: [{ name: 'nguoi-a', accessKeys: 'khong-phai-mang' }] })).toThrow(/accessKeys/);
  });

  it('SPEC-4/AC-46 mỗi bước configure-aws-credentials phải có role-to-assume không rỗng, kể cả khi viết có dấu nháy hoặc để trống', () => {
    const step = (uses: string, withBlock: string) => `jobs:\n  deploy:\n    steps:\n      - uses: ${uses}\n${withBlock}      - run: echo xong\n`;
    const noRole = auditWorkflows([{ name: 'quoted.yml', text: step('"aws-actions/configure-aws-credentials@v4"', '        with:\n          aws-region: r\n') }]);
    expect(noRole).toEqual([{ kind: 'workflow_no_oidc_role', subject: 'quoted.yml', detail: 'bước configure-aws-credentials ở dòng 4 không có role-to-assume' }]);
    const emptyRole = auditWorkflows([{ name: 'empty.yml', text: step('aws-actions/configure-aws-credentials@v4', '        with:\n          role-to-assume:\n          aws-region: r\n') }]);
    expect(emptyRole.map((finding) => finding.kind)).toEqual(['workflow_no_oidc_role']);
    const ok = auditWorkflows([{ name: 'ok.yml', text: step("'aws-actions/configure-aws-credentials@v4'", '        with:\n          role-to-assume: ${{ vars.AWS_OIDC_ROLE_ARN }}\n') }]);
    expect(ok).toEqual([]);
  });

  it.each([
    ['aws configure set viết thường', 'run: aws configure set aws_access_key_id AKIA-DEMO'],
    ['khóa bí mật viết thường', 'run: aws configure set aws_secret_access_key demo'],
  ])('SPEC-4/AC-46 workflow đặt khóa AWS bằng CLI (%s) bị báo dù không có bước configure-aws-credentials', (_name, line) => {
    const text = `jobs:\n  deploy:\n    steps:\n      - ${line}\n`;
    expect(auditWorkflows([{ name: 'cli.yml', text }]).map((finding) => finding.kind)).toEqual(['workflow_static_credential']);
  });

  it.each(['""', "''", 'null', '~'])('SPEC-4/AC-46 role-to-assume có giá trị rỗng (%s) bị báo như thiếu role', (value) => {
    const text = `jobs:\n  deploy:\n    steps:\n      - uses: aws-actions/configure-aws-credentials@v4\n        with:\n          role-to-assume: ${value}\n`;
    expect(auditWorkflows([{ name: 'blank.yml', text }]).map((finding) => finding.kind)).toEqual(['workflow_no_oidc_role']);
  });

  it('SPEC-4/AC-46 with đứng trước uses trong cùng một bước vẫn được tính; role của bước khác không được tính', () => {
    const before = 'jobs:\n  deploy:\n    steps:\n      - with:\n          role-to-assume: ${{ vars.AWS_OIDC_ROLE_ARN }}\n        uses: aws-actions/configure-aws-credentials@v4\n';
    expect(auditWorkflows([{ name: 'before.yml', text: before }])).toEqual([]);
    const other = 'jobs:\n  deploy:\n    steps:\n      - uses: aws-actions/configure-aws-credentials@v4\n      - uses: other/action@v1\n        with:\n          role-to-assume: ${{ vars.AWS_OIDC_ROLE_ARN }}\n';
    expect(auditWorkflows([{ name: 'other.yml', text: other }]).map((finding) => finding.kind)).toEqual(['workflow_no_oidc_role']);
  });

  it('SPEC-4/AC-46 CLI: bản xuất và workflow sạch thì exit 0; có khóa cá nhân thì exit 1 và in phát hiện', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iam-audit-'));
    mkdirSync(join(dir, 'workflows'));
    writeFileSync(join(dir, 'workflows/release.yml'), OIDC_WORKFLOW);
    writeFileSync(join(dir, 'clean.json'), JSON.stringify(CLEAN_EXPORT));
    writeFileSync(join(dir, 'keys.json'), JSON.stringify(WITH_KEYS));

    const clean = spawnSync('node', [AUDIT, '--iam', join(dir, 'clean.json'), '--workflows', join(dir, 'workflows')], { encoding: 'utf8' });
    expect(clean.status, clean.stderr).toBe(0);
    const dirty = spawnSync('node', [AUDIT, '--iam', join(dir, 'keys.json'), '--workflows', join(dir, 'workflows')], { encoding: 'utf8' });
    expect(dirty.status).toBe(1);
    expect(dirty.stdout).toContain('AKIA-DEMO-0001');
  });
});
