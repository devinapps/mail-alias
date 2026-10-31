import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ENTRYPOINT = resolve(__dirname, '../docker/web-static-entrypoint.sh');

// Địa chỉ ghép lúc chạy (lint cấm literal địa chỉ email, SPEC-4/AC-95).
const email = (name: string) => [name, 'example.invalid'].join('@');
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

// SPEC-1/R-13, DSN-1/RZ-13: địa chỉ liên hệ của trang đăng nhập nằm trong cấu hình môi trường, đổi bằng khởi động lại, không sửa mã.
describe('địa chỉ liên hệ hỗ trợ của trang đăng nhập (SPEC-1/R-13)', () => {
  const root = mkdtempSync(join(tmpdir(), 'support-contact-'));
  const source = join(root, 'source');
  const target = join(root, 'target');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const run = (supportEmail: string) =>
    spawnSync('sh', [ENTRYPOINT], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { PATH: process.env.PATH, WEB_SOURCE_DIR: source, WEB_TARGET_DIR: target, API_URL: 'https://app.example.invalid', SUPPORT_CONTACT_EMAIL: supportEmail },
    });
  const config = () => JSON.parse(readFileSync(join(target, 'config.json'), 'utf8')) as { supportContactEmail: string };

  it('SPEC-1/AC-25 đổi biến SUPPORT_CONTACT_EMAIL rồi chạy lại entrypoint thì config.json mang địa chỉ mới và các tệp web không đổi', () => {
    mkdirSync(join(source, 'assets'), { recursive: true });
    writeFileSync(join(source, 'index.html'), '<!doctype html><title>web</title>');
    writeFileSync(join(source, 'assets/app-1.js'), 'console.log(1)');
    mkdirSync(target);

    expect(run(email('it')).status).toBe(0);
    expect(config().supportContactEmail).toBe(email('it'));
    const before = { html: sha(join(target, 'index.html')), js: sha(join(target, 'assets/app-1.js')) };

    expect(run(email('help')).status).toBe(0);
    expect(config().supportContactEmail).toBe(email('help'));
    expect({ html: sha(join(target, 'index.html')), js: sha(join(target, 'assets/app-1.js')) }).toEqual(before);
  });
});
