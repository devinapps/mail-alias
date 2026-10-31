import { Inject, Injectable, Optional } from '@nestjs/common';
import { DEFAULT_GMAIL_BASE_URL, DEFAULT_GMAIL_TIMEOUT_MS, GMAIL_MAIL_CLIENT_OPTIONS } from './gmail-mail.client';
import type { GmailMailboxRef, GmailMailClientOptions, GmailSendAs } from './gmail-mail.types';
import { GoogleAuthService } from './google-auth.service';
import { callGoogleJson, type GoogleTransport } from './google-errors';
import { GOOGLE_SCOPES } from './scopes';

// PLAN-3/TK-06, DSN-1/CMP-05, DSN-1/IC-06: các lời gọi send-as mà GmailMailClient (PLAN-4/TK-02) chưa có. Liệt kê send-as vẫn dùng
// GmailMailClient.listSendAs (không viết lại); lớp này chỉ thêm đọc MỘT bản ghi, dùng để đọc lại tới khi có hiệu lực hay đã mất (404, DSN-1/RZ-27).
//
// Chưa có tạo và xóa send-as: Gmail đòi scope gmail.settings.sharing cho hai lời gọi đó, mà scopes.ts (PLAN-1/TK-28) chưa khai báo và
// nằm ngoài Files của TK-06; thêm cùng scope khi owner chốt (xem báo cáo TK-06).
//
// Cùng cách dựng với GmailMailClient: token xin mới ở mỗi lời gọi qua GoogleAuthService (cổng mạo danh chạy ở mỗi lần xin), đường dẫn luôn
// `users/me` nên không đọc được hộp thư khác với hộp thư đã qua cổng. Lỗi là GoogleApiError có tên (google-errors.ts), khác GmailApiError của
// GmailMailClient.listSendAs vì hai lớp client viết ở hai task; cả hai đều mang (status, reason).
@Injectable()
export class GmailSendAsClient {
  private readonly baseUrl: string;
  private readonly transport: GoogleTransport;

  constructor(
    @Inject(GoogleAuthService) auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(GMAIL_MAIL_CLIENT_OPTIONS) options: GmailMailClientOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? DEFAULT_GMAIL_BASE_URL;
    const timeoutMs = options.timeoutMs ?? DEFAULT_GMAIL_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('GmailSendAsClient: timeoutMs must be a positive number');
    this.transport = { auth, doFetch: options.fetch ?? fetch, timeoutMs };
  }

  async getSendAs(ref: GmailMailboxRef, sendAsEmail: string): Promise<GmailSendAs> {
    if (typeof sendAsEmail !== 'string' || sendAsEmail.trim() === '') throw new RangeError('sendAsEmail must not be blank');
    return callGoogleJson<GmailSendAs>(
      this.transport,
      {
        access: { flow: ref.flow, mailbox: ref.mailbox, scope: GOOGLE_SCOPES.gmail_modify },
        url: `${this.baseUrl}/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(sendAsEmail)}`,
      },
      {},
    );
  }
}
