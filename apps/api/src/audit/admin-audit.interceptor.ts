import {
  type CallHandler,
  Catch,
  type ExecutionContext,
  type ExceptionFilter,
  HttpException,
  Inject,
  Injectable,
  type NestInterceptor,
  type Type,
  type ArgumentsHost,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type Observable, mergeMap } from 'rxjs';
import type { Pool } from 'pg';
import { ClientIpResolver } from '../auth/client-ip';
import { AppError, ErrorCode, errorCodeForStatus } from '../common/errors/error-codes';
import { HttpExceptionFilter } from '../common/errors/http-exception.filter';
import { getSession } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { AuditService } from './audit.service';

// DSN-1/RZ-44, SPEC-2/R-23: mỗi route /api/admin của SPEC-2 gắn @AuditAction(tên) tạo đúng một bản ghi audit ở nhánh thành công và ở mọi nhánh bị từ chối.
// Nest chạy guard TRƯỚC interceptor nên interceptor không thấy 401, 403 do guard: nhánh lỗi (guard, validation, route) đi qua bộ lọc lỗi gắn cùng decorator.
// Route tự ghi audit bằng AuditService (các route của PLAN-2) thì KHÔNG gắn decorator, để không ghi hai dòng.
export const AUDIT_ACTION_KEY = 'mailAlias:audit-action';

// Phần của request mà hàm chọn target được đọc: tham số đường dẫn, query và body (chỉ để chọn target; không bao giờ ghi nguyên vào audit).
export interface AuditRequest {
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface AuditActionMeta {
  // Tên hành động ghi vào cột action (tối đa 64 ký tự, AuditService kiểm).
  action: string;
  // Chọn target của bản ghi; vắng hoặc trả rỗng thì dùng tham số `id` của đường dẫn, rồi tới actor. Phải là giá trị không nhạy cảm (địa chỉ, id), không phải mật khẩu.
  target?: (request: AuditRequest) => string | undefined;
}

// Người gọi chưa có phiên (401): không có tài khoản nào để nêu.
const ANONYMOUS_ACTOR = 'anonymous';
const SUCCESS_RESULT = 'success';
// Cùng giới hạn của AuditService (512 ký tự cho actor và target; 64 cho result).
const MAX_TEXT = 512;
const MAX_RESULT = 64;

const AUDITED = Symbol('mailAlias:admin-audited');
const SKIP_AUDIT = Symbol('mailAlias:skip-audit');

// SPEC-2/R-23, DSN-1/RZ-44: ngoại lệ duy nhất là lời của admin ở DSN-1/API-51 cho job tồn tại mà chưa xác nhận. Chỉ service biết job tồn tại nên nó gắn cờ lên lỗi 400
// bộ lọc lỗi đọc cờ và bỏ INSERT. Mọi lỗi khác không mang cờ.
export function skipAudit<E extends object>(error: E): E {
  (error as { [SKIP_AUDIT]?: true })[SKIP_AUDIT] = true;
  return error;
}

const auditSkipped = (exception: unknown): boolean => typeof exception === 'object' && exception !== null && (exception as { [SKIP_AUDIT]?: true })[SKIP_AUDIT] === true;
const clientIp = new ClientIpResolver();

// PostgreSQL text không nhận NUL, AuditService từ chối chuỗi quá dài: cắt để giá trị người gọi gửi lên không biến thành mất bản ghi.
const clean = (value: string): string => value.replaceAll('\0', '').slice(0, MAX_TEXT);

function resultOf(exception: unknown): string {
  let code: string = ErrorCode.INTERNAL_ERROR;
  try {
    if (exception instanceof AppError) code = exception.code;
    else if (exception instanceof HttpException) code = errorCodeForStatus(exception.getStatus());
  } catch {
    // đối tượng lỗi hỏng: ghi như lỗi bất ngờ
  }
  return code.toLowerCase().slice(0, MAX_RESULT);
}

class AdminAuditWriter {
  private readonly logger = createLogger().child({ component: 'admin-audit' });

  constructor(
    private readonly audit: AuditService,
    private readonly pool: Pick<Pool, 'query'>,
  ) {}

