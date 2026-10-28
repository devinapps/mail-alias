import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, ConfigModule } from './config.module';
import { ConfigError, loadConfigOrExit, parseConfig } from './config.loader';

// Cấu hình tối thiểu: chỉ các khóa bắt buộc, không có mặc định.
const REQUIRED = `
ops:
  mailbox: ops@example.test
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
`;

describe('SPEC-4/AC-13 feature switch không đặt thì tính năng tắt', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'config-test-'));
    file = join(dir, 'staging.yaml');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('SPEC-4/AC-13: cấu hình không đặt features.mail_search, app khởi động và tìm kiếm mail tắt', async () => {
    writeFileSync(file, REQUIRED);
    vi.stubEnv('CONFIG_FILE', file);

    @Module({ imports: [ConfigModule] })
    class ProbeModule {}

    const app = await NestFactory.createApplicationContext(ProbeModule, { logger: false });
    expect(app.get(CONFIG).features.mail_search).toBe(false);
    await app.close();
  });

  it('SPEC-4/AC-13: gỡ switch khỏi cấu hình (không có cả mục features) vẫn tắt', () => {
    expect(parseConfig(REQUIRED).features.mail_search).toBe(false);
  });

  it('SPEC-4/AC-13: switch đặt true thì bật', () => {
    const config = parseConfig(`${REQUIRED}features:\n  mail_search: true\n`);
    expect(config.features.mail_search).toBe(true);
  });
});

describe('DSN-1/RZ-80 thiếu khóa bắt buộc thì thoát và nêu tên khóa', () => {
  it('DSN-1/RZ-80: thiếu ops.mailbox, lỗi nêu đúng khóa ops.mailbox', () => {
    expect(() => parseConfig('release:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\n')).toThrow(
      /ops\.mailbox/,
    );
  });

  it('DSN-1/DM-45: thiếu release.lock_stale_after (không có mặc định), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig('ops:\n  mailbox: ops@example.test\nweb:\n  origin: https://app.example.test\n')).toThrow(
      /release\.lock_stale_after/,
    );
  });

  it('DSN-1/RZ-89: thiếu web.origin, lỗi nêu đúng khóa', () => {
    expect(() => parseConfig('ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\n')).toThrow(
      /web\.origin/,
    );
  });

  it('DSN-1/RZ-80: tệp rỗng thì nêu tất cả khóa thiếu trong cùng một lỗi', () => {
    try {
      parseConfig('');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).keys).toEqual(['ops.mailbox', 'release.lock_stale_after', 'web.origin']);
    }
  });

  it('DSN-1/RZ-80: giá trị sai kiểu thì nêu tên khóa', () => {
    expect(() => parseConfig(REQUIRED.replace('ops@example.test', 'khong-phai-dia-chi'))).toThrow(/ops\.mailbox/);
  });

  it('DSN-1/RZ-80: loadConfigOrExit thoát với mã 1 và in tên khóa ra stderr', () => {
    const dir = mkdtempSync(join(tmpdir(), 'config-test-'));
    const file = join(dir, 'production.yaml');
    writeFileSync(file, 'web:\n  origin: https://app.example.test\n');
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigOrExit(file, { exit, log });
    rmSync(dir, { recursive: true, force: true });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls.flat().join('\n')).toContain('ops.mailbox');
    expect(log.mock.calls.flat().join('\n')).toContain('release.lock_stale_after');
  });
});

describe('DSN-1/DM-38..DM-44 mặc định của khóa không bắt buộc', () => {
  const config = parseConfig(REQUIRED);

  it('DSN-1/DM-38: limits.attachment_per_mail_bytes mặc định 26 214 400', () => {
    expect(config.limits.attachment_per_mail_bytes).toBe(26_214_400);
  });

  it('DSN-1/DM-39: limits.drive_upload_bytes mặc định 268 435 456', () => {
    expect(config.limits.drive_upload_bytes).toBe(268_435_456);
  });

  it('DSN-1/DM-40: limits.unsent_upload_per_alias_bytes mặc định 52 428 800', () => {
    expect(config.limits.unsent_upload_per_alias_bytes).toBe(52_428_800);
  });

  it('DSN-1/DM-41: limits.drive_quota_per_alias_bytes mặc định 10 737 418 240', () => {
    expect(config.limits.drive_quota_per_alias_bytes).toBe(10_737_418_240);
  });

  it('DSN-1/DM-44: company.timezone mặc định Asia/Ho_Chi_Minh', () => {
    expect(config.company.timezone).toBe('Asia/Ho_Chi_Minh');
  });

  it('DSN-1/DM-10: session.ttl mặc định 24 giờ, tính bằng giây', () => {
    expect(config.session.ttl).toBe(86_400);
  });

  it('DSN-1/RZ-89: giá trị trong tệp thay mặc định, ops.mailbox và web.origin lấy từ tệp', () => {
    const custom = parseConfig(`${REQUIRED}limits:\n  drive_upload_bytes: 1000\nsession:\n  ttl: 2h\ncompany:\n  timezone: UTC\n`);
    expect(custom.limits.drive_upload_bytes).toBe(1000);
    expect(custom.session.ttl).toBe(7200);
    expect(custom.company.timezone).toBe('UTC');
    expect(custom.ops.mailbox).toBe('ops@example.test');
    expect(custom.web.origin).toBe('https://app.example.test');
  });

  it('DSN-1/RZ-93: http.body_limit_bytes có mặc định 1 048 576', () => {
    expect(config.http.body_limit_bytes).toBe(1_048_576);
  });

  it('DSN-1/DM-45: release.lock_stale_after đổi sang giây', () => {
    expect(config.release.lock_stale_after).toBe(900);
  });
});
