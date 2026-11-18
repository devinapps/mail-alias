"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspacePreparerModule = exports.DeferredWorkspacePreparer = void 0;
const common_1 = require("@nestjs/common");
const workspace_preparer_port_1 = require("./workspace-preparer.port");
// PLAN-3/TK-54, SPEC-2/R-04, SPEC-2/AC-12: lịch và thư mục của alias nằm ngoài MVP (owner, 2026-11-01), nên hai bước `calendar` và `drive_folder` ghi `done`
// mà KHÔNG gọi Google. Lệch SPEC-2/AC-12 ("lịch và thư mục có trước lần đăng nhập đầu") là có chủ đích; mỗi lần bỏ qua có log warn "chưa thực hiện".
// has* trả true vì bước dùng confirmWithReadBack: trả false thì bước chờ 10 phút rồi thất bại và alias không bao giờ lên enabled.
class DeferredWorkspacePreparer {
    deferred = true;
    logger = new common_1.Logger(DeferredWorkspacePreparer.name);
    async ensureCalendar(_flow, _target) {
        this.logger.warn('Bước calendar chưa thực hiện (hoãn cho MVP), ghi done mà không gọi Google');
    }
    async hasCalendar(_flow, _target) {
        return true;
    }
    async ensureDriveFolder(_flow, _target) {
        this.logger.warn('Bước drive_folder chưa thực hiện (hoãn cho MVP), ghi done mà không gọi Google');
    }
    async hasDriveFolder(_flow, _target) {
        return true;
    }
}
exports.DeferredWorkspacePreparer = DeferredWorkspacePreparer;
// Một chỗ duy nhất cấp WORKSPACE_PREPARER cho production: khi có bản gọi Google thật (Lịch và Drive), đổi `useFactory` ở đây (hay bỏ module này).
// Module toàn cục để AccountsModule (AliasProvisioningService, AliasResendService) lấy được token qua DI như các client Google.
let WorkspacePreparerModule = class WorkspacePreparerModule {
};
exports.WorkspacePreparerModule = WorkspacePreparerModule;
exports.WorkspacePreparerModule = WorkspacePreparerModule = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        providers: [{ provide: workspace_preparer_port_1.WORKSPACE_PREPARER, useFactory: () => new DeferredWorkspacePreparer() }],
        exports: [workspace_preparer_port_1.WORKSPACE_PREPARER],
    })
], WorkspacePreparerModule);
