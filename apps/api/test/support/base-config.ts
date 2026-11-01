// PLAN-3/TK-02: cấu hình YAML tối thiểu hợp lệ cho test, một chỗ duy nhất. Khi schema (config.schema.ts) thêm khóa bắt buộc mới,
// chỉ sửa tệp này. Địa chỉ dựng lúc chạy trên miền .invalid (luật không literal địa chỉ, SPEC-4/AC-95); không dùng accounts.ts
// vì tệp đó kéo theo repository và băm mật khẩu, còn test cấu hình trong src/ chỉ cần chuỗi.
const address = (local: string): string => `${local}@example.invalid`;

export const BASE_CONFIG_VALUES = {
  opsMailbox: address('ops'),
  webOrigin: 'https://app.example.test',
  pushAudience: 'https://app.example.test/internal/gmail/push',
  pushServiceAccount: address('push'),
  mailSigningKeyParam: '/test/secrets/mail-signing-key',
  mailTempDir: '/tmp/mail-alias',
  allowedDomain: 'example.invalid',
  directoryAdmin: address('directory-admin'),
  probeMailbox: address('probe'),
  // PLAN-3/TK-51: giá trị giả, miền .invalid; không phải giá trị của môi trường nào.
  serviceAccount: address('backend'),
  wifAudience: '//iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws',
  awsRegion: 'ap-southeast-1',
  pushTopic: 'projects/proj-1/topics/gmail-push',
} as const;

const v = BASE_CONFIG_VALUES;

// Mỗi khóa một dòng để withoutConfigLine gỡ đúng một khóa. 15m và 1048576 chỉ là giá trị thử, không phải mặc định của schema.
export const BASE_CONFIG = [
  'ops:',
  `  mailbox: ${v.opsMailbox}`,
  'release:',
  '  lock_stale_after: 15m',
  'web:',
  `  origin: ${v.webOrigin}`,
  'http:',
  '  body_limit_bytes: 1048576',
  'gmail_push:',
  `  oidc_audience: ${v.pushAudience}`,
  `  oidc_service_account: ${v.pushServiceAccount}`,
  `  topic: ${v.pushTopic}`,
  'mail:',
  `  signing_key_param: ${v.mailSigningKeyParam}`,
  `  temp_dir: ${v.mailTempDir}`,
  'company:',
  `  allowed_domains: [${v.allowedDomain}]`,
  'google:',
  `  directory_admin: ${v.directoryAdmin}`,
  `  probe_mailboxes: [${v.probeMailbox}]`,
  `  service_account: ${v.serviceAccount}`,
  `  wif_audience: ${v.wifAudience}`,
  `  aws_region: ${v.awsRegion}`,
  '',
].join('\n');

// Gỡ các dòng có nội dung (đã trim) đúng bằng line; test cố ý thiếu khóa bắt đầu từ BASE_CONFIG rồi gỡ đúng khóa cần thiếu.
export const withoutConfigLine = (text: string, line: string): string =>
  text
    .split('\n')
    .filter((current) => current.trim() !== line.trim())
    .join('\n');
