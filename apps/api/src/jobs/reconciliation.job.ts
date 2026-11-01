import { Injectable } from '@nestjs/common';
import { ReconciliationService } from '../provisioning/reconciliation.service';
import type { JobContext, JobDefinition } from './job-registry';

// SPEC-2/R-14, SPEC-2/AC-110, DSN-1/RZ-35: đối soát hằng ngày lúc 02:00 giờ công ty (lịch có giờ cố định nên scheduler tính theo múi giờ công ty).
// Chạy bù lượt lỡ lúc khởi động (DEC-06): báo cáo đối soát chỉ đọc nên chạy muộn không gây hại. Lỗi Google thì job lỗi, không ghi job_run, lần khởi động sau chạy bù.
@Injectable()
export class ReconciliationJob implements JobDefinition {
  readonly name = 'reconciliation';
  readonly schedule = '0 2 * * *';
  readonly catchUp = true;

  constructor(private readonly service: ReconciliationService) {}

  async run({ logger }: JobContext): Promise<void> {
    const runId = await this.service.run('daily');
    logger.info({ runId }, 'Đã đối soát hằng ngày');
  }
}
