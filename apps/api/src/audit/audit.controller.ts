import { Controller, Get, Query } from '@nestjs/common';
import { normalizeAddress } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { type AuditEntryView, AuditQueryService } from './audit-query.service';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const badRequest = (): AppError => new AppError(ErrorCode.BAD_REQUEST, 400);

// Số nguyên thập phân thuần trong khoảng; sai thì 400 (không đoán).
function integer(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) throw badRequest();
  const value = Number(raw);
  if (value < min || value > max) throw badRequest();
  return value;
}

// Ngày YYYY-MM-DD có thật trên lịch (2026-02-30 bị từ chối).
function day(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw badRequest();
  const parsed = new Date(`${raw}T00:00:00Z`);
  // PostgreSQL date không có năm 0: từ chối trước khi tới DB để không thành 500.
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw || Number(raw.slice(0, 4)) < 1) throw badRequest();
  return raw;
}

// SPEC-1/R-16, P-07: chỉ admin xem; alias nhận 403 từ RolesGuard. Không có route sửa hay xóa (PUT, PATCH, DELETE, POST đều 404, SPEC-1/R-19).
@Roles('admin')
@Controller('api/admin')
export class AuditController {
  constructor(private readonly audit: AuditQueryService) {}

  @Get('audit')
  list(
    @Query('account') account?: unknown,
    @Query('from') from?: unknown,
    @Query('to') to?: unknown,
    @Query('limit') limit?: unknown,
    @Query('offset') offset?: unknown,
  ): Promise<AuditEntryView[]> {
    if (account !== undefined && (typeof account !== 'string' || normalizeAddress(account) === '')) throw badRequest();
    const fromDay = day(from);
    const toDay = day(to);
    if (fromDay !== undefined && toDay !== undefined && fromDay > toDay) throw badRequest();
    return this.audit.list({
      account: account === undefined ? undefined : normalizeAddress(account as string),
      from: fromDay,
      to: toDay,
      limit: integer(limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      offset: integer(offset, 0, 0, 1_000_000_000),
    });
  }
}
