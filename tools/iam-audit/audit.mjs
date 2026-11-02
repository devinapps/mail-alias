#!/usr/bin/env node
// SPEC-4/R-16, AC-46, DSN-1/RZ-92: kiểm danh sách danh tính có quyền trên hạ tầng. Hai nguồn:
//  1. Bản xuất IAM đã chuẩn hóa { users: [{ name, accessKeys: [{ id, status }] }], roles: [{ name }] } (operator gộp từ `aws iam list-users`,
//     `list-access-keys`, `list-roles`): mọi access key dài hạn của một người dùng IAM đều bị báo, kể cả khóa Inactive.
//  2. Các workflow: không dùng khóa AWS tĩnh hay hồ sơ cá nhân, và mỗi bước configure-aws-credentials phải có role-to-assume (OIDC).
// Dùng: node audit.mjs --iam <export.json> --workflows <thư mục>. Có phát hiện thì in JSON và exit 1.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Thiếu dữ liệu không được coi là sạch: bản xuất không có `users`, hoặc một người dùng không có `accessKeys`, nghĩa là chưa kiểm được khóa.
export function auditIamExport(data) {
  if (!Array.isArray(data?.users)) throw new Error('Bản xuất IAM thiếu mảng users');
  return data.users.flatMap((user) => {
    if (!Array.isArray(user.accessKeys)) throw new Error(`Người dùng ${user.name} thiếu mảng accessKeys trong bản xuất IAM`);
    return user.accessKeys.map((key) => ({ kind: 'iam_access_key', subject: user.name, detail: `${key.id} (${key.status})` }));
  });
}

// Tên biến hay khóa của thông tin đăng nhập AWS tĩnh; dùng trong cấu hình hay `secrets.` đều không đạt.
const STATIC_CREDENTIAL = /\b(AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|AWS_PROFILE|aws-access-key-id|aws-secret-access-key|aws-session-token)\b/;

// Bỏ ghi chú nhưng giữ nguyên số dòng (để báo đúng dòng): dòng chỉ có ghi chú thành rỗng, ghi chú cuối dòng (sau khoảng trắng và #) bị cắt.
const stripComments = (line) => (/^\s*#/.test(line) ? '' : line.replace(/\s#.*$/, ''));
const indentOf = (line) => line.length - line.trimStart().length;
const LOGIN = /^(\s*)(-\s+)?uses:\s*["']?aws-actions\/configure-aws-credentials@/;

export function auditWorkflows(files) {
  const findings = [];
  for (const { name, text } of files) {
    const lines = text.split('\n').map(stripComments);
    const match = STATIC_CREDENTIAL.exec(lines.join('\n'));
    if (match) findings.push({ kind: 'workflow_static_credential', subject: name, detail: match[1] });
    // Từng bước đăng nhập AWS phải có role-to-assume không rỗng trong chính bước đó: bước mở đầu bằng `- uses:` (hoặc `uses:` trong bước) và kéo
    // dài tới dòng kế tiếp thụt lề không sâu hơn mục `- ` của bước.
    lines.forEach((line, index) => {
      const login = LOGIN.exec(line);
      if (!login) return;
      const stepIndent = login[2] ? login[1].length : login[1].length - 2;
      let hasRole = false;
      for (let next = index + 1; next < lines.length; next++) {
        if (lines[next].trim() !== '' && indentOf(lines[next]) <= stepIndent) break;
        if (/^\s*role-to-assume:\s*\S/.test(lines[next])) hasRole = true;
      }
      if (!hasRole) findings.push({ kind: 'workflow_no_oidc_role', subject: name, detail: `bước configure-aws-credentials ở dòng ${index + 1} không có role-to-assume` });
    });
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
