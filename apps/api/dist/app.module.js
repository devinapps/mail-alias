"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("./auth/auth.module");
const session_reader_1 = require("./auth/session-reader");
const config_module_1 = require("./common/config/config.module");
const guards_module_1 = require("./common/guards/guards.module");
const session_guard_1 = require("./common/guards/session.guard");
const db_module_1 = require("./db/db.module");
const health_module_1 = require("./health/health.module");
// SessionGuard là APP_GUARD (SPEC-1/R-06, DSN-1/RZ-06): GuardsModule giữ danh sách và thứ tự guard toàn cục.
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_module_1.ConfigModule,
            db_module_1.DbModule,
            health_module_1.HealthModule,
            guards_module_1.GuardsModule.register({ imports: [auth_module_1.AuthModule], providers: [{ provide: session_guard_1.SESSION_READER, useExisting: session_reader_1.CookieSessionReader }] }),
        ],
    })
], AppModule);
