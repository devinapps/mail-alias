import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from './public.decorator';

// IP nguồn tạm lấy từ kết nối (request.ip); TK-07 thay bằng ClientIpResolver đọc header của Caddy.
interface LoginRequest {
  ip?: string;
}
interface LoginResponse {
  setHeader(name: string, value: string): unknown;
}

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // SPEC-1/R-06: đăng nhập nằm trong danh sách công khai được review.
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() request: LoginRequest, @Res({ passthrough: true }) response: LoginResponse) {
    const { cookie, ...body } = await this.auth.login(dto, request.ip ?? null);
    response.setHeader('Set-Cookie', cookie);
    return body;
  }
}
