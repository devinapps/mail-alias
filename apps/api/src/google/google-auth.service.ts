import { Inject, Injectable } from '@nestjs/common';
import type { GoogleFlow } from './google-flow';
import { HubFaultError, isHubFault } from './hub-fault';
import { ImpersonationGate } from './impersonation-gate';
import type { GoogleScope } from './scopes';
import { TokenProvider } from './token-provider';

export interface GoogleAccessRequest {
  flow: GoogleFlow;
  mailbox: string;
  scope: GoogleScope;
  // Bỏ cache (scope-check, DSN-1/API-93): luôn lấy token mới.
  fresh?: boolean;
  // Đường request của alias: hub của alias. Có thì lỗi mức hub thành HubFaultError (DSN-1/RZ-87).
  hubId?: string;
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
    try {
      await this.gate.assertAllowed(request.flow, request.mailbox);
      return await this.tokens.getToken({ subject: request.mailbox, scope: request.scope, fresh: request.fresh });
    } catch (error) {
      // SPEC-4/R-11, DSN-1/RZ-87: trên đường request của alias, lỗi mức hub thành HubFaultError; lỗi khác đi qua nguyên vẹn.
      if (request.hubId !== undefined && isHubFault(error)) throw new HubFaultError(request.hubId);
      throw error;
    }
  }
}
