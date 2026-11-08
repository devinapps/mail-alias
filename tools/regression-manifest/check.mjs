#!/usr/bin/env node
// SPEC-4/R-21, SPEC-4/AC-59, DSN-1/RZ-97: bộ test của bản clone mới phải có các regression test nêu tên
// (sai mật khẩu, 404 giữa alias, tách vai trò, đổi một trường). Quét tiêu đề test, báo mã AC thiếu hay bị skip.
// Dùng: `node check.mjs [thư mục gốc]` (mặc định gốc repo). Exit 0 đủ, 1 có mục thiếu hay bị skip.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const MANIFEST = JSON.parse(readFileSync(join(HERE, 'regression-manifest.json'), 'utf8'));
const TEST_FILE = /\.(test|spec|suite)\.(ts|tsx|mts|js|mjs)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report']);

function* testFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* testFiles(join(dir, entry.name));
    } else if (TEST_FILE.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Tiêu đề bắt đầu bằng mã AC, theo sau không phải chữ số (để AC-05 không khớp AC-050).
function titleRegex(ac) {
  return new RegExp(`\\b(x?it|x?test)((?:\\.\\w+)*)\\s*\\(\\s*['"\`]${escape(ac)}(?![0-9])`, 'g');
}

// Trả về danh sách { category, ac, reason } với reason 'thiếu' hoặc 'bị skip'; rỗng nghĩa là đủ.
export function checkTree(root = ROOT) {
  const sources = [...testFiles(root)].map((f) => readFileSync(f, 'utf8'));
  const problems = [];
  for (const { name, acs } of MANIFEST.categories) {
    for (const ac of acs) {
      let active = false;
      let skipped = false;
      for (const src of sources) {
        for (const m of src.matchAll(titleRegex(ac))) {
          const isSkip = m[1].startsWith('x') || /\.(skip|todo)\b/.test(m[2]);
          if (isSkip) skipped = true;
          else active = true;
        }
      }
      if (!active) problems.push({ category: name, ac, reason: skipped ? 'bị skip' : 'thiếu' });
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkTree(resolve(process.argv[2] ?? ROOT));
  for (const p of problems) console.error(`${p.category}: ${p.ac} ${p.reason}`);
  if (problems.length > 0) process.exit(1);
  console.log('Đủ các regression test trong bản kê (SPEC-4/R-21).');
}
