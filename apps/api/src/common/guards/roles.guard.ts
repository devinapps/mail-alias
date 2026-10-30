import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '../errors/error-codes';
import { type Role, getSession, unauthorized } from './session.guard';

// SPEC-1/R-16, DSN-1/RZ-16: @Roles('admin') trên controller /api/admin, @Roles('alias') trên controller mail, lịch, file, tài liệu, SSO.
export const ROLES_KEY = 'mailAlias:roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

// Route không gắn @Roles không giới hạn vai trò. Route có @Roles mà không có phiên trên request thì 401 (fail-closed).
// Lý do "login admin không có hộp thư" (SPEC-1/R-16) đi trong details.reason; client dựng câu chữ (TK-20 tới TK-23).
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (roles === undefined) return true;
    const session = getSession(context.switchToHttp().getRequest<object>());
    if (!session) throw unauthorized();
    if (!roles.includes(session.role)) {
      // SPEC-1/R-16: admin vào route hộp thư (chỉ @Roles('alias')) nhận 403 kèm lý do "login admin không có hộp thư" cho client dựng câu; alias vào route admin
      // nhận 403 thường, cùng mã FORBIDDEN với từ chối do phải đổi mật khẩu.
      const mailboxOnly = roles.length === 1 && roles[0] === 'alias' && session.role === 'admin';
      throw new AppError(ErrorCode.FORBIDDEN, 403, mailboxOnly ? { reason: 'admin_has_no_mailbox' } : undefined);
    }
    return true;
  }
}
