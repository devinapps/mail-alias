import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { AuditService } from '../audit/audit.service';
import { AlertSender } from '../alerts/alert-sender';
import { ProcHostMetrics } from '../alerts/host-metrics';
import { IncidentReminderJob } from '../alerts/incident-reminder.job';
import { ResourceAlertRepository } from '../alerts/resource-alert.repository';
import { ResourceAlertCounter } from '../alerts/resource-alert.state';
import { ConfigModule, CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { ScopeCheckService } from '../google/scope-check.service';
import { DbModule, PG_POOL } from '../db/db.module';
import { inviteProofParameterName } from '../ops-cli/invite-proof-switch.command';
import { createSsmHistorySource, InviteProofAuditJob } from './invite-proof-audit.job';
import { JobRegistry, JobScheduler } from './job-registry';
import { JobRunRepository } from './job-run.repository';
import { ScopeCheckJob } from './commands/scope-check';
import { ResourceAlertJob } from './resource-alert.job';
import type { Pool } from 'pg';

// DSN-1/CMP-13: module của tiến trình worker (apps/api/src/worker.ts), không thuộc AppModule. Module của từng job đăng ký
// job của mình vào JobRegistry khi khởi tạo (onModuleInit), trước khi worker gọi JobScheduler.start().
@Module({
  imports: [ConfigModule, DbModule, AlertIncidentModule],
  providers: [
    JobRegistry,
    JobRunRepository,
    ScopeCheckService,
    ScopeCheckJob,
    {
      // DSN-1/RZ-99: tham số `/<env>/settings/invite_proof_enabled`; env lấy từ tiền tố `/<env>/secrets/` của mail.signing_key_param
      // (cấu hình không có trường tên env riêng), region là google.aws_region như client SSM của mail.module.ts.
      // AuditService dựng riêng ở đây (không nhập AuditModule vì audit.module.ts nhập tệp này, thành vòng), và không đăng ký làm
      // provider AuditService để `app.get(AuditService)` vẫn trả bản của AuditModule.
      provide: InviteProofAuditJob,
      inject: [PG_POOL, CONFIG],
      useFactory: (pool: Pool, config: AppConfig) =>
        new InviteProofAuditJob(pool, new AuditService(pool), createSsmHistorySource(config.google.aws_region), inviteProofParameterName(config.mail.signing_key_param.split('/')[1]!)),
    },
    {
      // SPEC-4/R-24, DSN-1/RZ-100: tên môi trường của tiêu đề thư là environment.name, thiếu thì tiền tố `/<env>/` của mail.signing_key_param.
      // AlertSender do AlertSenderModule (toàn cục) cấp khi có cấu hình SES; thiếu thì chỉ ghi sự cố.
      provide: ResourceAlertJob,
      inject: [PG_POOL, CONFIG, { token: AlertSender, optional: true }],
      useFactory: (pool: Pool, config: AppConfig, sender?: AlertSender) =>
        new ResourceAlertJob(
          new ResourceAlertCounter(
            new ResourceAlertRepository(pool),
            config.environment.name ?? config.mail.signing_key_param.split('/')[1]!,
            sender,
          ),
          new ProcHostMetrics(),
        ),
    },
    {
      provide: JobScheduler,
      inject: [JobRegistry, JobRunRepository, CONFIG],
      useFactory: (registry: JobRegistry, runs: JobRunRepository, config: AppConfig) =>
        new JobScheduler({
          registry,
          runs,
          timezone: config.company.timezone,
          logger: createLogger().child({ component: 'worker' }),
        }),
    },
  ],
  exports: [JobRegistry, JobRunRepository, JobScheduler],
})
export class JobsModule implements OnModuleInit {
  constructor(
    @Inject(JobRegistry) private readonly registry: JobRegistry,
    @Inject(IncidentReminderJob) private readonly incidentReminder: IncidentReminderJob,
    @Inject(InviteProofAuditJob) private readonly inviteProofAudit: InviteProofAuditJob,
    @Inject(ScopeCheckJob) private readonly scopeCheck: ScopeCheckJob,
    @Inject(ResourceAlertJob) private readonly resourceAlert: ResourceAlertJob,
  ) {}

  // DSN-1/RZ-87: job nhắc sự cố mỗi phút, đăng ký cùng registry.
  onModuleInit(): void {
    this.registry.register(this.incidentReminder);
    // SPEC-4/R-23, DSN-1/RZ-99: audit đổi công tắc bằng chứng mời mail mỗi phút.
    this.registry.register(this.inviteProofAudit);
    // SPEC-4/AC-18, DSN-1/API-93: kiểm scope Google mỗi 15 phút.
    this.registry.register(this.scopeCheck);
    // SPEC-4/R-24, DSN-1/RZ-100: đo CPU và bộ nhớ mỗi phút, không chạy bù.
    this.registry.register(this.resourceAlert);
  }
}
