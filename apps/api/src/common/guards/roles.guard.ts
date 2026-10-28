import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '../errors/error-codes';
import { type Role, getSession, unauthorized } from './session.guard';

// SPEC-1/R-16, DSN-1/RZ-16: @Roles('admin') trên controller /api/admin, @Roles('alias') trên controller mail, lịch, file, tài liệu, SSO.
export const ROLES_KEY = 'mailAlias:roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

// Route không gắn @Roles không giới hạn vai trò. Route có @Roles mà không có phiên trên request thì 401 (fail-closed).
// Thông báo "login admin không có hộp thư" (SPEC-1/R-16) thuộc nghiệp vụ đăng nhập, chưa có ở khung này.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (roles === undefined) return true;
    const session = getSession(context.switchToHttp().getRequest<object>());
    if (!session) throw unauthorized();
    if (!roles.includes(session.role)) throw new AppError(ErrorCode.FORBIDDEN, 403);
    return true;
  }
}
