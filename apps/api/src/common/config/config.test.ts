import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, ConfigModule } from './config.module';
import { ConfigError, loadConfigFromEnvOrExit, loadConfigOrExit, parseConfig } from './config.loader';

// Cấu hình tối thiểu: chỉ các khóa bắt buộc, không có mặc định.
// 1_048_576 chỉ là giá trị thử (SPEC-4/AC-48), không phải mặc định của schema.
const REQUIRED = `
ops:
  mailbox: ops@example.test
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
gmail_push:
  oidc_audience: https://app.example.test/internal/gmail/push
  oidc_service_account: push@example.test
mail:
  signing_key_param: /test/secrets/mail-signing-key
  temp_dir: /tmp/mail-alias
`;

const withoutLine = (text: string, line: string) =>
  text
    .split('\n')
    .filter((current) => current.trim() !== line)
    .join('\n');

function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).message;
  }
  return expect.unreachable();
}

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

describe('SPEC-4/AC-13 feature switch không đặt thì tính năng tắt', () => {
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
    expect(() => parseConfig(withoutLine(REQUIRED, 'mailbox: ops@example.test'))).toThrow(/ops\.mailbox/);
  });

  it('DSN-1/DM-45: thiếu release.lock_stale_after (không có mặc định), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, 'lock_stale_after: 15m'))).toThrow(/release\.lock_stale_after/);
  });

  it('DSN-1/RZ-89: thiếu web.origin, lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, 'origin: https://app.example.test'))).toThrow(/web\.origin/);
  });

  it('DSN-1/RZ-93: thiếu http.body_limit_bytes (không có mặc định), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, 'body_limit_bytes: 1048576'))).toThrow(/http\.body_limit_bytes/);
  });

  it('DSN-1/RZ-80: mục chứa khóa bắt buộc nhưng không có khóa nào thì nêu tất cả khóa thiếu trong cùng một lỗi', () => {
    try {
      parseConfig('{}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).keys).toEqual([
        'ops.mailbox',
        'release.lock_stale_after',
        'web.origin',
        'gmail_push.oidc_audience',
        'gmail_push.oidc_service_account',
        'mail.signing_key_param',
        'mail.temp_dir',
        'http.body_limit_bytes',
      ]);
    }
  });

  it('DSN-1/RZ-80: giá trị sai kiểu thì nêu tên khóa', () => {
    expect(() => parseConfig(REQUIRED.replace('ops@example.test', 'khong-phai-dia-chi'))).toThrow(/ops\.mailbox/);
  });

  it('DSN-1/RZ-80: loadConfigOrExit thoát với mã 1 và in tên khóa ra stderr', () => {
    writeFileSync(file, 'web:\n  origin: https://app.example.test\n');
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigOrExit(file, { exit, log });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls.flat().join('\n')).toContain('ops.mailbox');
    expect(log.mock.calls.flat().join('\n')).toContain('release.lock_stale_after');
  });

  it('DSN-1/RZ-80: thiếu biến môi trường CONFIG_FILE thì thoát với mã 1 và nêu tên biến', () => {
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigFromEnvOrExit({}, { exit, log });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls.flat().join('\n')).toContain('CONFIG_FILE');
  });

  it('DSN-1/RZ-80: có CONFIG_FILE thì nạp tệp đó', () => {
    writeFileSync(file, REQUIRED);
    const exit = vi.fn() as unknown as (code: number) => never;
    const config = loadConfigFromEnvOrExit({ CONFIG_FILE: file }, { exit, log: vi.fn() });
    expect(config.ops.mailbox).toBe('ops@example.test');
    expect(exit).not.toHaveBeenCalled();
  });
});

describe('DSN-1/RZ-80 tệp YAML hỏng không làm lộ nội dung', () => {
  it('YAML sai cú pháp: lỗi chỉ nêu dòng và cột, không chứa nội dung tệp', () => {
    const message = messageOf(() => parseConfig('ops:\n  mailbox: [secret-value'));
    expect(message).not.toContain('secret-value');
    expect(message).toMatch(/dòng \d+, cột \d+/);
  });

  it('YAML sai cú pháp: loadConfigOrExit không in nội dung tệp ra log', () => {
    writeFileSync(file, 'ops:\n  mailbox: [secret-value');
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigOrExit(file, { exit, log });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls.flat().join('\n')).not.toContain('secret-value');
  });

  it.each([
    ['mảng', '- ops\n- release\n'],
    ['giá trị đơn', 'secret-value\n'],
    ['tệp rỗng', ''],
    ['tệp chỉ có chú thích', '# chưa điền gì\n'],
  ])('tệp %s không phải mapping thì lỗi có thông báo cố định, không lộ nội dung', (_name, text) => {
    const message = messageOf(() => parseConfig(text));
    expect(message).toBe('Tệp cấu hình phải là một mapping');
    expect(message).not.toContain('secret-value');
  });
});

