#!/usr/bin/env node
// SPEC-4/R-03, SPEC-4/AC-11, DSN-1/RZ-79: kiểm tĩnh migration chỉ theo kiểu expand-contract để bản trước đọc được dữ liệu:
// chỉ thêm (bảng, cột có thể NULL hoặc có mặc định, index); cấm đổi tên, đổi kiểu, đặt NOT NULL không mặc định, DROP.
// Dùng: `node check.mjs [thư mục|tệp .sql ...]` (mặc định apps/api/src/db/migrations). Exit 0 sạch, 1 có vi phạm.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = resolve(HERE, '../../apps/api/src/db/migrations');

export const MESSAGES = {
  DROP: 'DROP bị cấm: bản trước còn đọc đối tượng này (DSN-1/RZ-79)',
  RENAME: 'Đổi tên bị cấm: bản trước còn đọc tên cũ (DSN-1/RZ-79)',
  TYPE: 'Đổi kiểu cột bị cấm: bản trước còn đọc kiểu cũ (DSN-1/RZ-79)',
  NOT_NULL: 'NOT NULL không mặc định bị cấm: bản trước không ghi cột này (DSN-1/RZ-79)',
};

// Thay chú thích bằng khoảng trắng và làm trống ruột chuỗi, định danh "...", thân $tag$...$tag$; giữ nguyên độ dài để cắt câu lệnh gốc.
function mask(sql) {
  const out = sql.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? sql.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && sql[i + 1] === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < sql.length && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') (depth += 1), (j += 2);
        else if (sql[j] === '*' && sql[j + 1] === '/') (depth -= 1), (j += 2);
        else j += 1;
      }
      blank(i, j);
      i = j;
    } else if (c === "'" || c === '"') {
      const escapes = c === "'" && /[eE]/.test(sql[i - 1] ?? '') && !/\w/.test(sql[i - 2] ?? '');
      let j = i + 1;
      while (j < sql.length) {
        if (escapes && sql[j] === '\\') j += 2;
        else if (sql[j] === c && sql[j + 1] === c) j += 2;
        else if (sql[j] === c) break;
        else j += 1;
      }
      blank(i + 1, j);
      i = j + 1;
    } else if (c === '$') {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))?.[0];
      if (tag === undefined) {
        i += 1;
        continue;
      }
      const end = sql.indexOf(tag, i + tag.length);
      const stop = end === -1 ? sql.length : end;
      blank(i + tag.length, stop);
      i = stop + tag.length;
    } else {
      i += 1;
    }
  }
  return out.join('');
}

// Bỏ phần trong ngoặc (CHECK, kiểu có tham số) để chỉ còn mức trên cùng của mệnh đề.
function topLevel(text) {
  let depth = 0;
  let out = '';
  for (const c of text) {
    if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (depth === 0) out += c;
  }
  return out;
}

function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (text[i] === separator && depth === 0) {
      parts.push([start, i]);
      start = i + 1;
    }
  }
  parts.push([start, text.length]);
  return parts;
}

const ADD_COLUMN = /\bADD\s+(?!CONSTRAINT\b|PRIMARY\b|UNIQUE\b|CHECK\b|FOREIGN\b|EXCLUDE\b)/i;

// Mệnh đề ADD [COLUMN] có NOT NULL (không phải IS NOT NULL) mà không DEFAULT hay GENERATED.
function addsNotNullWithoutDefault(code) {
  if (!/^\s*ALTER\s+TABLE\b/i.test(code)) return false;
  return splitTopLevel(code, ',').some(([from, to]) => {
    const clause = code.slice(from, to);
    const match = ADD_COLUMN.exec(clause);
    if (!match) return false;
    const body = topLevel(clause.slice(match.index));
    return /(?<!\bIS\s+)\bNOT\s+NULL\b/i.test(body) && !/\b(DEFAULT|GENERATED)\b/i.test(body);
  });
}

const RULES = [
  ['DROP', (code) => /\bDROP\b/i.test(code)],
  ['RENAME', (code) => /\bRENAME\b/i.test(code)],
  // SPEC-4/R-03: ALTER [COLUMN] x [SET DATA] TYPE trong ALTER TABLE.
  ['TYPE', (code) => /^\s*ALTER\s+TABLE\b/i.test(code) && /\bALTER\s+(?:COLUMN\s+)?\S+\s+(?:SET\s+DATA\s+)?TYPE\b/i.test(code)],
  ['NOT_NULL', (code) => /\bSET\s+NOT\s+NULL\b/i.test(code) || addsNotNullWithoutDefault(code)],
];

export function checkMigration(sql) {
  const masked = mask(sql);
  const violations = [];
  for (const [from, to] of splitTopLevel(masked, ';')) {
    const code = masked.slice(from, to);
    if (code.trim() === '') continue;
    const statement = sql.slice(from, to).trim();
    for (const [rule, test] of RULES) {
      if (test(code)) violations.push({ rule, message: MESSAGES[rule], statement });
    }
  }
  return violations;
}

function sqlFiles(target) {
  if (!statSync(target).isDirectory()) return [target];
  return readdirSync(target)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => join(target, name));
}

function main(args) {
  const files = (args.length > 0 ? args : [MIGRATIONS_DIR]).flatMap(sqlFiles);
  let found = 0;
  for (const file of files) {
    for (const v of checkMigration(readFileSync(file, 'utf8'))) {
      found += 1;
      console.error(`${basename(file)}: ${v.rule}: ${v.message}: ${v.statement}`);
    }
  }
  return found === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
