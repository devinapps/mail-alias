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
const logger_1 = require("../common/logging/logger");
const google_auth_service_1 = require("./google-auth.service");
const impersonation_gate_1 = require("./impersonation-gate");
const token_provider_1 = require("./token-provider");
let GoogleModule = GoogleModule_1 = class GoogleModule {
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
            ],
            // PLAN-3 cần ImpersonationGate để cấp hub ứng viên và hộp thư chuyển đổi.
            exports: [google_auth_service_1.GoogleAuthService, impersonation_gate_1.ImpersonationGate],
        };
    }
};
exports.GoogleModule = GoogleModule;
exports.GoogleModule = GoogleModule = GoogleModule_1 = __decorate([
    (0, common_1.Module)({})
], GoogleModule);
