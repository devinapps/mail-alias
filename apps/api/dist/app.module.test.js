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
// AppModule cần cấu hình và chuỗi kết nối để dựng (ConfigModule, DbModule); pool của pg chỉ nối khi có truy vấn đầu tiên.
const CONFIG = 'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\n';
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
    (0, common_1.Module)({ imports: [app_module_1.AppModule], providers: [Dependency, Consumer] })
], ProbeModule);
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
        const context = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, { logger: false });
        await context.close();
    });
    (0, vitest_1.it)('SessionGuard toàn cục đọc phiên bằng cookie của app (DSN-1/RZ-05)', async () => {
        const context = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, { logger: false });
        (0, vitest_1.expect)(context.get(session_guard_1.SESSION_READER, { strict: false })).toBeInstanceOf(session_reader_1.CookieSessionReader);
        await context.close();
    });
    (0, vitest_1.it)('SPEC-1/R-05: AppModule lấy SESSION_TTL từ cấu hình (mặc định 24h = 86400 giây) và đăng ký session-cleanup vào JobRegistry', async () => {
        const context = await core_1.NestFactory.createApplicationContext(app_module_1.AppModule, { logger: false });
        (0, vitest_1.expect)(context.get(session_service_1.SESSION_TTL_SECONDS, { strict: false })).toBe(24 * 3600);
        (0, vitest_1.expect)(context.get(job_registry_1.JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('session-cleanup');
        await context.close();
    });
    (0, vitest_1.it)('decorator metadata chạy qua SWC: provider được tiêm theo kiểu của tham số constructor', async () => {
        const context = await core_1.NestFactory.createApplicationContext(ProbeModule, { logger: false });
        (0, vitest_1.expect)(context.get(Consumer).dependency).toBeInstanceOf(Dependency);
        await context.close();
    });
});
