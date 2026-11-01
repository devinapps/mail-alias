#!/usr/bin/env node
// SPEC-4/AC-50, SPEC-4/R-17, DSN-1/RZ-93: quét luồng log JSON (một đối tượng mỗi dòng) tìm mật khẩu, token, bí mật,
// nội dung thư và địa chỉ nguyên văn. Dùng: `node scan.mjs [tệp]` (không có tệp thì đọc stdin).
// Exit 0 sạch, 1 có phát hiện. Chỉ in dòng số, loại và tên khóa; KHÔNG BAO GIỜ in lại giá trị.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Bản sao của SENSITIVE_KEY_PATTERN trong apps/api/src/common/logging/logger.ts (PLAN-1/TK-10): .mjs chạy bằng
// node trần nên không import được tệp .ts. scan.test.ts khẳng định hai nguồn giống nhau để danh sách không lệch.
export const SENSITIVE_KEY_SOURCE =
  'pass(word)?|token|secret|authorization|cookie|api[-_]?key|private[-_]?key|credential|body|subject|snippet|html|text|raw|content|attachment|file(name)?';
const SENSITIVE_KEY = new RegExp(SENSITIVE_KEY_SOURCE, 'i');

// Giá trị mà bộ che của logger để lại: coi là sạch.
const MASKED = new Set(['[REDACTED]', '[Circular]', '[Truncated]']);

// Mẫu trong giá trị chuỗi (đối ứng với scrubString của logger; chuỗi đã che chứa [REDACTED] hay `*` nên không khớp).
const STRING_PATTERNS = [
  ['bearer-credential', /\b(?:Bearer|Basic)\s+(?!\[REDACTED\])[A-Za-z0-9._~+/=-]+/i],
  ['key-value-secret', /[\w-]*(?:token|code|pass(?:word)?|secret|key)[\w-]*=(?!\[REDACTED\])[^&\s"';,]+/i],
  ['url-userinfo-password', /\/\/[^/\s:@[]+:(?!\[REDACTED\])[^@\s/]+@/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/],
  ['private-key-block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['json-secret-in-string', /["']?(?:pass(?:word)?|token|secret|api[-_]?key|authorization)["']?\s*:\s*["']?(?!\[REDACTED\])[^\s"',}]{3,}/i],
  // Địa chỉ nguyên văn; dạng che `l***@domain` không khớp vì `*` đứng trước `@`.
  ['email-address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*/],
];

function walk(value, path, found) {
  if (typeof value === 'string') {
    for (const [kind, pattern] of STRING_PATTERNS) {
      if (pattern.test(value)) found.push({ kind, key: path });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, `${path}[${i}]`, found));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const childPath = path === '' ? key : `${path}.${key}`;
      if (SENSITIVE_KEY.test(key)) {
        // Khóa nhạy cảm chỉ sạch khi giá trị là dấu che (hoặc rỗng).
        if (child !== null && child !== undefined && child !== '' && !MASKED.has(child)) {
          found.push({ kind: 'sensitive-key', key: childPath });
        }
      } else {
        walk(child, childPath, found);
      }
    }
  }
}

// Trả về [{ line, kind, key }] (line đánh số từ 1); không chứa giá trị.
export function scanLines(lines) {
  const findings = [];
  lines.forEach((text, index) => {
    if (text.trim() === '') return;
    let entry;
    try {
      entry = JSON.parse(text);
    } catch {
      entry = text; // dòng không phải JSON vẫn bị quét như chuỗi
    }
    const found = [];
    walk(entry, '', found);
    for (const f of found) findings.push({ line: index + 1, ...f });
  });
  return findings;
}

function main() {
  const file = process.argv[2];
  const input = readFileSync(file ?? 0, 'utf8');
  const findings = scanLines(input.split('\n'));
  for (const f of findings) {
    console.log(`line ${f.line}: ${f.kind}${f.key ? ` at ${f.key}` : ''}`);
  }
  if (findings.length > 0) {
    console.log(`log-scan: ${findings.length} finding(s)`);
    process.exit(1);
  }
  console.log('log-scan: clean');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
