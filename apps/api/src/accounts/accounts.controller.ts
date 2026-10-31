import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action.decorator';
import { Roles } from '../common/guards/roles.guard';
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
  disable(@Param('id') id: string): Promise<{ state: 'disabled' }> {
    return this.state.disable(id);
  }

  // DSN-1/API-36, SPEC-2/P-03, R-23: bật lại login.
  @Post(':id/enable')
  @HttpCode(200)
  @AuditAction('account_enable')
  enable(@Param('id') id: string): Promise<{ state: 'enabled' }> {
    return this.state.enable(id);
  }
}
