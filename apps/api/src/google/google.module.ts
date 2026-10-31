import { type DynamicModule, Module } from '@nestjs/common';
import { createLogger } from '../common/logging/logger';
import { DIRECTORY_CLIENT_OPTIONS, DirectoryClient } from './directory.client';
import { GoogleAuthService } from './google-auth.service';
import { GmailMailClient } from './gmail-mail.client';
import { GmailSendAsClient } from './gmail.client';
import { ImpersonationGate, type ImpersonationGateOptions } from './impersonation-gate';
import { TokenProvider } from './token-provider';

// Cấu hình môi trường của Google client; chưa có khóa trong tệp cấu hình (DSN-1/DM-37) nên bắt buộc truyền vào, không mặc định.
export interface GoogleModuleOptions extends Omit<ImpersonationGateOptions, 'logger'> {
  // Service account được cấp delegation; ký JWT bằng IAM Credentials signJwt (DSN-1/DEC-11).
  serviceAccount: string;
  // Danh tính WIF của backend: trả access token liên kết (STS) từ role IAM của EC2.
  federatedToken: () => Promise<string>;
}

@Module({})
export class GoogleModule {
  // Thiếu hoặc sai cấu hình thì lỗi ngay lúc dựng module (SPEC-4/R-04).
  static register(options: GoogleModuleOptions): DynamicModule {
    if (typeof options.serviceAccount !== 'string' || options.serviceAccount.trim() === '') {
      throw new Error('GoogleModule: serviceAccount là bắt buộc và không được để trống');
    }
    const logger = createLogger().child({ component: 'google' });
    const gate = new ImpersonationGate({
      logger,
      hubAddresses: options.hubAddresses,
      directoryAdmin: options.directoryAdmin,
      probeMailboxes: options.probeMailboxes,
      linkedMailboxes: options.linkedMailboxes,
    });
    const tokens = new TokenProvider({
      serviceAccount: options.serviceAccount,
      federatedToken: options.federatedToken,
      logger,
    });
    return {
      module: GoogleModule,
      providers: [
        { provide: ImpersonationGate, useValue: gate },
        { provide: TokenProvider, useValue: tokens },
        GoogleAuthService,
        // PLAN-4/TK-02: client Gmail cho mail; GMAIL_MAIL_CLIENT_OPTIONS là @Optional nên dùng mặc định.
        GmailMailClient,
        // PLAN-3/TK-06: Directory và Groups Settings luôn mạo danh admin directory của cấu hình; send-as dùng cấu hình Gmail mặc định.
        { provide: DIRECTORY_CLIENT_OPTIONS, useValue: { directoryAdmin: options.directoryAdmin } },
        DirectoryClient,
        GmailSendAsClient,
      ],
      // PLAN-3 cần ImpersonationGate để cấp hub ứng viên và hộp thư chuyển đổi.
      exports: [GoogleAuthService, ImpersonationGate, GmailMailClient, DirectoryClient, GmailSendAsClient],
    };
  }
}
