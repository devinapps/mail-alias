import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { IncidentReminderJob } from '../alerts/incident-reminder.job';
import { ConfigModule, CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { DbModule } from '../db/db.module';
import { JobRegistry, JobScheduler } from './job-registry';
import { JobRunRepository } from './job-run.repository';

// DSN-1/CMP-13: module của tiến trình worker (apps/api/src/worker.ts), không thuộc AppModule. Module của từng job đăng ký
// job của mình vào JobRegistry khi khởi tạo (onModuleInit), trước khi worker gọi JobScheduler.start().
@Module({
  imports: [ConfigModule, DbModule, AlertIncidentModule],
  providers: [
    JobRegistry,
    JobRunRepository,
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
  ) {}

  // DSN-1/RZ-87: job nhắc sự cố mỗi phút, đăng ký cùng registry.
  onModuleInit(): void {
    this.registry.register(this.incidentReminder);
  }
}
