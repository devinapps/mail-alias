import { type DynamicModule, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { DIRECTORY_CLIENT_OPTIONS, DirectoryClient } from './directory.client';
import { GoogleAuthService } from './google-auth.service';
import { GMAIL_MAIL_CLIENT_OPTIONS, GmailMailClient } from './gmail-mail.client';
import { GmailSendAsClient } from './gmail.client';
import { GOOGLE_RUNTIME_OVERRIDES, type GoogleRuntimeOverrides, googleOptionsFromConfig } from './google-runtime';
import { ImpersonationGate, type ImpersonationGateOptions } from './impersonation-gate';
import { TokenProvider } from './token-provider';

// Cấu hình môi trường của Google client; chưa có khóa trong tệp cấu hình (DSN-1/DM-37) nên bắt buộc truyền vào, không mặc định.
export interface GoogleModuleOptions extends Omit<ImpersonationGateOptions, 'logger'> {
  // Service account được cấp delegation; ký JWT bằng IAM Credentials signJwt (DSN-1/DEC-11).
  serviceAccount: string;
  // Danh tính WIF của backend: trả access token liên kết (STS) từ role IAM của EC2.
  federatedToken: () => Promise<string>;
}

const GOOGLE_MODULE_OPTIONS = Symbol('GOOGLE_MODULE_OPTIONS');
const OPTIONAL_OVERRIDES = { token: GOOGLE_RUNTIME_OVERRIDES, optional: true } as const;

@Module({})
export class GoogleModule {
  // PLAN-3/TK-51: tùy chọn đọc từ CONFIG và bảng hub (PG_POOL) khi module khởi tạo; ConfigModule và DbModule là toàn cục. Người gọi dựng một đối tượng
  // module rồi dùng chung cho mọi nơi import (MailModule, MailIndexModule) để Nest chỉ dựng một bản.
  static registerFromConfig(): DynamicModule {
    return {
      module: GoogleModule,
      providers: [
        {
          provide: GOOGLE_MODULE_OPTIONS,
          inject: [CONFIG, PG_POOL, OPTIONAL_OVERRIDES],
          useFactory: (config: AppConfig, pool: Pool, overrides?: GoogleRuntimeOverrides) => googleOptionsFromConfig(config, pool, overrides),
        },
        {
          provide: ImpersonationGate,
          inject: [GOOGLE_MODULE_OPTIONS],
          useFactory: (options: GoogleModuleOptions) =>
            new ImpersonationGate({
              logger: createLogger().child({ component: 'google' }),
              hubAddresses: options.hubAddresses,
              directoryAdmin: options.directoryAdmin,
              probeMailboxes: options.probeMailboxes,
              linkedMailboxes: options.linkedMailboxes,
            }),
        },
        {
          provide: TokenProvider,
          inject: [GOOGLE_MODULE_OPTIONS, OPTIONAL_OVERRIDES],
          useFactory: (options: GoogleModuleOptions, overrides?: GoogleRuntimeOverrides) =>
            new TokenProvider({
              serviceAccount: options.serviceAccount,
              federatedToken: options.federatedToken,
              logger: createLogger().child({ component: 'google' }),
              ...(overrides?.fetch === undefined ? {} : { fetch: overrides.fetch }),
            }),
        },
        {
          provide: GMAIL_MAIL_CLIENT_OPTIONS,
          inject: [OPTIONAL_OVERRIDES],
          useFactory: (overrides?: GoogleRuntimeOverrides) => (overrides?.gmailBaseUrl === undefined ? {} : { baseUrl: overrides.gmailBaseUrl }),
        },
        {
          provide: DIRECTORY_CLIENT_OPTIONS,
          inject: [GOOGLE_MODULE_OPTIONS],
          useFactory: (options: GoogleModuleOptions) => ({ directoryAdmin: options.directoryAdmin }),
        },
        GoogleAuthService,
        GmailMailClient,
        DirectoryClient,
        GmailSendAsClient,
      ],
      exports: [GoogleAuthService, ImpersonationGate, GmailMailClient, DirectoryClient, GmailSendAsClient],
    };
  }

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
