import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ClientIpResolver } from '../auth/client-ip';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { Roles } from '../common/guards/roles.guard';
import { TemporaryPasswordDto } from './dto/temporary-password.dto';
import { TemporaryPasswordService } from './temporary-password.service';

// SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/accounts')
export class TemporaryPasswordController {
  constructor(
    private readonly service: TemporaryPasswordService,
    private readonly clientIp: ClientIpResolver,
  ) {}

  @Post(':id/temporary-password')
  @HttpCode(204)
  async set(@Param('id') id: string, @Body() dto: TemporaryPasswordDto, @Req() request: object): Promise<void> {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    await this.service.set(session.accountId, id, dto.temporaryPassword, this.clientIp.resolve(request));
  }
}
