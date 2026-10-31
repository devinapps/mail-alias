"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const config_loader_1 = require("./config.loader");
const secrets_1 = require("./secrets");
// Client SSM giả: kho tham số trong bộ nhớ, ghi lại mỗi lần gọi để kiểm tra WithDecryption.
class FakeSsm {
    store;
    calls = [];
    constructor(store) {
        this.store = store;
    }
    async getParameter(input) {
        this.calls.push(input);
        const value = this.store[input.Name];
        return { Parameter: value === undefined ? undefined : { Name: input.Name, Value: value } };
    }
}
// Cấu hình chỉ chứa tên tham số, không chứa giá trị bí mật (SPEC-4/R-05).
const REFS = { signing_key: '/staging/secrets/signing-key' };
const MISSING_SIGNING_KEY = 'Không đọc được bí mật signing_key từ tham số SSM /staging/secrets/signing-key: tham số không tồn tại hoặc rỗng';
(0, vitest_1.describe)('DSN-1/RZ-81 bí mật được đọc từ SSM mỗi lần khởi động', () => {
    // Mức bộ nạp: chưa có người dùng cuối của khóa ký, nên "app dùng K2" mới được chứng minh ở phần bộ nạp, chưa ở đường chạy thật.
    (0, vitest_1.it)('SPEC-4/AC-16 RZ-81: mỗi lần gọi đọc lại giá trị mới nhất từ SSM, không cache giữa các lần (K1 rồi K2 với cùng cấu hình)', async () => {
        const ssm = new FakeSsm({ '/staging/secrets/signing-key': 'K1' });
        const first = await (0, secrets_1.loadSecrets)(REFS, ssm, ['signing_key']);
        (0, vitest_1.expect)(first).toEqual({ signing_key: 'K1' });
        // Vận hành cập nhật kho bí mật; không đổi code, không đổi cấu hình.
        ssm.store['/staging/secrets/signing-key'] = 'K2';
        const afterRestart = await (0, secrets_1.loadSecrets)(REFS, ssm, ['signing_key']);
        (0, vitest_1.expect)(afterRestart).toEqual({ signing_key: 'K2' });
        (0, vitest_1.expect)(REFS).toEqual({ signing_key: '/staging/secrets/signing-key' });
    });
    (0, vitest_1.it)('RZ-81: giải mã SecureString khi đọc, mỗi bí mật đọc đúng một lần theo thứ tự cấu hình qua tên tham số của nó', async () => {
        const ssm = new FakeSsm({ '/staging/secrets/signing-key': 'K1', '/staging/secrets/db-password': 'P1' });
        await (0, secrets_1.loadSecrets)({ signing_key: '/staging/secrets/signing-key', db_password: '/staging/secrets/db-password' }, ssm, [
            'signing_key',
            'db_password',
        ]);
        (0, vitest_1.expect)(ssm.calls).toEqual([
            { Name: '/staging/secrets/signing-key', WithDecryption: true },
            { Name: '/staging/secrets/db-password', WithDecryption: true },
        ]);
    });
});
(0, vitest_1.describe)('DSN-1/RZ-81 cấu hình chỉ chứa tên tham số SSM', () => {
    (0, vitest_1.it)('RZ-81: tên tham số hợp lệ có dạng /<env>/secrets/<tên>', () => {
        (0, vitest_1.expect)(secrets_1.secretParameterName.parse('/staging/secrets/signing-key')).toBe('/staging/secrets/signing-key');
        (0, vitest_1.expect)(secrets_1.secretParameterName.parse('/production/secrets/google/client-secret')).toBe('/production/secrets/google/client-secret');
    });
    vitest_1.it.each([
        ['một giá trị bí mật trần', 'K1-raw-secret-value'],
        ['tham số ngoài prefix secrets', '/staging/settings/invite_proof_enabled'],
        ['thiếu tên sau prefix', '/staging/secrets/'],
        ['chuỗi rỗng', ''],
        ['đoạn .. thoát khỏi prefix', '/staging/secrets/../x'],
        ['đoạn .. ở cuối', '/staging/secrets/..'],
        ['đoạn . đứng riêng', '/staging/secrets/./x'],
        ['đoạn . ở cuối', '/staging/secrets/a/.'],
    ])('RZ-81: từ chối %s', (_label, value) => {
        (0, vitest_1.expect)(secrets_1.secretParameterName.safeParse(value).success).toBe(false);
    });
});
(0, vitest_1.describe)('DSN-1/IC-07 thiếu bí mật thì không khởi động, không lộ giá trị', () => {
    (0, vitest_1.it)('IC-07: tham số không tồn tại thì lỗi nêu tên khóa và tên tham số', async () => {
        const error = await (0, secrets_1.loadSecrets)(REFS, new FakeSsm({}), ['signing_key']).catch((e) => e);
        (0, vitest_1.expect)(error).toBeInstanceOf(secrets_1.SecretsError);
        (0, vitest_1.expect)(error.message).toBe(MISSING_SIGNING_KEY);
        (0, vitest_1.expect)(error.keys).toEqual(['signing_key']);
    });
    (0, vitest_1.it)('IC-07: tham số có giá trị rỗng bị coi là thiếu', async () => {
        const ssm = new FakeSsm({ '/staging/secrets/signing-key': '' });
        await (0, vitest_1.expect)((0, secrets_1.loadSecrets)(REFS, ssm, ['signing_key'])).rejects.toThrow(MISSING_SIGNING_KEY);
    });
    (0, vitest_1.it)('IC-07: client SSM ném lỗi chứa giá trị thì thông báo chỉ giữ tên khóa, tên tham số và loại lỗi', async () => {
        const ssm = {
            async getParameter() {
                const error = new Error('AccessDenied while reading value hunter2-secret');
                error.name = 'AccessDeniedException';
                throw error;
            },
        };
        const error = await (0, secrets_1.loadSecrets)(REFS, ssm, ['signing_key']).catch((e) => e);
        (0, vitest_1.expect)(error.message).toBe('Không đọc được bí mật signing_key từ tham số SSM /staging/secrets/signing-key: AccessDeniedException');
        (0, vitest_1.expect)(String(error)).not.toContain('hunter2-secret');
        (0, vitest_1.expect)(error.stack).not.toContain('hunter2-secret');
    });
    (0, vitest_1.it)('IC-07: nhiều bí mật lỗi thì thông báo nêu đủ từng khóa', async () => {
        const error = await (0, secrets_1.loadSecrets)({ signing_key: '/staging/secrets/signing-key', db_password: '/staging/secrets/db-password' }, new FakeSsm({}), ['signing_key', 'db_password']).catch((e) => e);
        (0, vitest_1.expect)(error.keys).toEqual(['signing_key', 'db_password']);
        (0, vitest_1.expect)(error.message.split('\n')).toEqual([
            MISSING_SIGNING_KEY,
            'Không đọc được bí mật db_password từ tham số SSM /staging/secrets/db-password: tham số không tồn tại hoặc rỗng',
        ]);
    });
    (0, vitest_1.it)('IC-07: loadSecretsOrExit thoát với mã 1 và ghi thông báo khi thiếu, trả bí mật khi đủ', async () => {
        const logs = [];
        const exit = ((code) => {
            throw new Error(`exit ${code}`);
        });
        await (0, vitest_1.expect)((0, secrets_1.loadSecretsOrExit)(REFS, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) })).rejects.toThrow('exit 1');
        (0, vitest_1.expect)(logs).toEqual([MISSING_SIGNING_KEY]);
        const ok = await (0, secrets_1.loadSecretsOrExit)(REFS, new FakeSsm({ '/staging/secrets/signing-key': 'K1' }), ['signing_key'], {
            exit,
        });
        (0, vitest_1.expect)(ok).toEqual({ signing_key: 'K1' });
    });
});
(0, vitest_1.describe)('SPEC-4/R-05, DSN-1/RZ-81 tham chiếu cấu hình phải là tên tham số SSM, kiểm trước khi gọi SSM', () => {
    const RAW = 'K1-raw-secret-value';
    const NOT_A_NAME = 'giá trị cấu hình của signing_key không phải tên tham số SSM';
    (0, vitest_1.it)('RZ-81: giá trị bí mật trần đặt trong cấu hình bị từ chối, lỗi chỉ nêu tên khóa, không gọi SSM', async () => {
        const ssm = new FakeSsm({ [RAW]: 'whatever' });
        const error = await (0, secrets_1.loadSecrets)({ signing_key: RAW }, ssm, ['signing_key']).catch((e) => e);
        (0, vitest_1.expect)(error).toBeInstanceOf(secrets_1.SecretsError);
        (0, vitest_1.expect)(error.message).toBe(NOT_A_NAME);
        (0, vitest_1.expect)(error.keys).toEqual(['signing_key']);
        (0, vitest_1.expect)(error.message).not.toContain(RAW);
        (0, vitest_1.expect)(String(error)).not.toContain(RAW);
        (0, vitest_1.expect)(error.stack).not.toContain(RAW);
        (0, vitest_1.expect)(ssm.calls).toHaveLength(0);
    });
    (0, vitest_1.it)('RZ-81: một tham chiếu sai làm cả lần tải thất bại trước khi gọi SSM cho các khóa hợp lệ', async () => {
        const ssm = new FakeSsm({ '/staging/secrets/db-password': 'P1' });
        const error = await (0, secrets_1.loadSecrets)({ db_password: '/staging/secrets/db-password', signing_key: RAW }, ssm, ['db_password', 'signing_key']).catch((e) => e);
        (0, vitest_1.expect)(error.message).toBe(NOT_A_NAME);
        (0, vitest_1.expect)(ssm.calls).toHaveLength(0);
    });
    (0, vitest_1.it)('RZ-81: loadSecretsOrExit thoát với mã 1 và không ghi giá trị bí mật trần ra log', async () => {
        const logs = [];
        const exit = ((code) => {
            throw new Error(`exit ${code}`);
        });
        await (0, vitest_1.expect)((0, secrets_1.loadSecretsOrExit)({ signing_key: RAW }, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) })).rejects.toThrow('exit 1');
        (0, vitest_1.expect)(logs).toEqual([NOT_A_NAME]);
        (0, vitest_1.expect)(logs.join('\n')).not.toContain(RAW);
    });
});
(0, vitest_1.describe)('DSN-1/IC-07 bí mật bắt buộc thiếu thì không khởi động', () => {
    (0, vitest_1.it)('IC-07: khóa bắt buộc vắng trong cấu hình thì lỗi nêu tên khóa, không gọi SSM', async () => {
        const ssm = new FakeSsm({});
        const error = await (0, secrets_1.loadSecrets)({}, ssm, ['signing_key']).catch((e) => e);
        (0, vitest_1.expect)(error).toBeInstanceOf(secrets_1.SecretsError);
        (0, vitest_1.expect)(error.message).toBe('Thiếu bí mật bắt buộc signing_key trong cấu hình');
        (0, vitest_1.expect)(error.keys).toEqual(['signing_key']);
        (0, vitest_1.expect)(ssm.calls).toHaveLength(0);
    });
    (0, vitest_1.it)('IC-07: khóa không bắt buộc vắng trong cấu hình thì không phải lỗi', async () => {
        const values = await (0, secrets_1.loadSecrets)(REFS, new FakeSsm({ '/staging/secrets/signing-key': 'K1' }), ['signing_key']);
        (0, vitest_1.expect)(values).toEqual({ signing_key: 'K1' });
    });
    vitest_1.it.each([
        ['chỉ có dấu cách', '   '],
        ['chỉ có xuống dòng và tab', '\n\t'],
    ])('IC-07: giá trị SSM %s bị coi là thiếu', async (_label, value) => {
        const ssm = new FakeSsm({ '/staging/secrets/signing-key': value });
        await (0, vitest_1.expect)((0, secrets_1.loadSecrets)(REFS, ssm, ['signing_key'])).rejects.toThrow(MISSING_SIGNING_KEY);
    });
    (0, vitest_1.it)('IC-07: loadSecretsOrExit thoát với mã 1 và nêu tên khóa khi thiếu khóa bắt buộc', async () => {
        const logs = [];
        const exit = ((code) => {
            throw new Error(`exit ${code}`);
        });
        await (0, vitest_1.expect)((0, secrets_1.loadSecretsOrExit)({}, new FakeSsm({}), ['signing_key'], { exit, log: (m) => logs.push(m) })).rejects.toThrow('exit 1');
        (0, vitest_1.expect)(logs).toEqual(['Thiếu bí mật bắt buộc signing_key trong cấu hình']);
    });
});
(0, vitest_1.describe)('SPEC-4/R-05 tệp cấu hình không chứa giá trị bí mật', () => {
    (0, vitest_1.it)('R-05: schema cấu hình từ chối khóa lạ như signing_key, giá trị bí mật không có chỗ trong tệp', () => {
        const text = `
ops:
  mailbox: ops@example.test
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
signing_key: K1
`;
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(text)).toThrow('Khóa cấu hình không được biết: signing_key');
    });
});
