import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { AccountRepository } from '../accounts/account.repository';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { AuthService } from './auth.service';
import { ClientIpResolver } from './client-ip';
import { LoginDto } from './dto/login.dto';
import { AllowWhenMustChange } from './must-change-password.guard';
import { Public } from './public.decorator';
import { ResetNoticesService } from './reset-notices.service';
import { clearSessionCookie, readSessionToken } from '../common/session-cookie';

interface LoginResponse {
  setHeader(name: string, value: string): unknown;
}

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly clientIp: ClientIpResolver,
    private readonly accounts: AccountRepository,
    private readonly notices: ResetNoticesService,
  ) {}

  // SPEC-1/R-06: đăng nhập nằm trong danh sách công khai được review.
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() request: object, @Res({ passthrough: true }) response: LoginResponse) {
    const { cookie, ...body } = await this.auth.login(dto, this.clientIp.resolve(request));
    response.setHeader('Set-Cookie', cookie);
    return body;
  }

  // SPEC-1/R-06: đăng xuất không cần phiên hợp lệ để trình duyệt luôn về được trang đăng nhập; luôn 204 và xóa cookie, sau khi phiên đã bị thu hồi.
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: object, @Res({ passthrough: true }) response: LoginResponse): Promise<void> {
    await this.auth.logout(readSessionToken(request), this.clientIp.resolve(request));
    clearSessionCookie(response);
  }

  // DSN-1/API-03: dùng được cả khi phải đổi mật khẩu (client cần biết cờ và thông báo). Không có route nào đóng thông báo (SPEC-1/R-15).
  @AllowWhenMustChange()
  @Get('session')
  async session(@Req() request: object) {
    const session = getSession(request);
    const account = session === undefined ? null : await this.accounts.findById(session.accountId);
    if (account === null) throw unauthorized();
    return {
      address: account.address,
      displayName: account.displayName,
      role: account.role,
      mustChangePassword: account.mustChangePassword,
      resetNotices: await this.notices.forSession(account.id, session!.createdAt ?? new Date()),
    };
  }
}
