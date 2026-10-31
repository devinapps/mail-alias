"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const node_fs_1 = require("node:fs");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const vitest_1 = require("vitest");
const config_module_1 = require("./config.module");
const config_loader_1 = require("./config.loader");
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
`;
const withoutLine = (text, line) => text
    .split('\n')
    .filter((current) => current.trim() !== line)
    .join('\n');
function messageOf(action) {
    try {
        action();
    }
    catch (error) {
        (0, vitest_1.expect)(error).toBeInstanceOf(config_loader_1.ConfigError);
        return error.message;
    }
    return vitest_1.expect.unreachable();
}
let dir;
let file;
(0, vitest_1.beforeEach)(() => {
    dir = (0, node_fs_1.mkdtempSync)((0, node_path_1.join)((0, node_os_1.tmpdir)(), 'config-test-'));
    file = (0, node_path_1.join)(dir, 'staging.yaml');
});
(0, vitest_1.afterEach)(() => {
    vitest_1.vi.unstubAllEnvs();
    (0, node_fs_1.rmSync)(dir, { recursive: true, force: true });
});
(0, vitest_1.describe)('SPEC-4/AC-13 feature switch không đặt thì tính năng tắt', () => {
    (0, vitest_1.it)('SPEC-4/AC-13: cấu hình không đặt features.mail_search, app khởi động và tìm kiếm mail tắt', async () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED);
        vitest_1.vi.stubEnv('CONFIG_FILE', file);
        let ProbeModule = class ProbeModule {
        };
        ProbeModule = __decorate([
            (0, common_1.Module)({ imports: [config_module_1.ConfigModule] })
        ], ProbeModule);
        const app = await core_1.NestFactory.createApplicationContext(ProbeModule, { logger: false });
        (0, vitest_1.expect)(app.get(config_module_1.CONFIG).features.mail_search).toBe(false);
        await app.close();
    });
    (0, vitest_1.it)('SPEC-4/AC-13: gỡ switch khỏi cấu hình (không có cả mục features) vẫn tắt', () => {
        (0, vitest_1.expect)((0, config_loader_1.parseConfig)(REQUIRED).features.mail_search).toBe(false);
    });
    (0, vitest_1.it)('SPEC-4/AC-13: switch đặt true thì bật', () => {
        const config = (0, config_loader_1.parseConfig)(`${REQUIRED}features:\n  mail_search: true\n`);
        (0, vitest_1.expect)(config.features.mail_search).toBe(true);
    });
});
(0, vitest_1.describe)('DSN-1/RZ-80 thiếu khóa bắt buộc thì thoát và nêu tên khóa', () => {
    (0, vitest_1.it)('DSN-1/RZ-80: thiếu ops.mailbox, lỗi nêu đúng khóa ops.mailbox', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(withoutLine(REQUIRED, 'mailbox: ops@example.test'))).toThrow(/ops\.mailbox/);
    });
    (0, vitest_1.it)('DSN-1/DM-45: thiếu release.lock_stale_after (không có mặc định), lỗi nêu đúng khóa', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(withoutLine(REQUIRED, 'lock_stale_after: 15m'))).toThrow(/release\.lock_stale_after/);
    });
    (0, vitest_1.it)('DSN-1/RZ-89: thiếu web.origin, lỗi nêu đúng khóa', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(withoutLine(REQUIRED, 'origin: https://app.example.test'))).toThrow(/web\.origin/);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: thiếu http.body_limit_bytes (không có mặc định), lỗi nêu đúng khóa', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(withoutLine(REQUIRED, 'body_limit_bytes: 1048576'))).toThrow(/http\.body_limit_bytes/);
    });
    (0, vitest_1.it)('DSN-1/RZ-80: mục chứa khóa bắt buộc nhưng không có khóa nào thì nêu tất cả khóa thiếu trong cùng một lỗi', () => {
        try {
            (0, config_loader_1.parseConfig)('{}');
            vitest_1.expect.unreachable();
        }
        catch (error) {
            (0, vitest_1.expect)(error).toBeInstanceOf(config_loader_1.ConfigError);
            (0, vitest_1.expect)(error.keys).toEqual([
                'ops.mailbox',
                'release.lock_stale_after',
                'web.origin',
                'http.body_limit_bytes',
            ]);
        }
    });
    (0, vitest_1.it)('DSN-1/RZ-80: giá trị sai kiểu thì nêu tên khóa', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(REQUIRED.replace('ops@example.test', 'khong-phai-dia-chi'))).toThrow(/ops\.mailbox/);
    });
    (0, vitest_1.it)('DSN-1/RZ-80: loadConfigOrExit thoát với mã 1 và in tên khóa ra stderr', () => {
        (0, node_fs_1.writeFileSync)(file, 'web:\n  origin: https://app.example.test\n');
        const exit = vitest_1.vi.fn();
        const log = vitest_1.vi.fn();
        (0, config_loader_1.loadConfigOrExit)(file, { exit, log });
        (0, vitest_1.expect)(exit).toHaveBeenCalledWith(1);
        (0, vitest_1.expect)(log.mock.calls.flat().join('\n')).toContain('ops.mailbox');
        (0, vitest_1.expect)(log.mock.calls.flat().join('\n')).toContain('release.lock_stale_after');
    });
    (0, vitest_1.it)('DSN-1/RZ-80: thiếu biến môi trường CONFIG_FILE thì thoát với mã 1 và nêu tên biến', () => {
        const exit = vitest_1.vi.fn();
        const log = vitest_1.vi.fn();
        (0, config_loader_1.loadConfigFromEnvOrExit)({}, { exit, log });
        (0, vitest_1.expect)(exit).toHaveBeenCalledWith(1);
        (0, vitest_1.expect)(log.mock.calls.flat().join('\n')).toContain('CONFIG_FILE');
    });
    (0, vitest_1.it)('DSN-1/RZ-80: có CONFIG_FILE thì nạp tệp đó', () => {
        (0, node_fs_1.writeFileSync)(file, REQUIRED);
        const exit = vitest_1.vi.fn();
        const config = (0, config_loader_1.loadConfigFromEnvOrExit)({ CONFIG_FILE: file }, { exit, log: vitest_1.vi.fn() });
        (0, vitest_1.expect)(config.ops.mailbox).toBe('ops@example.test');
        (0, vitest_1.expect)(exit).not.toHaveBeenCalled();
    });
});
(0, vitest_1.describe)('DSN-1/RZ-80 tệp YAML hỏng không làm lộ nội dung', () => {
    (0, vitest_1.it)('YAML sai cú pháp: lỗi chỉ nêu dòng và cột, không chứa nội dung tệp', () => {
        const message = messageOf(() => (0, config_loader_1.parseConfig)('ops:\n  mailbox: [secret-value'));
        (0, vitest_1.expect)(message).not.toContain('secret-value');
        (0, vitest_1.expect)(message).toMatch(/dòng \d+, cột \d+/);
    });
    (0, vitest_1.it)('YAML sai cú pháp: loadConfigOrExit không in nội dung tệp ra log', () => {
        (0, node_fs_1.writeFileSync)(file, 'ops:\n  mailbox: [secret-value');
        const exit = vitest_1.vi.fn();
        const log = vitest_1.vi.fn();
        (0, config_loader_1.loadConfigOrExit)(file, { exit, log });
        (0, vitest_1.expect)(exit).toHaveBeenCalledWith(1);
        (0, vitest_1.expect)(log.mock.calls.flat().join('\n')).not.toContain('secret-value');
    });
    vitest_1.it.each([
        ['mảng', '- ops\n- release\n'],
        ['giá trị đơn', 'secret-value\n'],
        ['tệp rỗng', ''],
        ['tệp chỉ có chú thích', '# chưa điền gì\n'],
    ])('tệp %s không phải mapping thì lỗi có thông báo cố định, không lộ nội dung', (_name, text) => {
        const message = messageOf(() => (0, config_loader_1.parseConfig)(text));
        (0, vitest_1.expect)(message).toBe('Tệp cấu hình phải là một mapping');
        (0, vitest_1.expect)(message).not.toContain('secret-value');
    });
});
(0, vitest_1.describe)('SPEC-4/R-04 khóa lạ làm khởi động thất bại và nêu tên khóa', () => {
    (0, vitest_1.it)('features.mail_serch (gõ sai tên switch) bị từ chối, không bị lẳng lặng bỏ qua', () => {
        const message = messageOf(() => (0, config_loader_1.parseConfig)(`${REQUIRED}features:\n  mail_serch: true\n`));
        (0, vitest_1.expect)(message).toContain('features.mail_serch');
    });
    (0, vitest_1.it)('limits.drive_upload_byte (gõ sai tên giới hạn) bị từ chối và nêu khóa', () => {
        const message = messageOf(() => (0, config_loader_1.parseConfig)(`${REQUIRED}limits:\n  drive_upload_byte: 1000\n`));
        (0, vitest_1.expect)(message).toContain('limits.drive_upload_byte');
    });
    (0, vitest_1.it)('khóa lạ ở cấp trên cùng bị từ chối và nêu khóa', () => {
        const message = messageOf(() => (0, config_loader_1.parseConfig)(`${REQUIRED}feature:\n  mail_search: true\n`));
        (0, vitest_1.expect)(message).toContain('feature');
    });
    (0, vitest_1.it)('ConfigError.keys chứa tên đầy đủ của khóa lạ', () => {
        try {
            (0, config_loader_1.parseConfig)(`${REQUIRED}features:\n  mail_serch: true\n`);
            vitest_1.expect.unreachable();
        }
        catch (error) {
            (0, vitest_1.expect)(error.keys).toEqual(['features.mail_serch']);
        }
    });
});
(0, vitest_1.describe)('DSN-1/RZ-89 web.origin phải là origin trần', () => {
    vitest_1.it.each([
        ['dấu / ở cuối', 'https://app.example.test/'],
        ['có đường dẫn', 'https://app.example.test/app'],
        ['không phải URL', 'app.example.test'],
    ])('web.origin %s bị từ chối và nêu khóa', (_name, origin) => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(REQUIRED.replace('https://app.example.test', origin))).toThrow(/web\.origin/);
    });
    (0, vitest_1.it)('web.origin có cổng được nhận', () => {
        const config = (0, config_loader_1.parseConfig)(REQUIRED.replace('https://app.example.test', 'http://localhost:5173'));
        (0, vitest_1.expect)(config.web.origin).toBe('http://localhost:5173');
    });
});
(0, vitest_1.describe)('DSN-1/DM-44 company.timezone phải là múi giờ IANA có thật', () => {
    vitest_1.it.each(['Mars/Olympus', 'Gio_Viet_Nam'])('múi giờ %s bị từ chối và nêu khóa', (timezone) => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(`${REQUIRED}company:\n  timezone: ${timezone}\n`)).toThrow(/company\.timezone/);
    });
    (0, vitest_1.it)('múi giờ rỗng bị từ chối', () => {
        (0, vitest_1.expect)(() => (0, config_loader_1.parseConfig)(`${REQUIRED}company:\n  timezone: ""\n`)).toThrow(/company\.timezone/);
    });
    (0, vitest_1.it)('múi giờ America/New_York được nhận', () => {
        (0, vitest_1.expect)((0, config_loader_1.parseConfig)(`${REQUIRED}company:\n  timezone: America/New_York\n`).company.timezone).toBe('America/New_York');
    });
});
(0, vitest_1.describe)('DSN-1/DM-38..DM-44 mặc định của khóa không bắt buộc', () => {
    const config = (0, config_loader_1.parseConfig)(REQUIRED);
    (0, vitest_1.it)('DSN-1/DM-38: limits.attachment_per_mail_bytes mặc định 26 214 400', () => {
        (0, vitest_1.expect)(config.limits.attachment_per_mail_bytes).toBe(26_214_400);
    });
    (0, vitest_1.it)('DSN-1/DM-39: limits.drive_upload_bytes mặc định 268 435 456', () => {
        (0, vitest_1.expect)(config.limits.drive_upload_bytes).toBe(268_435_456);
    });
    (0, vitest_1.it)('DSN-1/DM-40: limits.unsent_upload_per_alias_bytes mặc định 52 428 800', () => {
        (0, vitest_1.expect)(config.limits.unsent_upload_per_alias_bytes).toBe(52_428_800);
    });
    (0, vitest_1.it)('DSN-1/DM-41: limits.drive_quota_per_alias_bytes mặc định 10 737 418 240', () => {
        (0, vitest_1.expect)(config.limits.drive_quota_per_alias_bytes).toBe(10_737_418_240);
    });
    (0, vitest_1.it)('DSN-1/DM-44: company.timezone mặc định Asia/Ho_Chi_Minh', () => {
        (0, vitest_1.expect)(config.company.timezone).toBe('Asia/Ho_Chi_Minh');
    });
    (0, vitest_1.it)('DSN-1/DM-10: session.ttl mặc định 24 giờ, tính bằng giây', () => {
        (0, vitest_1.expect)(config.session.ttl).toBe(86_400);
    });
    (0, vitest_1.it)('DSN-1/DM-45: release.lock_stale_after đổi sang giây', () => {
        (0, vitest_1.expect)(config.release.lock_stale_after).toBe(900);
    });
});
(0, vitest_1.describe)('DSN-1/RZ-80 giá trị trong tệp lấy thay mặc định', () => {
    (0, vitest_1.it)('giá trị đặt trong tệp thay mặc định; ops.mailbox, web.origin, http.body_limit_bytes lấy từ tệp', () => {
        const custom = (0, config_loader_1.parseConfig)(`${REQUIRED}limits:\n  drive_upload_bytes: 1000\nsession:\n  ttl: 2h\ncompany:\n  timezone: UTC\n`);
        (0, vitest_1.expect)(custom.limits.drive_upload_bytes).toBe(1000);
        (0, vitest_1.expect)(custom.session.ttl).toBe(7200);
        (0, vitest_1.expect)(custom.company.timezone).toBe('UTC');
        (0, vitest_1.expect)(custom.ops.mailbox).toBe('ops@example.test');
        (0, vitest_1.expect)(custom.web.origin).toBe('https://app.example.test');
        (0, vitest_1.expect)(custom.http.body_limit_bytes).toBe(1_048_576);
    });
});
