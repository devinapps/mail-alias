import { Body, Controller, Delete, Get, HttpCode, Param, Put, Req, Res, StreamableFile } from '@nestjs/common';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { getSession, unauthorized } from '../../common/guards/session.guard';
import { MAX_LOGO_BYTES } from './logo';
import { SignatureService, type SignatureView } from './signature.service';

// DSN-1/API-101: thân PUT tối đa 100 KB.
const MAX_BODY_BYTES = 102_400;
const SHA256 = /^[0-9a-f]{64}$/;

// Đọc tối đa MAX_LOGO_BYTES + 1 byte rồi ngắt (DSN-1/RZ-103): quá 204 800 byte là LOGO_INVALID mà không giữ cả tệp trong bộ nhớ.
async function readLogoBytes(request: AsyncIterable<Buffer | string>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buffer.length;
    if (total > MAX_LOGO_BYTES) throw new AppError('LOGO_INVALID', 400);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

// DSN-1/API-100 tới API-104, RZ-101. SPEC-3/R-29, R-33: @Roles('alias') (admin 403), alias luôn lấy từ phiên; thân PUT không dùng lớp DTO để trường địa chỉ
// hay id thừa bị bỏ qua thay vì bị từ chối (DSN-1/API-101). Không log thân.
@Roles('alias')
@Controller('api/mail/signature')
export class SignatureController {
  constructor(private readonly signatures: SignatureService) {}

  @Get()
  get(@Req() request: object): Promise<SignatureView> {
    return this.signatures.get(this.session(request));
  }

  @Put()
  put(@Req() request: object, @Body() body: unknown): Promise<{ html: string; autoInsert: boolean; stripped: boolean }> {
    const session = this.session(request);
    if (Buffer.byteLength(JSON.stringify(body ?? null)) > MAX_BODY_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413);
    const { html, autoInsert } = (typeof body === 'object' && body !== null ? body : {}) as { html?: unknown; autoInsert?: unknown };
    if (typeof html !== 'string' || typeof autoInsert !== 'boolean') throw new AppError(ErrorCode.BAD_REQUEST, 400);
    return this.signatures.save(session, html, autoInsert);
  }

  @Put('logo')
  async putLogo(@Req() request: object): Promise<{ sha256: string; type: string }> {
    const session = this.session(request);
    return this.signatures.putLogo(session, await readLogoBytes(request as AsyncIterable<Buffer>));
  }

  @Get('logo/:sha256')
  async getLogo(@Req() request: object, @Param('sha256') sha256: string, @Res({ passthrough: true }) response: { set(headers: Record<string, string>): void }): Promise<StreamableFile> {
    const logo = SHA256.test(sha256) ? await this.signatures.getLogo(this.session(request), sha256) : null;
    if (!logo) throw new AppError(ErrorCode.NOT_FOUND, 404);
    response.set({
      'Content-Type': logo.type,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': 'sandbox',
    });
    return new StreamableFile(logo.bytes);
  }

  @Delete('logo')
  @HttpCode(204)
  async deleteLogo(@Req() request: object): Promise<void> {
    await this.signatures.deleteLogo(this.session(request));
  }

  private session(request: object) {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return session;
  }
}
