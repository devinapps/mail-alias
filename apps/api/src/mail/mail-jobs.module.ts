import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { DbModule, PG_POOL } from '../db/db.module';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { PurgeJob } from './purge.job';

// DSN-1/CMP-13, PLAN-4/TK-61: đăng ký job mail-purge (PurgeJob, PLAN-4/TK-29) vào JobRegistry của worker khi khởi tạo, theo mẫu DailyJobsModule.
@Module({
  imports: [DbModule, JobsModule],
  providers: [{ provide: PurgeJob, inject: [PG_POOL], useFactory: (pool: Pool) => new PurgeJob(pool) }],
})
export class MailJobsModule implements OnModuleInit {
  constructor(
    @Inject(JobRegistry) private readonly registry: JobRegistry,
    @Inject(PurgeJob) private readonly purge: PurgeJob,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.purge);
  }
}
