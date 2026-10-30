import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { getSession } from '../common/guards/session.guard';

// SPEC-1/R-14, DSN-1/API-17: tài khoản phải đổi mật khẩu chỉ dùng được xem phiên (API-03), đổi mật khẩu (API-04), lịch sử bảo mật (API-05) và
// đăng xuất (API-02, route công khai); mọi route khác 403. Route được phép khai bằng decorator này, không bằng danh sách đường dẫn.
export const ALLOW_WHEN_MUST_CHANGE = 'mailAlias:allowWhenMustChange';
export const AllowWhenMustChange = () => SetMetadata(ALLOW_WHEN_MUST_CHANGE, true);

// Chạy sau SessionGuard (cần phiên trên request); route công khai không có phiên nên đi qua. Cờ đọc từ account ở mỗi request.
// Cùng mã 403 với từ chối vai trò (SPEC-1/R-16).
@Injectable()
export class MustChangePasswordGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const session = getSession(context.switchToHttp().getRequest<object>());
    if (session?.mustChangePassword !== true) return true;
    if (this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_WHEN_MUST_CHANGE, [context.getHandler(), context.getClass()]) === true) return true;
    throw new AppError(ErrorCode.FORBIDDEN, 403);
  }
}
