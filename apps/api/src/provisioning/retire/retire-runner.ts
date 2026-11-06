import { withTransaction } from '../../db/transaction';
import { MoveRunner, type MoveRunnerDeps } from '../move/move-runner';
import type { RetireAssignment } from './retire-plan.service';

// DSN-1/API-45, RZ-42: retire hub, chuyển từng alias bằng bộ chạy của lần chuyển hub (RZ-40). Lớp không dùng decorator DI: module dựng bằng factory.
export class RetireRunner {
  private readonly mover: MoveRunner;

  constructor(private readonly deps: MoveRunnerDeps) {
    // Job retire kết thúc một lần sau mọi alias, nên MoveRunner ghi kết quả từng alias nhưng không đóng job.
    this.mover = new MoveRunner({ ...deps, jobs: { setItem: (db, jobId, accountId, outcome) => deps.jobs.setItem(db, jobId, accountId, outcome), finish: async () => {} } });
  }

  // SPEC-2/R-21, DSN-1/RZ-42: đặt cờ retiring trong giao dịch bắt đầu; từ đây hub không nhận alias mới (SPEC-2/R-11).
  async begin(hubId: string): Promise<void> {
    await withTransaction(this.deps.pool, async (tx) => {
      await tx.query('UPDATE hub SET retiring = true WHERE id = $1', [hubId]);
    });
  }

  async run(jobId: string, hubId: string, assignments: RetireAssignment[]): Promise<void> {
    try {
      for (const item of assignments) await this.mover.run(jobId, [item.account_id], item.target);
      // SPEC-2/X-09: hết alias thì hub disabled.
      await this.deps.pool.query("UPDATE hub SET state = 'disabled', retiring = false WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM account WHERE hub_id = $1)", [hubId]);
    } finally {
      await this.deps.jobs.finish(jobId);
    }
  }
}
