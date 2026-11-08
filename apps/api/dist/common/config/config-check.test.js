"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const vitest_1 = require("vitest");
const config_check_1 = require("./config-check");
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
const withoutLine = (text, line) => text
    .split('\n')
    .filter((current) => current.trim() !== line)
    .join('\n');
function run(args) {
    const out = [];
    const err = [];
    const code = (0, config_check_1.runConfigCheck)(args, { out: (m) => out.push(m), err: (m) => err.push(m) });
    return { code, out, err };
}
let dir;
let file;
(0, vitest_1.beforeEach)(() => {
    dir = (0, node_fs_1.mkdtempSync)((0, node_path_1.join)((0, node_os_1.tmpdir)(), 'config-check-test-'));
    file = (0, node_path_1.join)(dir, 'production.yaml');
});
(0, vitest_1.afterEach)(() => {
    (0, node_fs_1.rmSync)(dir, { recursive: true, force: true });
});
(0, vitest_1.describe)('SPEC-4/AC-12 cấu hình thiếu địa chỉ hộp thư vận hành thì bước kiểm cấu hình từ chối', () => {
    (0, vitest_1.it)('SPEC-4/AC-12: thiếu ops.mailbox, exit 1 và stderr nêu khóa ops.mailbox cùng tên "địa chỉ hộp thư vận hành"', () => {
        (0, node_fs_1.writeFileSync)(file, withoutLine(REQUIRED, 'mailbox: ops@example.test'));
        const { code, out, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(out).toEqual([]);
        (0, vitest_1.expect)(err).toEqual([
            'config-check: tệp cấu hình không hợp lệ\n' +
                'Thiếu khóa cấu hình bắt buộc: ops.mailbox\n' +
                'Tên gọi của cài đặt:\n' +
                '  ops.mailbox: địa chỉ hộp thư vận hành',
        ]);
    });
    (0, vitest_1.it)('SPEC-4/AC-12: cả mục ops vắng mặt cũng nêu ops.mailbox', () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED.replace('ops:\n  mailbox: ops@example.test\n', ''));
        const { code, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(err.join('\n')).toContain('Thiếu khóa cấu hình bắt buộc: ops.mailbox');
        (0, vitest_1.expect)(err.join('\n')).toContain('  ops.mailbox: địa chỉ hộp thư vận hành');
    });
});
(0, vitest_1.describe)('SPEC-4/AC-117 cấu hình có địa chỉ hộp thư vận hành thì bước kiểm cấu hình đạt', () => {
    (0, vitest_1.it)('SPEC-4/AC-117: cấu hình đủ khóa bắt buộc, exit 0, stdout báo hợp lệ và stderr trống', () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED);
        const { code, out, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(0);
        (0, vitest_1.expect)(out).toEqual(['config-check: cấu hình hợp lệ']);
        (0, vitest_1.expect)(err).toEqual([]);
    });
});
(0, vitest_1.describe)('DSN-1/RZ-80 config-check nêu tên khóa, không bao giờ in giá trị', () => {
    (0, vitest_1.it)('DSN-1/RZ-80: thiếu nhiều khóa thì nêu mọi khóa thiếu, mỗi khóa một dòng, theo thứ tự schema', () => {
        (0, node_fs_1.writeFileSync)(file, 'web:\n  origin: https://app.example.test\n');
        const { code, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(err).toEqual([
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
    (0, vitest_1.it)('DSN-1/RZ-80: giá trị sai thì nêu khóa và lý do, không chứa giá trị đã nhập', () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED.replace('ops@example.test', 'gia-tri-bi-mat'));
        const { code, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(err).toEqual([
            'config-check: tệp cấu hình không hợp lệ\n' +
                'Khóa cấu hình không hợp lệ: ops.mailbox (Invalid email address)\n' +
                'Tên gọi của cài đặt:\n' +
                '  ops.mailbox: địa chỉ hộp thư vận hành',
        ]);
        (0, vitest_1.expect)(err.join('\n')).not.toContain('gia-tri-bi-mat');
    });
    (0, vitest_1.it)('DSN-1/RZ-80: khóa lạ thì nêu tên khóa, khóa không có tên gọi thì không có mục "Tên gọi"', () => {
        (0, node_fs_1.writeFileSync)(file, `${REQUIRED}features:\n  mail_serch: true\n`);
        const { code, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(err).toEqual([
            'config-check: tệp cấu hình không hợp lệ\nKhóa cấu hình không được biết: features.mail_serch',
        ]);
    });
    (0, vitest_1.it)('DSN-1/RZ-80: YAML hỏng chỉ nêu dòng và cột, không lộ nội dung tệp', () => {
        (0, node_fs_1.writeFileSync)(file, 'ops:\n  mailbox: [gia-tri-bi-mat');
        const { code, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(err).toHaveLength(1);
        (0, vitest_1.expect)(err[0]).toMatch(/^config-check: tệp cấu hình không hợp lệ\nTệp cấu hình không phải YAML hợp lệ \(dòng \d+, cột \d+\)$/);
        (0, vitest_1.expect)(err.join('\n')).not.toContain('gia-tri-bi-mat');
    });
    (0, vitest_1.it)('DSN-1/RZ-80: thiếu đối số đường dẫn thì exit 1 kèm cách dùng', () => {
        const { code, out, err } = run([]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(out).toEqual([]);
        (0, vitest_1.expect)(err).toEqual(['Cách dùng: config-check <đường dẫn tệp cấu hình>']);
    });
    (0, vitest_1.it)('DSN-1/RZ-80: tệp không tồn tại thì exit 1, thông báo cố định nêu đường dẫn và mã lỗi ENOENT', () => {
        const missing = (0, node_path_1.join)(dir, 'khong-co.yaml');
        const { code, out, err } = run([missing]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(out).toEqual([]);
        (0, vitest_1.expect)(err).toEqual([`config-check: không đọc được tệp cấu hình ${missing} (ENOENT)`]);
    });
    (0, vitest_1.it)('DSN-1/RZ-80: đường dẫn là thư mục thì exit 1 kèm mã lỗi EISDIR, không lộ nội dung thư mục', () => {
        (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, 'gia-tri-bi-mat.yaml'), 'gia-tri-bi-mat');
        const { code, out, err } = run([dir]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(out).toEqual([]);
        (0, vitest_1.expect)(err).toEqual([`config-check: không đọc được tệp cấu hình ${dir} (EISDIR)`]);
        (0, vitest_1.expect)(err.join('\n')).not.toContain('gia-tri-bi-mat');
    });
    (0, vitest_1.it)('DSN-1/RZ-80: lỗi không phải lỗi hệ thống tệp là lỗi lập trình, được ném lại chứ không báo là tệp không đọc được', () => {
        (0, vitest_1.expect)(() => run(['khong\0hop-le'])).toThrow(TypeError);
    });
    vitest_1.it.each([
        ['tệp rỗng', ''],
        ['danh sách YAML ở mức cao nhất', '- gia-tri-bi-mat\n'],
    ])('DSN-1/RZ-80: %s thì exit 1 với thông báo cố định "phải là một mapping", không lộ nội dung', (_name, content) => {
        (0, node_fs_1.writeFileSync)(file, content);
        const { code, out, err } = run([file]);
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(out).toEqual([]);
        (0, vitest_1.expect)(err).toEqual(['config-check: tệp cấu hình không hợp lệ\nTệp cấu hình phải là một mapping']);
    });
    vitest_1.it.each(['constructor', 'toString', '__proto__'])('DSN-1/RZ-80: khóa lạ ở mức cao nhất trùng tên thuộc tính của Object (%s) chỉ được nêu tên, không có mục "Tên gọi" và không in hàm', (name) => {
        (0, node_fs_1.writeFileSync)(file, `${REQUIRED}${name}: 1\n`);
        const { code, err } = run([file]);
        const text = err.join('\n');
        (0, vitest_1.expect)(code).toBe(1);
        (0, vitest_1.expect)(text).toContain(`Khóa cấu hình không được biết: ${name}`);
        (0, vitest_1.expect)(text).not.toContain('function');
        (0, vitest_1.expect)(text).not.toContain('Tên gọi của cài đặt');
    });
});
(0, vitest_1.describe)('DSN-1/RZ-80 config-check chạy như một lệnh độc lập', () => {
    const apiRoot = (0, node_path_1.resolve)(__dirname, '../../..');
    let outDir;
    let cli;
    let env;
    (0, vitest_1.beforeAll)(() => {
        outDir = (0, node_fs_1.mkdtempSync)((0, node_path_1.join)((0, node_os_1.tmpdir)(), 'config-check-build-'));
        const tsc = (0, node_path_1.resolve)(apiRoot, 'node_modules/.bin/tsc');
        const build = (0, node_child_process_1.spawnSync)(tsc, ['-p', 'tsconfig.json', '--outDir', outDir], { cwd: apiRoot, encoding: 'utf8' });
        (0, vitest_1.expect)(build.status, build.stdout + build.stderr).toBe(0);
        cli = (0, node_path_1.join)(outDir, 'common/config/config-check.js');
        // Bản dịch nằm ngoài gói nên không tự tìm thấy yaml và zod; không dựa vào NODE_PATH do trình chạy (pnpm) đặt sẵn.
        env = { ...process.env, NODE_PATH: (0, node_path_1.resolve)(apiRoot, 'node_modules') };
    }, 120_000);
    (0, vitest_1.afterAll)(() => {
        (0, node_fs_1.rmSync)(outDir, { recursive: true, force: true });
    });
    (0, vitest_1.it)('DSN-1/RZ-80: tiến trình thật thoát mã 1, stderr nêu ops.mailbox, stdout trống', () => {
        (0, node_fs_1.writeFileSync)(file, withoutLine(REQUIRED, 'mailbox: ops@example.test'));
        const result = (0, node_child_process_1.spawnSync)(process.execPath, [cli, file], { encoding: 'utf8', env });
        (0, vitest_1.expect)(result.status).toBe(1);
        (0, vitest_1.expect)(result.stdout).toBe('');
        (0, vitest_1.expect)(result.stderr).toBe('config-check: tệp cấu hình không hợp lệ\n' +
            'Thiếu khóa cấu hình bắt buộc: ops.mailbox\n' +
            'Tên gọi của cài đặt:\n' +
            '  ops.mailbox: địa chỉ hộp thư vận hành\n');
    });
    (0, vitest_1.it)('SPEC-4/AC-117: tiến trình thật thoát mã 0 với cấu hình hợp lệ', () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED);
        const result = (0, node_child_process_1.spawnSync)(process.execPath, [cli, file], { encoding: 'utf8', env });
        (0, vitest_1.expect)(result.status).toBe(0);
        (0, vitest_1.expect)(result.stdout).toBe('config-check: cấu hình hợp lệ\n');
        (0, vitest_1.expect)(result.stderr).toBe('');
    });
});
