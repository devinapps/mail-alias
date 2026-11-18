"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditAction = AuditAction;
const common_1 = require("@nestjs/common");
const admin_audit_interceptor_1 = require("./admin-audit.interceptor");
// DSN-1/RZ-44, SPEC-2/R-23: gắn lên route (hay controller) /api/admin của SPEC-2 và nêu tên hành động; route đó tạo đúng một bản ghi audit ở nhánh
// thành công và ở mọi nhánh bị từ chối. Module chứa controller phải import AuditModule (AuditService). Không gắn lên route đã tự gọi AuditService.append.
function AuditAction(action, options = {}) {
    const meta = { action, ...options };
    return (0, common_1.applyDecorators)((0, common_1.SetMetadata)(admin_audit_interceptor_1.AUDIT_ACTION_KEY, meta), (0, common_1.UseInterceptors)(admin_audit_interceptor_1.AdminAuditInterceptor), (0, common_1.UseFilters)((0, admin_audit_interceptor_1.adminAuditFilterFor)(meta)));
}
