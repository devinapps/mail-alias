import { Module } from '@nestjs/common';
import { ConfigModule, CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { DbModule } from '../db/db.module';
import { JobRegistry, JobScheduler } from './job-registry';
import { JobRunRepository } from './job-run.repository';

// DSN-1/CMP-13: module của tiến trình worker (apps/api/src/worker.ts), không thuộc AppModule. Module của từng job đăng ký
// job của mình vào JobRegistry khi khởi tạo (onModuleInit), trước khi worker gọi JobScheduler.start().
@Module({
  imports: [ConfigModule, DbModule],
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
export class JobsModule {}
