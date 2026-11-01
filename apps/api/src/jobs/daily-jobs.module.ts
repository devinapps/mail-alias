import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertSender } from '../alerts/alert-sender';
import { createLogger } from '../common/logging/logger';
import { DbModule, PG_POOL } from '../db/db.module';
import { DelegationHealthModule } from '../health/health.module';
import { ReconciliationModule } from '../provisioning/reconciliation.controller';
import { DelegationHealthJob } from './delegation-health.job';
import { JobRegistry } from './job-registry';
import { JobsModule } from './jobs.module';
import { ReconciliationJob } from './reconciliation.job';
import { SlotReservationSweepJob } from './slot-reservation-sweep.job';

// DSN-1/CMP-13, PLAN-3/TK-53: đăng ký ba job của PLAN-3 vào JobRegistry của worker khi khởi tạo (trước JobScheduler.start): quét chỗ giữ mồ côi mỗi 10 phút
// (RZ-25), đối soát và health check delegation lúc 02:00 giờ công ty, hai job sau chạy bù lúc khởi động (SPEC-2/AC-110). Google do module toàn cục của
// WorkerModule cấp; AlertSender do AlertIncidentModule (toàn cục) cấp và có thể là undefined (chỉ ghi log).
@Module({
  imports: [DbModule, JobsModule, ReconciliationModule, DelegationHealthModule],
  providers: [
    ReconciliationJob,
    DelegationHealthJob,
    {
      provide: SlotReservationSweepJob,
      inject: [PG_POOL, { token: AlertSender, optional: true }],
      useFactory: (pool: Pool, sender?: AlertSender) => new SlotReservationSweepJob(pool, createLogger().child({ component: 'slot-reservation-sweep' }), sender),
    },
  ],
})
export class DailyJobsModule implements OnModuleInit {
  constructor(
    @Inject(JobRegistry) private readonly registry: JobRegistry,
    @Inject(SlotReservationSweepJob) private readonly sweep: SlotReservationSweepJob,
    @Inject(ReconciliationJob) private readonly reconciliation: ReconciliationJob,
    @Inject(DelegationHealthJob) private readonly delegationHealth: DelegationHealthJob,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.sweep);
    this.registry.register(this.reconciliation);
    this.registry.register(this.delegationHealth);
  }
}
