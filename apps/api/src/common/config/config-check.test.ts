import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runConfigCheck } from './config-check';

// Cấu hình tối thiểu: chỉ các khóa bắt buộc, không có mặc định.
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
  topic: projects/proj-1/topics/gmail-push
mail:
  signing_key_param: /test/secrets/mail-signing-key
  temp_dir: /tmp/mail-alias
company:
  allowed_domains: [example.invalid]
google:
  directory_admin: directory-admin@example.invalid
  probe_mailboxes: [probe@example.invalid]
  service_account: backend@proj-1.iam.gserviceaccount.com
  wif_audience: //iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws
  aws_region: ap-southeast-1
`;

const withoutLine = (text: string, line: string) =>
  text
    .split('\n')
    .filter((current) => current.trim() !== line)
    .join('\n');

function run(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runConfigCheck(args, { out: (m) => out.push(m), err: (m) => err.push(m) });
  return { code, out, err };
}

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'config-check-test-'));
  file = join(dir, 'production.yaml');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('SPEC-4/AC-12 cấu hình thiếu địa chỉ hộp thư vận hành thì bước kiểm cấu hình từ chối', () => {
  it('SPEC-4/AC-12: thiếu ops.mailbox, exit 1 và stderr nêu khóa ops.mailbox cùng tên "địa chỉ hộp thư vận hành"', () => {
    writeFileSync(file, withoutLine(REQUIRED, 'mailbox: ops@example.test'));
    const { code, out, err } = run([file]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([
      'config-check: tệp cấu hình không hợp lệ\n' +
        'Thiếu khóa cấu hình bắt buộc: ops.mailbox\n' +
        'Tên gọi của cài đặt:\n' +
        '  ops.mailbox: địa chỉ hộp thư vận hành',
    ]);
  });

  it('SPEC-4/AC-12: cả mục ops vắng mặt cũng nêu ops.mailbox', () => {
    writeFileSync(file, REQUIRED.replace('ops:\n  mailbox: ops@example.test\n', ''));
    const { code, err } = run([file]);
    expect(code).toBe(1);
    expect(err.join('\n')).toContain('Thiếu khóa cấu hình bắt buộc: ops.mailbox');
    expect(err.join('\n')).toContain('  ops.mailbox: địa chỉ hộp thư vận hành');
  });
});

describe('SPEC-4/AC-117 cấu hình có địa chỉ hộp thư vận hành thì bước kiểm cấu hình đạt', () => {
  it('SPEC-4/AC-117: cấu hình đủ khóa bắt buộc, exit 0, stdout báo hợp lệ và stderr trống', () => {
    writeFileSync(file, REQUIRED);
    const { code, out, err } = run([file]);
    expect(code).toBe(0);
    expect(out).toEqual(['config-check: cấu hình hợp lệ']);
    expect(err).toEqual([]);
  });
});

describe('DSN-1/RZ-80 config-check nêu tên khóa, không bao giờ in giá trị', () => {
  it('DSN-1/RZ-80: thiếu nhiều khóa thì nêu mọi khóa thiếu, mỗi khóa một dòng, theo thứ tự schema', () => {
    writeFileSync(file, 'web:\n  origin: https://app.example.test\n');
    const { code, err } = run([file]);
    expect(code).toBe(1);
    expect(err).toEqual([
      'config-check: tệp cấu hình không hợp lệ\n' +
        'Thiếu khóa cấu hình bắt buộc: ops.mailbox\n' +
        'Thiếu khóa cấu hình bắt buộc: release.lock_stale_after\n' +
        'Thiếu khóa cấu hình bắt buộc: gmail_push.oidc_audience\n' +
        'Thiếu khóa cấu hình bắt buộc: gmail_push.oidc_service_account\n' +
        'Thiếu khóa cấu hình bắt buộc: gmail_push.topic\n' +
        'Thiếu khóa cấu hình bắt buộc: mail.signing_key_param\n' +
        'Thiếu khóa cấu hình bắt buộc: mail.temp_dir\n' +
        'Thiếu khóa cấu hình bắt buộc: http.body_limit_bytes\n' +
        'Thiếu khóa cấu hình bắt buộc: company.allowed_domains\n' +
        'Thiếu khóa cấu hình bắt buộc: google.directory_admin\n' +
        'Thiếu khóa cấu hình bắt buộc: google.probe_mailboxes\n' +
        'Thiếu khóa cấu hình bắt buộc: google.service_account\n' +
        'Thiếu khóa cấu hình bắt buộc: google.wif_audience\n' +
        'Thiếu khóa cấu hình bắt buộc: google.aws_region\n' +
        'Tên gọi của cài đặt:\n' +
        '  ops.mailbox: địa chỉ hộp thư vận hành\n' +
        '  release.lock_stale_after: thời hạn để khóa phát hành bị coi là quá hạn\n' +
        '  gmail_push.topic: Pub/Sub topic của Gmail push\n' +
        '  http.body_limit_bytes: giới hạn dung lượng body của request\n' +
        '  company.allowed_domains: domain được phép của địa chỉ\n' +
        '  google.directory_admin: quản trị viên directory của Google Workspace\n' +
        '  google.probe_mailboxes: hộp thư kiểm tra của Google Workspace\n' +
        '  google.service_account: service account được cấp delegation của Google Workspace\n' +
        '  google.wif_audience: audience của pool Workload Identity Federation\n' +
        '  google.aws_region: region AWS ký yêu cầu đổi danh tính sang Google',
    ]);
  });

  it('DSN-1/RZ-80: giá trị sai thì nêu khóa và lý do, không chứa giá trị đã nhập', () => {
    writeFileSync(file, REQUIRED.replace('ops@example.test', 'gia-tri-bi-mat'));
    const { code, err } = run([file]);
    expect(code).toBe(1);
    expect(err).toEqual([
      'config-check: tệp cấu hình không hợp lệ\n' +
        'Khóa cấu hình không hợp lệ: ops.mailbox (Invalid email address)\n' +
        'Tên gọi của cài đặt:\n' +
        '  ops.mailbox: địa chỉ hộp thư vận hành',
    ]);
    expect(err.join('\n')).not.toContain('gia-tri-bi-mat');
  });

  it('DSN-1/RZ-80: khóa lạ thì nêu tên khóa, khóa không có tên gọi thì không có mục "Tên gọi"', () => {
    writeFileSync(file, `${REQUIRED}features:\n  mail_serch: true\n`);
    const { code, err } = run([file]);
    expect(code).toBe(1);
    expect(err).toEqual([
      'config-check: tệp cấu hình không hợp lệ\nKhóa cấu hình không được biết: features.mail_serch',
    ]);
  });

  it('DSN-1/RZ-80: YAML hỏng chỉ nêu dòng và cột, không lộ nội dung tệp', () => {
    writeFileSync(file, 'ops:\n  mailbox: [gia-tri-bi-mat');
    const { code, err } = run([file]);
    expect(code).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(
      /^config-check: tệp cấu hình không hợp lệ\nTệp cấu hình không phải YAML hợp lệ \(dòng \d+, cột \d+\)$/,
    );
    expect(err.join('\n')).not.toContain('gia-tri-bi-mat');
  });

  it('DSN-1/RZ-80: thiếu đối số đường dẫn thì exit 1 kèm cách dùng', () => {
    const { code, out, err } = run([]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['Cách dùng: config-check <đường dẫn tệp cấu hình>']);
  });

  it('DSN-1/RZ-80: tệp không tồn tại thì exit 1, thông báo cố định nêu đường dẫn và mã lỗi ENOENT', () => {
    const missing = join(dir, 'khong-co.yaml');
    const { code, out, err } = run([missing]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([`config-check: không đọc được tệp cấu hình ${missing} (ENOENT)`]);
  });

  it('DSN-1/RZ-80: đường dẫn là thư mục thì exit 1 kèm mã lỗi EISDIR, không lộ nội dung thư mục', () => {
    writeFileSync(join(dir, 'gia-tri-bi-mat.yaml'), 'gia-tri-bi-mat');
    const { code, out, err } = run([dir]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([`config-check: không đọc được tệp cấu hình ${dir} (EISDIR)`]);
    expect(err.join('\n')).not.toContain('gia-tri-bi-mat');
  });

  it('DSN-1/RZ-80: lỗi không phải lỗi hệ thống tệp là lỗi lập trình, được ném lại chứ không báo là tệp không đọc được', () => {
    expect(() => run(['khong\0hop-le'])).toThrow(TypeError);
  });

  it.each([
    ['tệp rỗng', ''],
    ['danh sách YAML ở mức cao nhất', '- gia-tri-bi-mat\n'],
  ])('DSN-1/RZ-80: %s thì exit 1 với thông báo cố định "phải là một mapping", không lộ nội dung', (_name, content) => {
    writeFileSync(file, content);
    const { code, out, err } = run([file]);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['config-check: tệp cấu hình không hợp lệ\nTệp cấu hình phải là một mapping']);
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'DSN-1/RZ-80: khóa lạ ở mức cao nhất trùng tên thuộc tính của Object (%s) chỉ được nêu tên, không có mục "Tên gọi" và không in hàm',
    (name) => {
      writeFileSync(file, `${REQUIRED}${name}: 1\n`);
      const { code, err } = run([file]);
      const text = err.join('\n');
      expect(code).toBe(1);
      expect(text).toContain(`Khóa cấu hình không được biết: ${name}`);
      expect(text).not.toContain('function');
      expect(text).not.toContain('Tên gọi của cài đặt');
    },
  );
});

describe('DSN-1/RZ-80 config-check chạy như một lệnh độc lập', () => {
  const apiRoot = resolve(__dirname, '../../..');
  let outDir: string;
  let cli: string;
  let env: NodeJS.ProcessEnv;

  beforeAll(() => {
    outDir = mkdtempSync(join(tmpdir(), 'config-check-build-'));
    const tsc = resolve(apiRoot, 'node_modules/.bin/tsc');
    const build = spawnSync(tsc, ['-p', 'tsconfig.json', '--outDir', outDir], { cwd: apiRoot, encoding: 'utf8' });
    expect(build.status, build.stdout + build.stderr).toBe(0);
    cli = join(outDir, 'common/config/config-check.js');
    // Bản dịch nằm ngoài gói nên không tự tìm thấy yaml và zod; không dựa vào NODE_PATH do trình chạy (pnpm) đặt sẵn.
    env = { ...process.env, NODE_PATH: resolve(apiRoot, 'node_modules') };
  }, 120_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it('DSN-1/RZ-80: tiến trình thật thoát mã 1, stderr nêu ops.mailbox, stdout trống', () => {
    writeFileSync(file, withoutLine(REQUIRED, 'mailbox: ops@example.test'));
    const result = spawnSync(process.execPath, [cli, file], { encoding: 'utf8', env });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'config-check: tệp cấu hình không hợp lệ\n' +
        'Thiếu khóa cấu hình bắt buộc: ops.mailbox\n' +
        'Tên gọi của cài đặt:\n' +
        '  ops.mailbox: địa chỉ hộp thư vận hành\n',
    );
  });

  it('SPEC-4/AC-117: tiến trình thật thoát mã 0 với cấu hình hợp lệ', () => {
    writeFileSync(file, REQUIRED);
    const result = spawnSync(process.execPath, [cli, file], { encoding: 'utf8', env });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('config-check: cấu hình hợp lệ\n');
    expect(result.stderr).toBe('');
  });
});
