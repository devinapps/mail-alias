import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { ClientIpResolver } from './client-ip';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AllowWhenMustChange } from './must-change-password.guard';
import { PasswordService } from './password.service';
import { clearedSessionCookie } from './session-cookie';

@Controller('api/auth')
export class PasswordController {
  constructor(
    private readonly passwords: PasswordService,
    private readonly clientIp: ClientIpResolver,
  ) {}

  // DSN-1/API-04: cần phiên (SessionGuard toàn cục). 204 khi đổi xong: mọi phiên đã bị xóa nên cookie cũng bị xóa, client về đăng nhập.
  @AllowWhenMustChange()
  @Post('password')
  @HttpCode(204)
  async change(@Body() dto: ChangePasswordDto, @Req() request: object, @Res({ passthrough: true }) response: { setHeader(name: string, value: string): unknown }): Promise<void> {
    const session = getSession(request);
    if (session === undefined) throw unauthorized();
    await this.passwords.change(session.accountId, dto, this.clientIp.resolve(request));
    response.setHeader('Set-Cookie', clearedSessionCookie());
  }
}
