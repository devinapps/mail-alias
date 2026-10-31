import { Inject, Injectable, Optional } from '@nestjs/common';
import { DEFAULT_GMAIL_BASE_URL, DEFAULT_GMAIL_TIMEOUT_MS, GMAIL_MAIL_CLIENT_OPTIONS } from './gmail-mail.client';
import type { GmailMailboxRef, GmailMailClientOptions, GmailSendAs } from './gmail-mail.types';
import type { GoogleScope } from './scopes';
import { GoogleAuthService } from './google-auth.service';
import { callGoogleJson, type GoogleCall, type GoogleTransport } from './google-errors';
import { GOOGLE_SCOPES } from './scopes';

// PLAN-3/TK-06, DSN-1/CMP-05, DSN-1/IC-06: các lời gọi send-as mà GmailMailClient (PLAN-4/TK-02) chưa có. Liệt kê send-as vẫn dùng
// GmailMailClient.listSendAs (không viết lại); lớp này thêm đọc MỘT bản ghi (dùng để đọc lại tới khi có hiệu lực hay đã mất, 404, DSN-1/RZ-27),
// tạo và xóa. Tạo và xóa dùng scope gmail.settings.sharing (owner xác nhận 2026-10-31); đọc dùng gmail.modify như GmailMailClient.
//
// Cùng cách dựng với GmailMailClient: token xin mới ở mỗi lời gọi qua GoogleAuthService (cổng mạo danh chạy ở mỗi lần xin), đường dẫn luôn
// `users/me` nên không đọc được hộp thư khác với hộp thư đã qua cổng. Lỗi là GoogleApiError có tên (google-errors.ts), khác GmailApiError của
// GmailMailClient.listSendAs vì hai lớp client viết ở hai task; cả hai đều mang (status, reason).
export interface GmailSendAsInput {
  sendAsEmail: string;
  displayName?: string;
  replyToAddress?: string;
  // true: Gmail coi địa chỉ là alias của chính hộp thư (mặc định của Gmail).
  treatAsAlias?: boolean;
}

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
    return this.json(ref, GOOGLE_SCOPES.gmail_modify, `settings/sendAs/${sendAsKey(sendAsEmail)}`);
  }

  // Sau khi tạo, Gmail có thể trả "sendAsEmail is not a valid user or group" khi group chưa lan truyền: lỗi tạm mà người gọi thử lại theo
  // DSN-1/RZ-27 (client không tự thử lại, câu của Google nằm ở `detail` của lỗi).
  async createSendAs(ref: GmailMailboxRef, input: GmailSendAsInput): Promise<GmailSendAs> {
    sendAsKey(input.sendAsEmail);
    const { sendAsEmail, displayName, replyToAddress, treatAsAlias } = input;
    const body = {
      sendAsEmail,
      ...(displayName === undefined ? {} : { displayName }),
      ...(replyToAddress === undefined ? {} : { replyToAddress }),
      ...(treatAsAlias === undefined ? {} : { treatAsAlias }),
    };
    return this.json(ref, GOOGLE_SCOPES.gmail_settings_sharing, 'settings/sendAs', { method: 'POST', body });
  }

  async deleteSendAs(ref: GmailMailboxRef, sendAsEmail: string): Promise<void> {
    await callGoogleJson(this.transport, this.request(ref, GOOGLE_SCOPES.gmail_settings_sharing, `settings/sendAs/${sendAsKey(sendAsEmail)}`, { method: 'DELETE' }), {
      allowEmpty: true,
    });
  }

  private request(ref: GmailMailboxRef, scope: GoogleScope, path: string, init: { method?: string; body?: unknown } = {}): GoogleCall {
    return { access: { flow: ref.flow, mailbox: ref.mailbox, scope }, url: `${this.baseUrl}/gmail/v1/users/me/${path}`, ...init };
  }

  private json(ref: GmailMailboxRef, scope: GoogleScope, path: string, init: { method?: string; body?: unknown } = {}): Promise<GmailSendAs> {
    return callGoogleJson<GmailSendAs>(this.transport, this.request(ref, scope, path, init), {});
  }
}

function sendAsKey(value: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new RangeError('sendAsEmail must not be blank');
  return encodeURIComponent(value);
}