describe('SPEC-4/R-04 khóa lạ làm khởi động thất bại và nêu tên khóa', () => {
  it('features.mail_serch (gõ sai tên switch) bị từ chối, không bị lẳng lặng bỏ qua', () => {
    const message = messageOf(() => parseConfig(`${REQUIRED}features:\n  mail_serch: true\n`));
    expect(message).toContain('features.mail_serch');
  });

  it('limits.drive_upload_byte (gõ sai tên giới hạn) bị từ chối và nêu khóa', () => {
    const message = messageOf(() => parseConfig(`${REQUIRED}limits:\n  drive_upload_byte: 1000\n`));
    expect(message).toContain('limits.drive_upload_byte');
  });

  it('khóa lạ ở cấp trên cùng bị từ chối và nêu khóa', () => {
    const message = messageOf(() => parseConfig(`${REQUIRED}feature:\n  mail_search: true\n`));
    expect(message).toContain('feature');
  });

  it('ConfigError.keys chứa tên đầy đủ của khóa lạ', () => {
    try {
      parseConfig(`${REQUIRED}features:\n  mail_serch: true\n`);
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).keys).toEqual(['features.mail_serch']);
    }
  });
});

describe('DSN-1/RZ-89 web.origin phải là origin trần', () => {
  it.each([
    ['dấu / ở cuối', 'https://app.example.test/'],
    ['có đường dẫn', 'https://app.example.test/app'],
    ['không phải URL', 'app.example.test'],
  ])('web.origin %s bị từ chối và nêu khóa', (_name, origin) => {
    expect(() => parseConfig(REQUIRED.replace('https://app.example.test', origin))).toThrow(/web\.origin/);
  });

  it('web.origin có cổng được nhận', () => {
    const config = parseConfig(REQUIRED.replace('https://app.example.test', 'http://localhost:5173'));
    expect(config.web.origin).toBe('http://localhost:5173');
  });
});

describe('DSN-1/DM-44 company.timezone phải là múi giờ IANA có thật', () => {
  it.each(['Mars/Olympus', 'Gio_Viet_Nam'])('múi giờ %s bị từ chối và nêu khóa', (timezone) => {
    expect(() => parseConfig(`${REQUIRED}company:\n  timezone: ${timezone}\n`)).toThrow(/company\.timezone/);
  });

  it('múi giờ rỗng bị từ chối', () => {
    expect(() => parseConfig(`${REQUIRED}company:\n  timezone: ""\n`)).toThrow(/company\.timezone/);
  });

  it('múi giờ America/New_York được nhận', () => {
    expect(parseConfig(`${REQUIRED}company:\n  timezone: America/New_York\n`).company.timezone).toBe(
      'America/New_York',
    );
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

  it('DSN-1/DM-45: release.lock_stale_after đổi sang giây', () => {
    expect(config.release.lock_stale_after).toBe(900);
  });
});

describe('DSN-1/RZ-80 giá trị trong tệp lấy thay mặc định', () => {
  it('giá trị đặt trong tệp thay mặc định; ops.mailbox, web.origin, http.body_limit_bytes lấy từ tệp', () => {
    const custom = parseConfig(
      `${REQUIRED}limits:\n  drive_upload_bytes: 1000\nsession:\n  ttl: 2h\ncompany:\n  timezone: UTC\n`,
    );
    expect(custom.limits.drive_upload_bytes).toBe(1000);
    expect(custom.session.ttl).toBe(7200);
    expect(custom.company.timezone).toBe('UTC');
    expect(custom.ops.mailbox).toBe('ops@example.test');
    expect(custom.web.origin).toBe('https://app.example.test');
    expect(custom.http.body_limit_bytes).toBe(1_048_576);
  });
});
