import { type DynamicModule, Module, type OnModuleInit, Optional, type Type } from '@nestjs/common';
import { PubsubOidcGuard } from '../auth/pubsub-oidc.guard';
import { CONFIG, ConfigModule } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { GmailPushController } from './gmail-push.controller';
import { HistoryProcessor } from './history-processor';
import { MailIndexRepository } from './mail-index.repository';
import { MailSyncJob } from './mail-sync.job';
import { pushAuthProviders } from './push-auth';
import { StateWriter } from './state-writer';
import { SyncService } from './sync.service';
import { GMAIL_WATCH_API, GMAIL_WATCH_OPTIONS, type GmailWatchOptions, HttpGmailWatchApi, MAIL_INDEX_CLOCK, WatchService } from './watch.service';

export interface MailSyncOptions extends GmailWatchOptions {
  // PLAN-3/TK-51: lấy topicName từ gmail_push.topic của CONFIG lúc khởi tạo (ứng dụng thật; tệp cấu hình chỉ nạp được khi khởi động nên không truyền tĩnh
  // được). Thắng topicName nếu cả hai có.
  topicFromConfig?: boolean;
}

// DSN-1/CMP-07. Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). GmailMailClient và GoogleAuthService đến từ module Google của ứng dụng
// (GoogleModule.register cần cấu hình môi trường nên module này nhận nó làm tham số).
// Có tham số `sync` thì module còn mang route Gmail push, đồng bộ bù, users.watch và job `mail-sync` (cần ConfigModule và JobsModule).
// Không có thì chỉ có bộ lập chỉ mục từ history (PLAN-4/TK-06, TK-07).
@Module({})
export class MailIndexModule implements OnModuleInit {
  // JobRegistry và job chỉ có khi module dựng với `sync`. Ở tiến trình api registry không bao giờ start nên đăng ký vô hại.
  constructor(
    @Optional() private readonly registry?: JobRegistry,
    @Optional() private readonly job?: MailSyncJob,
  ) {}

  static register(google: Type<unknown> | DynamicModule, sync?: MailSyncOptions): DynamicModule {
    const base = [MailIndexRepository, StateWriter, HistoryProcessor];
    if (sync === undefined) {
      return { module: MailIndexModule, imports: [google], providers: base, exports: [HistoryProcessor, MailIndexRepository, StateWriter] };
    }
    return {
      module: MailIndexModule,
      imports: [google, ConfigModule, JobsModule],
      controllers: [GmailPushController],
      providers: [
        ...base,
        SyncService,
        WatchService,
        MailSyncJob,
        PubsubOidcGuard,
        ...pushAuthProviders,
        { provide: GMAIL_WATCH_API, useClass: HttpGmailWatchApi },
        sync.topicFromConfig === true
          ? { provide: GMAIL_WATCH_OPTIONS, inject: [CONFIG], useFactory: (config: AppConfig): GmailWatchOptions => ({ topicName: config.gmail_push.topic }) }
          : { provide: GMAIL_WATCH_OPTIONS, useValue: { ...(sync.topicName === undefined ? {} : { topicName: sync.topicName }) } },
        { provide: MAIL_INDEX_CLOCK, useValue: { now: () => new Date() } },
      ],
      exports: [HistoryProcessor, MailIndexRepository, StateWriter, SyncService],
    };
  }

  onModuleInit(): void {
    if (this.registry !== undefined && this.job !== undefined) this.registry.register(this.job);
  }
}
