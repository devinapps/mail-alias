"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var GuardsModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.GuardsModule = exports.GUARD_PROVIDERS = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const must_change_password_guard_1 = require("../../auth/must-change-password.guard");
const alias_isolation_guard_1 = require("./alias-isolation.guard");
const roles_guard_1 = require("./roles.guard");
const session_guard_1 = require("./session.guard");
// Thứ tự guard toàn cục, cố định tại một chỗ (Nest chạy APP_GUARD theo thứ tự đăng ký):
// 1. SessionGuard (DSN-1/RZ-06): mặc định bảo vệ mọi route, đặt phiên lên request; không phiên thì 401 trước mọi guard khác.
// 2. AliasIsolationGuard (DSN-1/RZ-90, IC-05): đứng trước RolesGuard để admin vào route vừa @Roles('alias') vừa @IsolatedObject nhận
//    404 cùng thân với id không tồn tại; nếu RolesGuard chạy trước, admin nhận 403 và lộ rằng route/đối tượng này có thật (IC-05, SPEC-4/R-14 "không bao giờ 403").
// 3. RolesGuard (DSN-1/RZ-16): route không gắn @IsolatedObject (controller mail, lịch... chỉ có @Roles('alias')) vẫn trả 403 cho admin.
exports.GUARD_PROVIDERS = [
    { provide: core_1.APP_GUARD, useClass: session_guard_1.SessionGuard },
    // SPEC-1/R-14: tài khoản phải đổi mật khẩu bị 403 trên mọi route trừ các route khai @AllowWhenMustChange(); sau SessionGuard (cần phiên).
    { provide: core_1.APP_GUARD, useClass: must_change_password_guard_1.MustChangePasswordGuard },
    { provide: core_1.APP_GUARD, useClass: alias_isolation_guard_1.AliasIsolationGuard },
    { provide: core_1.APP_GUARD, useClass: roles_guard_1.RolesGuard },
];
// AppModule nối vào bằng register() (PLAN-2/TK-03). Thiếu SESSION_READER thì SessionGuard từ chối mọi route không @Public().
let GuardsModule = GuardsModule_1 = class GuardsModule {
    static register({ imports = [], providers = [] } = {}) {
        return { module: GuardsModule_1, imports, providers: [...providers, ...exports.GUARD_PROVIDERS] };
    }
};
exports.GuardsModule = GuardsModule;
exports.GuardsModule = GuardsModule = GuardsModule_1 = __decorate([
    (0, common_1.Module)({})
], GuardsModule);
