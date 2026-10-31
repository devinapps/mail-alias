import { Inject, Injectable } from '@nestjs/common';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { SyncService } from './sync.service';
import { WatchService } from './watch.service';

// DSN-1/RSK-02, DSN-1/CMP-07: đồng bộ bù định kỳ theo historyId cho mọi hub đang bật, rồi đăng ký hoặc gia hạn users.watch.
// Chu kỳ 5 phút là lựa chọn của người làm (spec chỉ nói "định kỳ"). Trường giờ là `*` nên scheduler tính theo UTC.
// Chạy bù lúc khởi động: lượt lỡ lúc worker tắt là đúng lúc push có thể đã mất.
@Injectable()
export class MailSyncJob implements JobDefinition {
  readonly name = 'mail-sync';
  readonly schedule = '*/5 * * * *';
  readonly catchUp = true;

  constructor(
    @Inject(SyncService) private readonly sync: SyncService,
    @Inject(WatchService) private readonly watch: WatchService,
  ) {}

  // Mỗi hub xử lý riêng: hub lỗi chỉ được log, các hub khác vẫn chạy. Còn hub lỗi thì cuối cùng job ném lỗi (không ghi job_run, nên
  // chạy bù lúc khởi động còn thấy mốc này chưa xong). Log chỉ mang id hub, không mang địa chỉ.
  async run({ logger }: JobContext): Promise<void> {
    let failed = 0;
    for (const hub of await this.sync.enabledHubs()) {
      try {
        const outcome = await this.sync.syncHub(hub);
        const watch = await this.watch.renewIfDue(hub);
        logger.info({ hubId: hub.id, outcome, watch }, 'Đã đồng bộ hub');
      } catch (error) {
        failed += 1;
        logger.error({ hubId: hub.id, err: error }, 'Đồng bộ hub lỗi');
      }
    }
    if (failed > 0) throw new Error(`mail-sync: ${failed} hub lỗi`);
  }
}
