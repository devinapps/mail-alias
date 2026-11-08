"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var GoogleModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleModule = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const directory_client_1 = require("./directory.client");
const google_auth_service_1 = require("./google-auth.service");
const gmail_mail_client_1 = require("./gmail-mail.client");
const gmail_client_1 = require("./gmail.client");
const google_runtime_1 = require("./google-runtime");
const impersonation_gate_1 = require("./impersonation-gate");
const token_provider_1 = require("./token-provider");
const GOOGLE_MODULE_OPTIONS = Symbol('GOOGLE_MODULE_OPTIONS');
const OPTIONAL_OVERRIDES = { token: google_runtime_1.GOOGLE_RUNTIME_OVERRIDES, optional: true };
let GoogleModule = GoogleModule_1 = class GoogleModule {
    // PLAN-3/TK-51: tùy chọn đọc từ CONFIG và bảng hub (PG_POOL) khi module khởi tạo; ConfigModule và DbModule là toàn cục. Người gọi dựng một đối tượng
    // module rồi dùng chung cho mọi nơi import (MailModule, MailIndexModule) để Nest chỉ dựng một bản.
    static registerFromConfig() {
        return {
            module: GoogleModule_1,
            providers: [
                {
                    provide: GOOGLE_MODULE_OPTIONS,
                    inject: [config_module_1.CONFIG, db_module_1.PG_POOL, OPTIONAL_OVERRIDES],
                    useFactory: (config, pool, overrides) => (0, google_runtime_1.googleOptionsFromConfig)(config, pool, overrides),
                },
                {
                    provide: impersonation_gate_1.ImpersonationGate,
                    inject: [GOOGLE_MODULE_OPTIONS],
                    useFactory: (options) => new impersonation_gate_1.ImpersonationGate({
                        logger: (0, logger_1.createLogger)().child({ component: 'google' }),
                        hubAddresses: options.hubAddresses,
                        directoryAdmin: options.directoryAdmin,
                        probeMailboxes: options.probeMailboxes,
                        linkedMailboxes: options.linkedMailboxes,
                    }),
                },
                {
                    provide: token_provider_1.TokenProvider,
                    inject: [GOOGLE_MODULE_OPTIONS, OPTIONAL_OVERRIDES],
                    useFactory: (options, overrides) => new token_provider_1.TokenProvider({
                        serviceAccount: options.serviceAccount,
                        federatedToken: options.federatedToken,
                        logger: (0, logger_1.createLogger)().child({ component: 'google' }),
                        ...(overrides?.fetch === undefined ? {} : { fetch: overrides.fetch }),
                    }),
                },
                {
                    provide: gmail_mail_client_1.GMAIL_MAIL_CLIENT_OPTIONS,
                    inject: [OPTIONAL_OVERRIDES],
                    useFactory: (overrides) => (overrides?.gmailBaseUrl === undefined ? {} : { baseUrl: overrides.gmailBaseUrl }),
                },
                {
                    provide: directory_client_1.DIRECTORY_CLIENT_OPTIONS,
                    inject: [GOOGLE_MODULE_OPTIONS],
                    useFactory: (options) => ({ directoryAdmin: options.directoryAdmin }),
                },
                google_auth_service_1.GoogleAuthService,
                gmail_mail_client_1.GmailMailClient,
                directory_client_1.DirectoryClient,
                gmail_client_1.GmailSendAsClient,
            ],
            exports: [google_auth_service_1.GoogleAuthService, impersonation_gate_1.ImpersonationGate, gmail_mail_client_1.GmailMailClient, directory_client_1.DirectoryClient, gmail_client_1.GmailSendAsClient],
        };
    }
    // Thiếu hoặc sai cấu hình thì lỗi ngay lúc dựng module (SPEC-4/R-04).
    static register(options) {
        if (typeof options.serviceAccount !== 'string' || options.serviceAccount.trim() === '') {
            throw new Error('GoogleModule: serviceAccount là bắt buộc và không được để trống');
        }
        const logger = (0, logger_1.createLogger)().child({ component: 'google' });
        const gate = new impersonation_gate_1.ImpersonationGate({
            logger,
            hubAddresses: options.hubAddresses,
            directoryAdmin: options.directoryAdmin,
            probeMailboxes: options.probeMailboxes,
            linkedMailboxes: options.linkedMailboxes,
        });
        const tokens = new token_provider_1.TokenProvider({
            serviceAccount: options.serviceAccount,
            federatedToken: options.federatedToken,
            logger,
        });
        return {
            module: GoogleModule_1,
            providers: [
                { provide: impersonation_gate_1.ImpersonationGate, useValue: gate },
                { provide: token_provider_1.TokenProvider, useValue: tokens },
                google_auth_service_1.GoogleAuthService,
                // PLAN-4/TK-02: client Gmail cho mail; GMAIL_MAIL_CLIENT_OPTIONS là @Optional nên dùng mặc định.
                gmail_mail_client_1.GmailMailClient,
                // PLAN-3/TK-06: Directory và Groups Settings luôn mạo danh admin directory của cấu hình; send-as dùng cấu hình Gmail mặc định.
                { provide: directory_client_1.DIRECTORY_CLIENT_OPTIONS, useValue: { directoryAdmin: options.directoryAdmin } },
                directory_client_1.DirectoryClient,
                gmail_client_1.GmailSendAsClient,
            ],
            // PLAN-3 cần ImpersonationGate để cấp hub ứng viên và hộp thư chuyển đổi.
            exports: [google_auth_service_1.GoogleAuthService, impersonation_gate_1.ImpersonationGate, gmail_mail_client_1.GmailMailClient, directory_client_1.DirectoryClient, gmail_client_1.GmailSendAsClient],
        };
    }
};
exports.GoogleModule = GoogleModule;
exports.GoogleModule = GoogleModule = GoogleModule_1 = __decorate([
    (0, common_1.Module)({})
], GoogleModule);
