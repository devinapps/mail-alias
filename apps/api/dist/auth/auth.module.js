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
exports.AuthModule = void 0;
const common_1 = require("@nestjs/common");
const accounts_module_1 = require("../accounts/accounts.module");
const alerts_module_1 = require("../alerts/alerts.module");
const audit_module_1 = require("../audit/audit.module");
const config_module_1 = require("../common/config/config.module");
const clock_module_1 = require("../common/clock.module");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const job_registry_1 = require("../jobs/job-registry");
const jobs_module_1 = require("../jobs/jobs.module");
const admin_role_controller_1 = require("../accounts/admin-role.controller");
const admin_role_service_1 = require("../accounts/admin-role.service");
const temporary_password_controller_1 = require("../accounts/temporary-password.controller");
const temporary_password_service_1 = require("../accounts/temporary-password.service");
const auth_controller_1 = require("./auth.controller");
const reset_notices_service_1 = require("./reset-notices.service");
const security_history_controller_1 = require("./security-history.controller");
const security_history_service_1 = require("./security-history.service");
const password_controller_1 = require("./password.controller");
const password_service_1 = require("./password.service");
const auth_service_1 = require("./auth.service");
const login_throttle_repository_1 = require("./login-throttle.repository");
const login_throttle_service_1 = require("./login-throttle.service");
const client_ip_1 = require("./client-ip");
const login_throttle_cleanup_job_1 = require("./login-throttle-cleanup.job");
const session_reader_1 = require("./session-reader");
const session_cleanup_job_1 = require("./session-cleanup.job");
const session_repository_1 = require("./session.repository");
const session_service_1 = require("./session.service");
// Phiên đăng nhập (DSN-1/CMP-02): mở, đọc, dọn. Đăng nhập và đăng xuất (TK-05, TK-08) thêm vào module này.
let AuthModule = class AuthModule {
    cleanup;
    throttleCleanup;
    registry;
    // JobRegistry là của JobsModule: phải import nó thì Nest mới tiêm được. Ở tiến trình api registry không bao giờ start nên
    // đăng ký vô hại; scheduler chỉ start ở worker.
    constructor(cleanup, throttleCleanup, registry) {
        this.cleanup = cleanup;
        this.throttleCleanup = throttleCleanup;
        this.registry = registry;
    }
    onModuleInit() {
        this.registry.register(this.cleanup);
        this.registry.register(this.throttleCleanup);
    }
};
exports.AuthModule = AuthModule;
exports.AuthModule = AuthModule = __decorate([
    (0, common_1.Module)({
        imports: [clock_module_1.ClockModule, config_module_1.ConfigModule, db_module_1.DbModule, jobs_module_1.JobsModule, accounts_module_1.AccountsModule, audit_module_1.AuditModule, audit_module_1.AuditAdminModule, alerts_module_1.AlertIncidentModule],
        // Controller và service đặt mật khẩu tạm nằm ở accounts/ nhưng cần phiên, khóa tạm và băm của auth: đăng ký ở đây để tránh vòng nhập giữa AccountsModule và AuthModule.
        controllers: [auth_controller_1.AuthController, password_controller_1.PasswordController, security_history_controller_1.SecurityHistoryController, temporary_password_controller_1.TemporaryPasswordController, admin_role_controller_1.AdminRoleController],
        providers: [
            auth_service_1.AuthService,
            password_service_1.PasswordService,
            security_history_service_1.SecurityHistoryService,
            reset_notices_service_1.ResetNoticesService,
            temporary_password_service_1.TemporaryPasswordService,
            admin_role_service_1.AdminRoleService,
            client_ip_1.ClientIpResolver,
            login_throttle_repository_1.LoginThrottleRepository,
            login_throttle_service_1.LoginThrottleService,
            session_repository_1.SessionRepository,
            session_service_1.SessionService,
            session_reader_1.CookieSessionReader,
            session_cleanup_job_1.SessionCleanupJob,
            login_throttle_cleanup_job_1.LoginThrottleCleanupJob,
            {
                provide: login_throttle_service_1.LOGIN_THROTTLE_OPTIONS,
                inject: [config_module_1.CONFIG],
                useFactory: (config) => ({
                    accountThreshold: config.login.account_threshold,
                    sourceThreshold: config.login.source_threshold,
                    officeSourceKeys: new Set(config.login.office_ips.map((ip) => (0, client_ip_1.sourceKeyOf)((0, client_ip_1.normalizeIp)(ip)))),
                    windowSeconds: config.login.window,
                    lockSeconds: config.login.lock_duration,
                }),
            },
            { provide: login_throttle_service_1.LOGIN_THROTTLE_LOGGER, useFactory: () => (0, logger_1.createLogger)().child({ component: 'login-throttle' }) },
            { provide: session_service_1.SESSION_TTL_SECONDS, inject: [config_module_1.CONFIG], useFactory: (config) => config.session.ttl },
        ],
        exports: [session_service_1.SessionService, session_repository_1.SessionRepository, session_reader_1.CookieSessionReader],
    }),
    __metadata("design:paramtypes", [session_cleanup_job_1.SessionCleanupJob,
        login_throttle_cleanup_job_1.LoginThrottleCleanupJob,
        job_registry_1.JobRegistry])
], AuthModule);
