import { Inject, Injectable } from '@nestjs/common';
import type { GoogleFlow } from './google-flow';
import { ImpersonationGate } from './impersonation-gate';
import type { GoogleScope } from './scopes';
import { TokenProvider } from './token-provider';

export interface GoogleAccessRequest {
  flow: GoogleFlow;
  mailbox: string;
  scope: GoogleScope;
  // Bỏ cache (scope-check, DSN-1/API-93): luôn lấy token mới.
  fresh?: boolean;
}

// DSN-1/CMP-05: cửa duy nhất để xin access token Google. Cổng mạo danh (SPEC-2/R-15, DSN-1/RZ-36) chạy trước, ở MỖI lần xin
// kể cả khi token đã có trong cache, để hub vừa bị gỡ khỏi danh sách mất quyền ngay; chỉ sau khi qua cổng mới đụng tới cache hay Google.
@Injectable()
export class GoogleAuthService {
  constructor(
    @Inject(ImpersonationGate) private readonly gate: ImpersonationGate,
    @Inject(TokenProvider) private readonly tokens: TokenProvider,
  ) {}

  async getAccessToken(request: GoogleAccessRequest): Promise<string> {
    await this.gate.assertAllowed(request.flow, request.mailbox);
    return this.tokens.getToken({ subject: request.mailbox, scope: request.scope, fresh: request.fresh });
  }
}
