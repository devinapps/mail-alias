import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, SENSITIVE_KEY_PATTERN } from '../../apps/api/src/common/logging/logger';
import { SENSITIVE_KEY_SOURCE, scanLines } from './scan.mjs';

const SCAN = join(__dirname, 'scan.mjs');

const CLEAN = [
  { level: 30, time: 1, route: 'GET /mail/inbox', result: 'ok', durationMs: 12, referenceId: 'REF-1', msg: 'request' },
  { level: 30, time: 2, route: 'GET /mail/inbox', result: 'ok', msg: 'from l***@example.test', password: '[REDACTED]' },
];
const toText = (entries: object[]) => entries.map((e) => JSON.stringify(e)).join('\n') + '\n';

function run(input: string) {
  const dir = mkdtempSync(join(tmpdir(), 'log-scan-'));
  const file = join(dir, 'in.log');
  writeFileSync(file, input);
  return spawnSync('node', [SCAN, file], { encoding: 'utf8' });
}

describe('log-scan (SPEC-4/AC-50, DSN-1/RZ-93)', () => {
  it('SPEC-4/AC-50: log mẫu sạch qua, exit 0', () => {
    expect(scanLines(toText(CLEAN).split('\n'))).toEqual([]);
    expect(run(toText(CLEAN)).status).toBe(0);
  });

  it.each([
    ['mật khẩu', { route: 'POST /x', password: 'hunter2-value' }, 'hunter2-value'],
    ['token', { msg: 'call Bearer abc.DEF-123_xyz done' }, 'abc.DEF-123_xyz'],
    ['token trong URL', { msg: 'GET /cb?access_token=tok-777&a=1' }, 'tok-777'],
    ['bí mật', { clientSecret: 'S3cr3t-zzz' }, 'S3cr3t-zzz'],
    ['thân thư', { nested: { textBody: 'Xin chào, nội dung thư riêng' } }, 'nội dung thư riêng'],
    ['địa chỉ nguyên văn', { msg: 'to lan.nguyen@example.test' }, 'lan.nguyen'],
    ['JWT trần', { msg: 'x eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJl' }, 'eyJhbGci'],
  ])('SPEC-4/AC-50: log cấy %s bị báo, không in lại giá trị, exit 1', (_name, entry, leaked) => {
    const input = toText([...CLEAN, entry]);
    const findings = scanLines(input.split('\n'));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].line).toBe(3);
    const r = run(input);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain('line 3');
    expect(r.stdout + r.stderr).not.toContain(leaked);
  });

  it('SPEC-4/AC-50: đọc stdin', () => {
    const r = spawnSync('node', [SCAN], { input: toText([{ password: 'abc123456' }]), encoding: 'utf8' });
    expect(r.status).toBe(1);
  });

  it('SPEC-4/AC-50: danh sách khóa khớp bộ che của logger (không lệch)', () => {
    expect(SENSITIVE_KEY_SOURCE).toBe(SENSITIVE_KEY_PATTERN.source);
  });

  it('SPEC-4/AC-50: log của một lượt chạy qua createLogger sạch', () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(c, _e, done) {
        chunks.push(c.toString());
        done();
      },
    });
    const logger = createLogger({ stream });
    const child = logger.child({ route: 'GET /mail/inbox', user: 'lan.nguyen@example.test' });
    child.info({ headers: { authorization: 'Bearer abc.def', cookie: 'sid=1' }, password: 'p4ss' }, 'login lan.nguyen@example.test');
    child.info({ textBody: 'nội dung thư', raw: Buffer.from('x'), refresh_token: 'rt-1' }, 'GET /cb?code=zzz&token=yyy');
    child.error({ err: Object.assign(new Error('insufficientPermissions token=abc'), { code: 403 }) }, 'fail https://u:pw@host/x');
    const text = chunks.join('');
    expect(text).toContain('l***@example.test');
    expect(scanLines(text.split('\n'))).toEqual([]);
  });
});
