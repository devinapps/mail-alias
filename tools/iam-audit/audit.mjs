#!/usr/bin/env node
// SPEC-4/R-16, AC-46, DSN-1/RZ-92: kiểm danh sách danh tính có quyền trên hạ tầng. Hai nguồn:
//  1. Bản xuất IAM đã chuẩn hóa { users: [{ name, accessKeys: [{ id, status }] }], roles: [{ name }] } (operator gộp từ `aws iam list-users`,
//     `list-access-keys`, `list-roles`): mọi access key dài hạn của một người dùng IAM đều bị báo, kể cả khóa Inactive.
//  2. Các workflow: không dùng khóa AWS tĩnh hay hồ sơ cá nhân, và mỗi bước configure-aws-credentials phải có role-to-assume (OIDC).
// Dùng: node audit.mjs --iam <export.json> --workflows <thư mục>. Có phát hiện thì in JSON và exit 1.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function auditIamExport({ users = [] }) {
  return users.flatMap((user) => (user.accessKeys ?? []).map((key) => ({ kind: 'iam_access_key', subject: user.name, detail: `${key.id} (${key.status})` })));
}

// Tên biến hay khóa của thông tin đăng nhập AWS tĩnh; dùng trong cấu hình hay `secrets.` đều không đạt.
const STATIC_CREDENTIAL = /\b(AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|AWS_PROFILE|aws-access-key-id|aws-secret-access-key|aws-session-token)\b/;

// Bỏ dòng ghi chú; ghi chú cuối dòng (sau khoảng trắng và #) cũng bỏ.
const withoutComments = (text) => text.replace(/^\s*#.*$/gm, '').replace(/\s#.*$/gm, '');

export function auditWorkflows(files) {
  const findings = [];
  for (const { name, text } of files) {
    const body = withoutComments(text);
    const match = STATIC_CREDENTIAL.exec(body);
    if (match) findings.push({ kind: 'workflow_static_credential', subject: name, detail: match[1] });
    const logins = (body.match(/uses:\s*aws-actions\/configure-aws-credentials@/g) ?? []).length;
    const roles = (body.match(/^\s*role-to-assume:/gm) ?? []).length;
    if (logins !== roles) findings.push({ kind: 'workflow_no_oidc_role', subject: name, detail: `${logins} bước configure-aws-credentials, ${roles} role-to-assume` });
  }
  return findings;
}

function main(argv) {
  const arg = (flag) => argv[argv.indexOf(flag) + 1];
  if (!argv.includes('--iam') || !argv.includes('--workflows')) throw new Error('Dùng: audit.mjs --iam <export.json> --workflows <thư mục>');
  const dir = arg('--workflows');
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
  const findings = [...auditIamExport(JSON.parse(readFileSync(arg('--iam'), 'utf8'))), ...auditWorkflows(files)];
  if (findings.length > 0) {
    process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
}
