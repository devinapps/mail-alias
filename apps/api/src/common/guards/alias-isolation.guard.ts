import { type CanActivate, type ExecutionContext, Inject, Injectable, Optional, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, ErrorCode } from '../errors/error-codes';
import { getSession, unauthorized } from './session.guard';

// SPEC-4/R-14, DSN-1/RZ-90, DSN-1/IC-05: không sở hữu, không tồn tại và id sai định dạng đều ném đúng lỗi này (cùng status, code, không details),
// nên bộ lọc lỗi toàn cục trả cùng thân và header (chỉ mã tham chiếu ngẫu nhiên của SPEC-4/R-17 khác nhau). Không bao giờ 403.
export function aliasObjectNotFound(): AppError {
  return new AppError(ErrorCode.NOT_FOUND, 404);
}

// Cổng tra sở hữu được tiêm: true khi đối tượng loại `kind` mang `id` thuộc alias `aliasId` (ví dụ tra (alias_id, id) trong alias_message_state).
// Cổng phải trả false (không ném) cho id sai định dạng với kiểu của nó, vd. uuid hỏng.
export interface AliasObjectLookup {
  owns(kind: string, aliasId: string, id: string): Promise<boolean>;
}
export const ALIAS_OBJECT_LOOKUP = Symbol('ALIAS_OBJECT_LOOKUP');

export const ISOLATED_OBJECT = 'mailAlias:isolatedObject';
export interface IsolatedObjectMeta {
  kind: string;
  param: string;
}
// Gắn trên handler hay controller nhận id đối tượng trong tham số đường dẫn `param` (mặc định `id`).
export const IsolatedObject = (kind: string, param = 'id') => SetMetadata(ISOLATED_OBJECT, { kind, param } satisfies IsolatedObjectMeta);

// Giới hạn độ dài id trước khi tra để id khổng lồ không chạm DB; mọi id dài hơn là "sai định dạng".
const MAX_ID_LENGTH = 256;

// Chạy trước handler. Thiếu cổng tra hay lỗi của cổng thì từ chối (lỗi truyền ra bộ lọc: 500, không lộ chi tiết), không bao giờ cho qua.
@Injectable()
export class AliasIsolationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() @Inject(ALIAS_OBJECT_LOOKUP) private readonly lookup?: AliasObjectLookup,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<IsolatedObjectMeta | undefined>(ISOLATED_OBJECT, [context.getHandler(), context.getClass()]);
    if (meta === undefined) return true;
    const request = context.switchToHttp().getRequest<{ params?: Record<string, unknown> }>();
    // Alias lấy từ phiên server, không từ request (SPEC-3/R-03).
    const session = getSession(request);
    if (!session) throw unauthorized();
    if (!this.lookup) throw new Error('ALIAS_OBJECT_LOOKUP chưa được cấu hình');
    const id = request.params?.[meta.param];
    // Phiên admin không có hộp thư: không alias nào để tra, trả cùng 404.
    if (session.role !== 'alias' || typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH) throw aliasObjectNotFound();
    if (!(await this.lookup.owns(meta.kind, session.accountId, id))) throw aliasObjectNotFound();
    return true;
  }
}
