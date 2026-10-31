import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { PubsubOidcGuard } from '../auth/pubsub-oidc.guard';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { SyncService } from './sync.service';

const badRequest = (): AppError => new AppError(ErrorCode.BAD_REQUEST, 400);

interface PushPayload {
  emailAddress: string;
  historyId: string;
}

// Thông điệp Pub/Sub push: { message: { data: base64(JSON { emailAddress, historyId }) } }. Hỏng ở bất kỳ bước nào thì 400.
function parsePush(body: unknown): PushPayload {
  const data = (body as { message?: { data?: unknown } } | null)?.message?.data;
  if (typeof data !== 'string' || data === '') throw badRequest();
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
  } catch {
    throw badRequest();
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw badRequest();
  const { emailAddress, historyId } = payload as Record<string, unknown>;
  if (typeof emailAddress !== 'string' || emailAddress === '') throw badRequest();
  // Gmail gửi historyId là số; chấp nhận chuỗi chữ số. Số vượt miền số nguyên an toàn đã mất độ chính xác khi parse JSON nên bị từ chối.
  const text = typeof historyId === 'number' && Number.isSafeInteger(historyId) && historyId >= 0 ? String(historyId) : historyId;
  if (typeof text !== 'string' || !/^\d{1,19}$/.test(text)) throw badRequest();
  return { emailAddress, historyId: text };
}

// DSN-1/API-81, SPEC-1/R-06: route công khai (không phiên) tự xác thực bằng token OIDC của Pub/Sub. Trả 204 ngay; history xử lý nền.
@Controller('internal/gmail')
export class GmailPushController {
  constructor(@Inject(SyncService) private readonly sync: SyncService) {}

  @Public()
  @UseGuards(PubsubOidcGuard)
  @Post('push')
  @HttpCode(204)
  push(@Body() body: unknown): void {
    const { emailAddress, historyId } = parsePush(body);
    this.sync.handlePush(emailAddress, historyId);
  }
}