  // Đúng một lần cho mỗi request (cờ trên request chặn lần hai kể cả khi decorator gắn ở cả controller và method). Không bao giờ ném: lỗi ghi audit
  // chỉ được log (SQLSTATE, không nội dung), không thay đổi kết quả của route.
  async write(request: object, meta: AuditActionMeta, result: string): Promise<void> {
    const marked = request as { [AUDITED]?: true };
    if (marked[AUDITED]) return;
    marked[AUDITED] = true;
    try {
      const actor = await this.actorOf(request);
      await this.audit.append({ actor, target: this.targetOf(request, meta, actor), sourceIp: clientIp.resolve(request), action: meta.action, result });
    } catch (error) {
      try {
        this.logger.error({ action: meta.action, err: error instanceof Error ? error : undefined }, 'Không ghi được audit của thao tác quản trị');
      } catch {
        // log hỏng không được làm mất phản hồi
      }
    }
  }

  // Actor là địa chỉ của tài khoản (cùng mẫu của các route PLAN-2), không phải id; không tra được thì dùng id phiên.
  private async actorOf(request: object): Promise<string> {
    const session = getSession(request);
    if (session === undefined) return ANONYMOUS_ACTOR;
    try {
      const { rows } = await this.pool.query<{ address: string }>('SELECT address FROM account WHERE id = $1', [session.accountId]);
      return rows[0]?.address ?? session.accountId;
    } catch {
      return session.accountId;
    }
  }

  private targetOf(request: object, meta: AuditActionMeta, actor: string): string {
    const view = request as AuditRequest;
    let chosen: unknown;
    try {
      chosen = meta.target?.(view);
    } catch {
      chosen = undefined;
    }
    if (typeof chosen !== 'string' || clean(chosen).trim() === '') chosen = view.params?.id;
    return typeof chosen === 'string' && clean(chosen).trim() !== '' ? clean(chosen) : actor;
  }
}

// Nhánh thành công. Lỗi (từ route hay pipe) đi tiếp tới bộ lọc lỗi, không ghi ở đây.
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  private readonly writer: AdminAuditWriter;

  constructor(
    private readonly reflector: Reflector,
    audit: AuditService,
    @Inject(PG_POOL) pool: Pool,
  ) {
    this.writer = new AdminAuditWriter(audit, pool);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.getAllAndOverride<AuditActionMeta | undefined>(AUDIT_ACTION_KEY, [context.getHandler(), context.getClass()]);
    if (meta === undefined || context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<object>();
    // Ghi xong mới trả kết quả cho client: một bản ghi đã có khi phản hồi tới nơi.
    return next.handle().pipe(
      mergeMap(async (value: unknown) => {
        await this.writer.write(request, meta, SUCCESS_RESULT);
        return value;
      }),
    );
  }
}

// Nhánh bị từ chối: guard (401, 403), validation (400), route (4xx, 5xx). Bộ lọc của route thay bộ lọc toàn cục nên kế thừa HttpExceptionFilter để phản hồi
// vẫn là thân lỗi chuẩn (DSN-1/RZ-93). Host của bộ lọc không có handler nên tên hành động đi theo lớp con do decorator tạo (adminAuditFilterFor).
@Catch()
export abstract class AdminAuditFilter extends HttpExceptionFilter implements ExceptionFilter {
  protected abstract readonly meta: AuditActionMeta;
  private readonly writer: AdminAuditWriter;

  constructor(audit: AuditService, @Inject(PG_POOL) pool: Pool) {
    super(createLogger());
    this.writer = new AdminAuditWriter(audit, pool);
  }

  override async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    // SPEC-2/R-23
    if (host.getType() === 'http' && !auditSkipped(exception)) await this.writer.write(host.switchToHttp().getRequest<object>(), this.meta, resultOf(exception));
    super.catch(exception, host);
  }
}

export function adminAuditFilterFor(meta: AuditActionMeta): Type<ExceptionFilter> {
  @Catch()
  @Injectable()
  class BoundAdminAuditFilter extends AdminAuditFilter {
    protected readonly meta = meta;
  }
  return BoundAdminAuditFilter;
}
