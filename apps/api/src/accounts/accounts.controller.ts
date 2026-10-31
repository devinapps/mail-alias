import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '../common/guards/roles.guard';
import { AccountListRepository } from './accounts.repository';
import { AccountListQueryDto, type AccountListResponse } from './dto/account-list.dto';

// SPEC-2/P-01, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/accounts')
export class AccountsController {
  constructor(private readonly repository: AccountListRepository) {}

  // DSN-1/API-30
  @Get()
  list(@Query() query: AccountListQueryDto): Promise<AccountListResponse> {
    return this.repository.list(query.page === undefined ? 1 : Number(query.page), query.filter);
  }
}
