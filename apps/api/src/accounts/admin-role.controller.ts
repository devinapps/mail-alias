import { Body, Controller, Delete, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ClientIpResolver } from '../auth/client-ip';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AdminRoleService } from './admin-role.service';
import { GrantAdminRoleDto } from './dto/admin-role.dto';

// SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/accounts')
export class AdminRoleController {
  constructor(
    private readonly service: AdminRoleService,
    private readonly clientIp: ClientIpResolver,
  ) {}

  @Post(':id/admin-role')
  @HttpCode(200)
  grant(@Param('id') id: string, @Body() dto: GrantAdminRoleDto, @Req() request: object) {
    return this.service.grant(this.actor(request), id, dto.confirmed, this.clientIp.resolve(request));
  }

  @Delete(':id/admin-role')
  @HttpCode(200)
  revoke(@Param('id') id: string, @Req() request: object) {
    return this.service.revoke(this.actor(request), id, this.clientIp.resolve(request));
  }

  private actor(request: object): string {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    return session.accountId;
  }
}
