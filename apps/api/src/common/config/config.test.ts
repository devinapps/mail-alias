import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, ConfigModule } from './config.module';
import { ConfigError, loadConfigFromEnvOrExit, loadConfigOrExit, parseConfig } from './config.loader';

// Cấu hình tối thiểu: chỉ các khóa bắt buộc, không có mặc định (một nguồn chung với test khác, xem base-config.ts).
// 1_048_576 chỉ là giá trị thử (SPEC-4/AC-48), không phải mặc định của schema.
// Tệp này nằm trong src nên không import được test/support/base-config.ts (tsconfig của api có rootDir src); khóa bắt buộc mới phải thêm
// cả ở đây, config-check.test.ts, mail.config.test.ts và app.module.test.ts.
const V = {
  opsMailbox: 'ops@example.test',
  allowedDomain: 'example.test',
  directoryAdmin: 'directory-admin@example.test',
  probeMailbox: 'probe@example.test',
  serviceAccount: 'backend@proj-1.iam.gserviceaccount.com',
  wifAudience: '//iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws',
  awsRegion: 'ap-southeast-1',
  pushTopic: 'projects/proj-1/topics/gmail-push',
};
const REQUIRED = `
ops:
  mailbox: ${V.opsMailbox}
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
gmail_push:
  oidc_audience: https://app.example.test/internal/gmail/push
  oidc_service_account: push@example.test
  topic: ${V.pushTopic}
mail:
  signing_key_param: /test/secrets/mail-signing-key
  temp_dir: /tmp/mail-alias
company:
  allowed_domains: [${V.allowedDomain}]
google:
  directory_admin: ${V.directoryAdmin}
  probe_mailboxes: [${V.probeMailbox}]
  service_account: ${V.serviceAccount}
  wif_audience: ${V.wifAudience}
  aws_region: ${V.awsRegion}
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

// company đã có trong REQUIRED (allowed_domains): thêm timezone vào cùng mục để YAML không trùng khóa.
const withTimezone = (value: string) =>
  REQUIRED.replace('company:\n', `company:\n  timezone: ${value}\n`);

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
  // PLAN-5/TK-25, SPEC-4/R-17, DSN-1/DM-43: thời hạn giữ log là khóa cấu hình, mặc định 90 ngày.
  it('SPEC-4/AC-83: logging.retention_days mặc định 90, đổi được bằng cấu hình, và số không hợp lệ bị từ chối nêu đúng khóa', () => {
    expect(parseConfig(REQUIRED).logging.retention_days).toBe(90);
    expect(parseConfig(`${REQUIRED}logging:\n  retention_days: 30\n`).logging.retention_days).toBe(30);
    for (const bad of ['0', '-5', '1.5', '"90"']) {
      expect(() => parseConfig(`${REQUIRED}logging:\n  retention_days: ${bad}\n`), bad).toThrow(/logging\.retention_days/);
    }
  });

  it('DSN-1/RZ-80: thiếu ops.mailbox, lỗi nêu đúng khóa ops.mailbox', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, `mailbox: ${V.opsMailbox}`))).toThrow(/ops\.mailbox/);
  });

  it('DSN-1/DM-45: thiếu release.lock_stale_after (không có mặc định), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, 'lock_stale_after: 15m'))).toThrow(/release\.lock_stale_after/);
  });

  it('DSN-1/RZ-23: thiếu company.allowed_domains (domain được phép của địa chỉ), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, `allowed_domains: [${V.allowedDomain}]`))).toThrow(
      /company\.allowed_domains/,
    );
  });

  it('DSN-1/RZ-36: thiếu google.directory_admin (quản trị viên directory), lỗi nêu đúng khóa', () => {
    expect(() =>
      parseConfig(withoutLine(REQUIRED, `directory_admin: ${V.directoryAdmin}`)),
    ).toThrow(/google\.directory_admin/);
  });

  it('DSN-1/RZ-36: thiếu google.probe_mailboxes (hộp thư kiểm tra), lỗi nêu đúng khóa', () => {
    expect(() => parseConfig(withoutLine(REQUIRED, `probe_mailboxes: [${V.probeMailbox}]`))).toThrow(
      /google\.probe_mailboxes/,
    );
  });

  // PLAN-3/TK-51, DSN-1/DEC-11, DSN-1/IC-07: bốn khóa nối Google vào ứng dụng bắt buộc, thiếu một khóa thì lỗi nêu đúng khóa đó.
  it.each([
    ['google.service_account', `service_account: ${V.serviceAccount}`],
    ['google.wif_audience', `wif_audience: ${V.wifAudience}`],
    ['google.aws_region', `aws_region: ${V.awsRegion}`],
    ['gmail_push.topic', `topic: ${V.pushTopic}`],
  ])('DSN-1/DEC-11: thiếu %s, loader thoát với mã 1 và chỉ nêu đúng khóa đó', (key, line) => {
    expect(() => parseConfig(withoutLine(REQUIRED, line))).toThrow(new RegExp(key.replace('.', '\\.')));
    writeFileSync(file, withoutLine(REQUIRED, line));
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigOrExit(file, { exit, log });
    expect(exit).toHaveBeenCalledWith(1);
    const printed = log.mock.calls.flat().join('\n');
    expect(printed).toContain(`Thiếu khóa cấu hình bắt buộc: ${key}`);
    expect(printed.match(/Thiếu khóa cấu hình bắt buộc/g)).toHaveLength(1);
  });

  it('DSN-1/DEC-11: google.service_account không phải địa chỉ và gmail_push.topic rỗng bị từ chối, nêu khóa, không in giá trị', () => {
    expect(messageOf(() => parseConfig(REQUIRED.replace(V.serviceAccount, 'khong-phai-dia-chi')))).toContain('google.service_account');
    const emptyTopic = messageOf(() => parseConfig(REQUIRED.replace(V.pushTopic, "''")));
    expect(emptyTopic).toContain('gmail_push.topic');
  });

  it('DSN-1/RZ-80: loadConfigOrExit thiếu khóa Google của SPEC-2 thì thoát với mã 1 và in đúng tên từng khóa', () => {
    writeFileSync(file, withoutLine(withoutLine(REQUIRED, `allowed_domains: [${V.allowedDomain}]`), `probe_mailboxes: [${V.probeMailbox}]`));
    const exit = vi.fn() as unknown as (code: number) => never;
    const log = vi.fn();
    loadConfigOrExit(file, { exit, log });
    expect(exit).toHaveBeenCalledWith(1);
    const printed = log.mock.calls.flat().join('\n');
    expect(printed).toContain('company.allowed_domains');
    expect(printed).toContain('google.probe_mailboxes');
    expect(printed).not.toContain('google.directory_admin');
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
        'gmail_push.topic',
        'mail.signing_key_param',
        'mail.temp_dir',
        'http.body_limit_bytes',
        'company.allowed_domains',
        'google.directory_admin',
        'google.probe_mailboxes',
        'google.service_account',
        'google.wif_audience',
        'google.aws_region',
      ]);
    }
  });

  it('DSN-1/RZ-80: giá trị sai kiểu thì nêu tên khóa', () => {
    expect(() => parseConfig(REQUIRED.replace(V.opsMailbox, 'khong-phai-dia-chi'))).toThrow(/ops\.mailbox/);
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
    expect(config.ops.mailbox).toBe(V.opsMailbox);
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
    expect(() => parseConfig(withTimezone(timezone))).toThrow(/company\.timezone/);
  });

  it('múi giờ rỗng bị từ chối', () => {
    expect(() => parseConfig(withTimezone('""'))).toThrow(/company\.timezone/);
  });

  it('múi giờ America/New_York được nhận', () => {
    expect(parseConfig(withTimezone('America/New_York')).company.timezone).toBe(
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
      `${withTimezone('UTC')}limits:\n  drive_upload_bytes: 1000\nsession:\n  ttl: 2h\n`,
    );
    expect(custom.limits.drive_upload_bytes).toBe(1000);
    expect(custom.session.ttl).toBe(7200);
    expect(custom.company.timezone).toBe('UTC');
    expect(custom.ops.mailbox).toBe(V.opsMailbox);
    expect(custom.web.origin).toBe('https://app.example.test');
    expect(custom.http.body_limit_bytes).toBe(1_048_576);
  });
});

describe('DSN-1/RZ-23 company.allowed_domains', () => {
  it('nhận nhiều domain chữ thường', () => {
    const config = parseConfig(REQUIRED.replace(`[${V.allowedDomain}]`, `[${V.allowedDomain}, mail.${V.allowedDomain}]`));
    expect(config.company.allowed_domains).toEqual([V.allowedDomain, `mail.${V.allowedDomain}`]);
  });

  it.each([
    ['rỗng', '[]'],
    ['có @', '[user@example.test]'],
    ['chữ hoa', '[Example.Test]'],
    ['không có dấu chấm', '[localhost]'],
  ])('allowed_domains %s bị từ chối và nêu khóa', (_name, value) => {
    expect(() => parseConfig(REQUIRED.replace(`[${V.allowedDomain}]`, value))).toThrow(/company\.allowed_domains/);
  });
});

describe('DSN-1/RZ-36 khóa Google của SPEC-2', () => {
  it('google.directory_admin không phải địa chỉ bị từ chối và nêu khóa', () => {
    expect(() => parseConfig(REQUIRED.replace(V.directoryAdmin, 'khong-phai-dia-chi'))).toThrow(
      /google\.directory_admin/,
    );
  });

  it('google.probe_mailboxes rỗng bị từ chối và nêu khóa', () => {
    expect(() => parseConfig(REQUIRED.replace(`[${V.probeMailbox}]`, '[]'))).toThrow(/google\.probe_mailboxes/);
  });

  it('google.probe_mailboxes nhận nhiều hộp thư', () => {
    const config = parseConfig(REQUIRED.replace(`[${V.probeMailbox}]`, `[${V.probeMailbox}, ${V.probeMailbox.replace('probe', 'probe2')}]`));
    expect(config.google.probe_mailboxes).toEqual([V.probeMailbox, V.probeMailbox.replace('probe', 'probe2')]);
  });

  it('khóa google lạ bị từ chối và nêu khóa', () => {
    expect(() => parseConfig(`${REQUIRED}  linked_mailbox: {}\n`)).toThrow(/google\.linked_mailbox/);
  });
});

describe('DSN-1/DM-23 google.linked_mailboxes (LINKED_MAILBOXES: map admin sang hộp thư liên kết)', () => {
  it('không đặt thì là map rỗng (admin không có hộp thư liên kết, SPEC-2/R-17 từ chối khi gửi)', () => {
    expect(parseConfig(REQUIRED).google.linked_mailboxes).toEqual({});
  });

  it('đặt thì đọc nguyên map admin sang hộp thư', () => {
    const config = parseConfig(
      `${REQUIRED}  linked_mailboxes:\n    admin@example.test: staff@example.test\n`,
    );
    expect(config.google.linked_mailboxes).toEqual({ 'admin@example.test': 'staff@example.test' });
  });

  it('hộp thư liên kết không phải địa chỉ thì bị từ chối và nêu khóa', () => {
    expect(() =>
      parseConfig(`${REQUIRED}  linked_mailboxes:\n    admin@example.test: khong-phai-dia-chi\n`),
    ).toThrow(/google\.linked_mailboxes/);
  });
});

describe('DSN-1/RZ-38 google.announce_concurrency', () => {
  it('mặc định 5 (ANNOUNCE_CONCURRENCY=5)', () => {
    expect(parseConfig(REQUIRED).google.announce_concurrency).toBe(5);
  });

  it('đặt trong tệp thì thay mặc định', () => {
    expect(parseConfig(`${REQUIRED}  announce_concurrency: 3\n`).google.announce_concurrency).toBe(3);
  });

  it.each(['0', '-1', '2.5'])('giá trị %s bị từ chối và nêu khóa', (value) => {
    expect(() => parseConfig(`${REQUIRED}  announce_concurrency: ${value}\n`)).toThrow(
      /google\.announce_concurrency/,
    );
  });
});
