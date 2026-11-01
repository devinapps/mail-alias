import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../common/config/config.loader';
import { readMailConfig } from './mail.config';

// Giá trị thử, không phải mặc định của schema. Hai khóa Pub/Sub nằm ở mục gmail_push (DSN-1/RZ-06) và nay bắt buộc.
const BASE = `
ops:
  mailbox: ops@example.test
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
company:
  allowed_domains: [example.invalid]
google:
  directory_admin: directory-admin@example.invalid
  probe_mailboxes: [probe@example.invalid]
  service_account: backend@proj-1.iam.gserviceaccount.com
  wif_audience: //iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws
  aws_region: ap-southeast-1
`;
const MAIL = `
mail:
  signing_key_param: /staging/secrets/mail-signing-key
  temp_dir: /var/lib/mail-alias/tmp
gmail_push:
  oidc_audience: https://app.example.test/internal/gmail/push
  oidc_service_account: push@example.test
  topic: projects/proj-1/topics/gmail-push
`;
const FULL = `${BASE}${MAIL}`;

const withoutLine = (text: string, line: string) =>
  text
    .split('\n')
    .filter((current) => current.trim() !== line)
    .join('\n');

function keysOf(text: string): string[] {
  try {
    parseConfig(text);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).keys;
  }
  return expect.unreachable();
}

describe('DSN-1/IC-07 khóa cấu hình mail bắt buộc, thiếu thì lỗi nêu tên khóa', () => {
  it.each([
    ['mail.signing_key_param', 'signing_key_param: /staging/secrets/mail-signing-key'],
    ['mail.temp_dir', 'temp_dir: /var/lib/mail-alias/tmp'],
    ['gmail_push.oidc_audience', 'oidc_audience: https://app.example.test/internal/gmail/push'],
    ['gmail_push.oidc_service_account', 'oidc_service_account: push@example.test'],
    ['gmail_push.topic', 'topic: projects/proj-1/topics/gmail-push'],
  ])('DSN-1/IC-07: thiếu %s, lỗi nêu đúng khóa đó', (key, line) => {
    expect(keysOf(withoutLine(FULL, line))).toEqual([key]);
    expect(() => parseConfig(withoutLine(FULL, line))).toThrow(new RegExp(key.replace('.', '\\.')));
  });

  it('DSN-1/IC-07: thiếu cả hai mục mail và gmail_push thì nêu đủ năm khóa', () => {
    expect(keysOf(BASE).sort()).toEqual([
      'gmail_push.oidc_audience',
      'gmail_push.oidc_service_account',
      'gmail_push.topic',
      'mail.signing_key_param',
      'mail.temp_dir',
    ]);
  });

  it('DSN-1/RZ-64: tên tham số khóa ký phải là tên SSM /<env>/secrets/<tên>, giá trị bí mật trần bị từ chối và không bị in ra', () => {
    const bare = FULL.replace('/staging/secrets/mail-signing-key', 'gia-tri-bi-mat-tran');
    expect(keysOf(bare)).toEqual(['mail.signing_key_param']);
    expect(() => parseConfig(bare)).not.toThrow(/gia-tri-bi-mat-tran/);
  });

  it('DSN-1/RZ-64: đủ khóa thì đọc ra cấu hình mail với tên tham số, thư mục tạm, audience và service account', () => {
    expect(readMailConfig(parseConfig(FULL))).toEqual({
      signingKeyParam: '/staging/secrets/mail-signing-key',
      tempDir: '/var/lib/mail-alias/tmp',
      pushAudience: 'https://app.example.test/internal/gmail/push',
      pushServiceAccount: 'push@example.test',
    });
  });
});
