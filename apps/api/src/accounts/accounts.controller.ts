import { Controller, Delete, Get, Headers, HttpCode, Optional, Param, Post, Query, Req } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action.decorator';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AccountDeleteService, type DeleteAccountResult } from './account-delete.service';
import { AccountStateService } from './account-state.service';
import { AccountListRepository } from './accounts.repository';
import { AccountListQueryDto, type AccountListResponse } from './dto/account-list.dto';

// SPEC-2/P-01, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/accounts')
export class AccountsController {
  constructor(
    private readonly repository: AccountListRepository,
    private readonly state: AccountStateService,
    // PLAN-3/TK-19: cần Google (module chủ cấp ở TK-15/TK-51). Chưa có thì route trả 501, không ghi gì và không gọi Google.
    @Optional() private readonly deleter?: AccountDeleteService,
  ) {}

  // DSN-1/API-30
  @Get()
  list(@Query() query: AccountListQueryDto): Promise<AccountListResponse> {
    return this.repository.list(query.page === undefined ? 1 : Number(query.page), query.filter);
  }

  // DSN-1/API-35, SPEC-2/P-03, R-23: tắt login; audit do decorator ghi (route này không tự gọi AuditService).
  @Post(':id/disable')
  @HttpCode(200)
  @AuditAction('account_disable')
  disable(@Param('id') id: string, @Req() request: object): Promise<{ state: 'disabled' }> {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    // SPEC-2/R-10: actor để từ chối tự tắt.
    return this.state.disable(id, session.accountId);
  }

  // DSN-1/API-36, SPEC-2/P-03, R-23: bật lại login.
  @Post(':id/enable')
  @HttpCode(200)
  @AuditAction('account_enable')
  enable(@Param('id') id: string): Promise<{ state: 'enabled' }> {
    return this.state.enable(id);
  }

  // DSN-1/API-37, SPEC-2/F-02, R-08: xóa alias hay login; X-Confirm-Address phải là địa chỉ đích. Audit do decorator ghi (target mặc định là :id).
  @Delete(':id')
  @HttpCode(200)
  @AuditAction('account_delete')
  delete(@Param('id') id: string, @Headers('x-confirm-address') confirm: string | undefined, @Req() request: object): Promise<DeleteAccountResult> {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    if (this.deleter === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.deleter.delete(session.accountId, id, confirm);
  }
}
