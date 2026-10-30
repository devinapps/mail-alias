import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { AuthService } from './auth.service';
import { ClientIpResolver } from './client-ip';
import { LoginDto } from './dto/login.dto';
import { Public } from './public.decorator';
import { clearedSessionCookie, readSessionToken } from './session-cookie';

interface LoginResponse {
  setHeader(name: string, value: string): unknown;
}

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly clientIp: ClientIpResolver,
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
    response.setHeader('Set-Cookie', clearedSessionCookie());
  }
}
