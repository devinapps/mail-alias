import { SetMetadata, UseFilters, UseInterceptors, applyDecorators } from '@nestjs/common';
import { AUDIT_ACTION_KEY, AdminAuditInterceptor, type AuditActionMeta, adminAuditFilterFor } from './admin-audit.interceptor';

// DSN-1/RZ-44, SPEC-2/R-23: gắn lên route (hay controller) /api/admin của SPEC-2 và nêu tên hành động; route đó tạo đúng một bản ghi audit ở nhánh
// thành công và ở mọi nhánh bị từ chối. Module chứa controller phải import AuditModule (AuditService). Không gắn lên route đã tự gọi AuditService.append.
export function AuditAction(action: string, options: Omit<AuditActionMeta, 'action'> = {}): MethodDecorator & ClassDecorator {
  const meta: AuditActionMeta = { action, ...options };
  return applyDecorators(SetMetadata(AUDIT_ACTION_KEY, meta), UseInterceptors(AdminAuditInterceptor), UseFilters(adminAuditFilterFor(meta)));
}
