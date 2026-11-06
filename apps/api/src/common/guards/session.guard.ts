import { type CanActivate, type ExecutionContext, Inject, Injectable, Optional, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '../errors/error-codes';

// SPEC-1/R-06, DSN-1/RZ-06: guard phiên là mặc định cho mọi route; chỉ route gắn @Public() được miễn.
export const PUBLIC_ROUTE = 'mailAlias:public';
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

export type Role = 'admin' | 'alias';
const ROLES: readonly string[] = ['admin', 'alias'] satisfies Role[];

// Phiên đã xác thực. `role` đọc từ account.role ở mỗi request (SPEC-1/R-16), không từ token; với role 'alias', accountId chính là alias_id.
export interface Session {
  accountId: string;
  role: Role;
  // SPEC-1/R-14: đọc từ account.must_change_password ở mỗi request; MustChangePasswordGuard dùng.
  mustChangePassword?: boolean;
  // DSN-1/DM-13: thông báo đặt lại đã báo trong phiên này còn hiện tới khi phiên kết thúc.
  createdAt?: Date;
}

// Cổng đọc phiên được tiêm (nghiệp vụ cookie, token_hash, hub dùng được thuộc PLAN-2). Nhận chính request để tự lấy cookie phiên của app (SPEC-1/R-07).
export interface SessionReader {
  read(request: object): Promise<Session | null>;
}
export const SESSION_READER = Symbol('SESSION_READER');

const SESSION_KEY = Symbol('mailAlias:session');

export function getSession(request: object): Session | undefined {
  return (request as { [SESSION_KEY]?: Session })[SESSION_KEY];
}

function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false;
  const { accountId, role } = value as Record<string, unknown>;
  return typeof accountId === 'string' && accountId !== '' && typeof role === 'string' && ROLES.includes(role);
}

export function unauthorized(): AppError {
  return new AppError(ErrorCode.UNAUTHORIZED, 401);
}

// Từ chối khi chưa có cổng đọc phiên, khi cổng không trả phiên hay trả phiên sai hình dạng (fail-closed). Lỗi của cổng đọc truyền nguyên ra bộ lọc lỗi (500, không lộ chi tiết).
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(SESSION_READER) private readonly reader?: SessionReader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // SPEC-1/R-06: chỉ route @Public() được miễn.
    if (this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_ROUTE, [context.getHandler(), context.getClass()]) === true) {
      return true;
    }
    if (!this.reader) throw unauthorized();
    const request = context.switchToHttp().getRequest<object>();
    const session = await this.reader.read(request);
    if (!isSession(session)) throw unauthorized();
    (request as { [SESSION_KEY]?: Session })[SESSION_KEY] = { accountId: session.accountId, role: session.role, mustChangePassword: session.mustChangePassword === true, createdAt: session.createdAt };
    return true;
  }
}
