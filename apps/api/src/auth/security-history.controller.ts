import { Controller, Get, Query, Req } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AllowWhenMustChange } from './must-change-password.guard';
import { SecurityHistoryService } from './security-history.service';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// Tham số phân trang là số nguyên thập phân thuần; sai thì 400 (không đoán).
function integer(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  const value = Number(raw);
  if (value < min || value > max) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return value;
}

@Controller('api')
export class SecurityHistoryController {
  constructor(private readonly history: SecurityHistoryService) {}

  // DSN-1/API-05, SPEC-1/R-15: mỗi người luôn xem được lịch sử của chính mình, kể cả khi phải đổi mật khẩu (SPEC-1/R-14).
  @AllowWhenMustChange()
  @Get('me/security-history')
  async mine(@Req() request: object, @Query('limit') limit?: unknown, @Query('offset') offset?: unknown) {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    return this.history.list(session.accountId, integer(limit, DEFAULT_LIMIT, 1, MAX_LIMIT), integer(offset, 0, 0, 1_000_000_000));
  }

  // DSN-1/API-06, SPEC-1/R-17: không ai (kể cả admin) xem lịch sử bảo mật của người khác; admin chỉ thấy việc của họ trong nhật ký audit. Luôn 403.
  // Alias gọi route này nhận 403 từ RolesGuard trước khi tới đây.
  @Roles('admin')
  @Get('admin/accounts/:id/security-history')
  forbidden(): never {
    throw new AppError(ErrorCode.FORBIDDEN, 403);
  }
}
