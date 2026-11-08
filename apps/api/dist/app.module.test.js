"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const node_fs_1 = require("node:fs");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const vitest_1 = require("vitest");
const app_module_1 = require("./app.module");
const session_reader_1 = require("./auth/session-reader");
const session_service_1 = require("./auth/session.service");
const session_guard_1 = require("./common/guards/session.guard");
const job_registry_1 = require("./jobs/job-registry");
const worker_module_1 = require("./worker.module");
const mail_module_1 = require("./mail/mail.module");
// AppModule cần cấu hình và chuỗi kết nối để dựng (ConfigModule, DbModule); pool của pg chỉ nối khi có truy vấn đầu tiên.
const CONFIG = 'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\n  topic: projects/proj-1/topics/gmail-push\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\ncompany:\n  allowed_domains: [example.invalid]\ngoogle:\n  directory_admin: directory-admin@example.invalid\n  probe_mailboxes: [probe@example.invalid]\n  service_account: backend@proj-1.iam.gserviceaccount.com\n  wif_audience: //iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws\n  aws_region: ap-southeast-1\n';
// PLAN-4/TK-61: không có AWS trong test; client SSM giả trả khóa ký cho mail.signing_key_param.
let FakeSsmModule = class FakeSsmModule {
};
FakeSsmModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({ providers: [{ provide: mail_module_1.SSM_CLIENT, useValue: { getParameter: async () => ({ Parameter: { Value: 'khoa-ky-cua-test' } }) } }], exports: [mail_module_1.SSM_CLIENT] })
], FakeSsmModule);
let Dependency = class Dependency {
};
Dependency = __decorate([
    (0, common_1.Injectable)()
], Dependency);
let Consumer = class Consumer {
    dependency;
    constructor(dependency) {
        this.dependency = dependency;
    }
};
Consumer = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [Dependency])
], Consumer);
let ProbeModule = class ProbeModule {
};
ProbeModule = __decorate([
    (0, common_1.Module)({ imports: [app_module_1.AppModule, FakeSsmModule], providers: [Dependency, Consumer] })
], ProbeModule);
let AppWithSsm = class AppWithSsm {
};
AppWithSsm = __decorate([
    (0, common_1.Module)({ imports: [app_module_1.AppModule, FakeSsmModule] })
], AppWithSsm);
(0, vitest_1.describe)('khởi động api', () => {
    const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
    let dir;
    (0, vitest_1.beforeAll)(() => {
        dir = (0, node_fs_1.mkdtempSync)((0, node_path_1.join)((0, node_os_1.tmpdir)(), 'app-module-'));
        (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, 'config.yaml'), CONFIG);
        process.env.CONFIG_FILE = (0, node_path_1.join)(dir, 'config.yaml');
        process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';
    });
    (0, vitest_1.afterAll)(() => {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined)
                delete process.env[key];
            else
                process.env[key] = value;
        }
        (0, node_fs_1.rmSync)(dir, { recursive: true, force: true });
    });
    (0, vitest_1.it)('AppModule khởi động được', async () => {
        const context = await core_1.NestFactory.createApplicationContext(AppWithSsm, { logger: false });
        await context.close();
    });
    (0, vitest_1.it)('SessionGuard toàn cục đọc phiên bằng cookie của app (DSN-1/RZ-05)', async () => {
        const context = await core_1.NestFactory.createApplicationContext(AppWithSsm, { logger: false });
        (0, vitest_1.expect)(context.get(session_guard_1.SESSION_READER, { strict: false })).toBeInstanceOf(session_reader_1.CookieSessionReader);
        await context.close();
    });
    (0, vitest_1.it)('SPEC-1/R-05: AppModule lấy SESSION_TTL từ cấu hình (mặc định 24h = 86400 giây) và đăng ký session-cleanup vào JobRegistry', async () => {
        const context = await core_1.NestFactory.createApplicationContext(AppWithSsm, { logger: false });
        (0, vitest_1.expect)(context.get(session_service_1.SESSION_TTL_SECONDS, { strict: false })).toBe(24 * 3600);
        (0, vitest_1.expect)(context.get(job_registry_1.JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('session-cleanup');
        await context.close();
    });
    (0, vitest_1.it)('PLAN-4/TK-10: route GET /api/mail/threads có trong AppModule: không phiên thì 401, không phải 404', async () => {
        const app = await core_1.NestFactory.create(AppWithSsm, { logger: false });
        await app.listen(0, '127.0.0.1');
        try {
            const response = await fetch(`${await app.getUrl()}/api/mail/threads?view=inbox`);
            (0, vitest_1.expect)(response.status).toBe(401);
        }
        finally {
            await app.close();
        }
    });
    (0, vitest_1.it)('PLAN-4/TK-61, DSN-1/CMP-12: tải tệp lên (POST, PATCH, HEAD) và POST /api/mail/drafts có trong AppModule: không phiên thì 401, không phải 404 hay 501', async () => {
        const app = await core_1.NestFactory.create(AppWithSsm, { logger: false });
        await app.listen(0, '127.0.0.1');
        try {
            const url = await app.getUrl();
            const json = { 'content-type': 'application/json' };
            const calls = [
                fetch(`${url}/api/mail/uploads`, { method: 'POST', headers: json, body: '{}' }),
                fetch(`${url}/api/mail/uploads/x`, { method: 'PATCH', headers: { 'content-type': 'application/offset+octet-stream', 'upload-offset': '0' }, body: 'a' }),
                fetch(`${url}/api/mail/uploads/x`, { method: 'HEAD' }),
                fetch(`${url}/api/mail/drafts`, { method: 'POST', headers: json, body: '{}' }),
            ];
            (0, vitest_1.expect)((await Promise.all(calls)).map((response) => response.status)).toEqual([401, 401, 401, 401]);
        }
        finally {
            await app.close();
        }
    });
    (0, vitest_1.it)('SPEC-4/AC-25, DSN-1/API-91: GET /api/config/limits có trong AppModule: không phiên thì 401, phiên alias thì 200 với bốn giới hạn từ cấu hình', async () => {
        const app = await core_1.NestFactory.create(AppWithSsm, { logger: false });
        await app.listen(0, '127.0.0.1');
        try {
            const url = `${await app.getUrl()}/api/config/limits`;
            (0, vitest_1.expect)((await fetch(url)).status).toBe(401);
            // Cùng một đối tượng với SESSION_READER của SessionGuard (useExisting): thay phần đọc phiên để khỏi cần Postgres.
            app.get(session_reader_1.CookieSessionReader).read = async () => ({ accountId: 'alias-1', role: 'alias' });
            const response = await fetch(url);
            (0, vitest_1.expect)(response.status).toBe(200);
            (0, vitest_1.expect)(await response.json()).toEqual({
                attachmentPerMailBytes: 26_214_400,
                driveUploadBytes: 268_435_456,
                unsentUploadPerAliasBytes: 52_428_800,
                driveQuotaPerAliasBytes: 10_737_418_240,
            });
        }
        finally {
            await app.close();
        }
    });
    (0, vitest_1.it)('PLAN-3/TK-51, DSN-1/API-81: POST /internal/gmail/push có trong AppModule: không có OIDC thì 401, không phải 404', async () => {
        const app = await core_1.NestFactory.create(AppWithSsm, { logger: false });
        await app.listen(0, '127.0.0.1');
        try {
            const response = await fetch(`${await app.getUrl()}/internal/gmail/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
            (0, vitest_1.expect)(response.status).toBe(401);
        }
        finally {
            await app.close();
        }
    });
    (0, vitest_1.it)('PLAN-3/TK-51, DSN-1/CMP-13: WorkerModule dựng được từ cấu hình đủ và đăng ký job mail-sync vào JobRegistry', async () => {
        const context = await core_1.NestFactory.createApplicationContext(worker_module_1.WorkerModule, { logger: false });
        (0, vitest_1.expect)(context.get(job_registry_1.JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('mail-sync');
        await context.close();
    });
    (0, vitest_1.it)('PLAN-3/TK-53: WorkerModule đăng ký đủ ba job slot-reservation-sweep, reconciliation, delegation-health', async () => {
        const context = await core_1.NestFactory.createApplicationContext(worker_module_1.WorkerModule, { logger: false });
        (0, vitest_1.expect)(context.get(job_registry_1.JobRegistry, { strict: false }).list().map((job) => job.name)).toEqual(vitest_1.expect.arrayContaining(['slot-reservation-sweep', 'reconciliation', 'delegation-health']));
        await context.close();
    });
    (0, vitest_1.it)('PLAN-4/TK-61, DSN-1/CMP-12: WorkerModule đăng ký job mail-purge (PurgeJob) vào JobRegistry', async () => {
        const context = await core_1.NestFactory.createApplicationContext(worker_module_1.WorkerModule, { logger: false });
        (0, vitest_1.expect)(context.get(job_registry_1.JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('mail-purge');
        await context.close();
    });
    (0, vitest_1.it)('decorator metadata chạy qua SWC: provider được tiêm theo kiểu của tham số constructor', async () => {
        const context = await core_1.NestFactory.createApplicationContext(ProbeModule, { logger: false });
        (0, vitest_1.expect)(context.get(Consumer).dependency).toBeInstanceOf(Dependency);
        await context.close();
    });
});
