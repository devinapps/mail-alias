import type { Pool } from 'pg';
import type { AlertSender } from '../../alerts/alert-sender';
import { withTransaction } from '../../db/transaction';
import { GOOGLE_FLOW } from '../../google/google-flow';
import type { AdminJobRepository } from '../admin-job.repository';
import type { SlotReservationService } from '../slot-reservation.service';
import type { ProvisioningStep, StepFailure } from '../steps/group.step';
import type { ReadBackClock } from '../../google/read-back';

export interface MoveFailureDeps {
  pool: Pool;
  slots: Pick<SlotReservationService, 'releaseMoveTarget' | 'releaseMoveSource' | 'demoteFailedMove'>;
  group: ProvisioningStep;
  jobs: Pick<AdminJobRepository, 'setItem'>;
  // PLAN-1/TK-29: không gửi được cảnh báo thì chỉ ghi log (AlertSender không ném).
  alerts?: Pick<AlertSender, 'send'>;
  clock: ReadBackClock;
}

export interface FailedMove {
  jobId: string;
  account: { id: string; address: string; state: string; hub_address: string };
  targetAddress: string;
  failure: StepFailure;
}

// SPEC-2/R-19, DSN-1/RZ-40: bước thêm vào hub đích lỗi (đã hết thử lại). Tài khoản chưa từng đổi hub_id nên vẫn trỏ hub cũ.
export class MoveFailureService {
  constructor(private readonly deps: MoveFailureDeps) {}

  async handle({ jobId, account, targetAddress, failure }: FailedMove): Promise<void> {
    const targetError = `Thêm vào ${targetAddress}: ${failure.message}`;
    // SPEC-2/R-19, SPEC-2/AC-121: thêm lại địa chỉ vào hub cũ.
    const readded = await this.deps.group.run({ flow: GOOGLE_FLOW.hub, address: account.address, hubAddress: account.hub_address, clock: this.deps.clock });
    if (readded.status === 'done') {
      // SPEC-2/AC-121, AC-134: alias dùng như trước; nhả cả hai chỗ giữ của lần chuyển trong giao dịch ghi kết quả.
      await withTransaction(this.deps.pool, async (tx) => {
        await this.deps.slots.releaseMoveTarget(tx, account.id);
        await this.deps.slots.releaseMoveSource(tx, account.id);
        await this.deps.jobs.setItem(tx, jobId, account.id, { result: 'error', error: targetError });
      });
      return;
    }

    const error = `${targetError}; Thêm lại vào ${account.hub_address}: ${readded.failure.message}`;
    // SPEC-2/X-19, X-20, DF-11: setup incomplete, nhả chỗ hub đích, move_source thành create; alias disabled thì đặt disabled_before_move.
    await withTransaction(this.deps.pool, async (tx) => {
      await tx.query(
        "UPDATE account SET state = 'setup_incomplete', disabled_before_move = (disabled_before_move OR state = 'disabled') WHERE id = $1 AND state IN ('enabled', 'disabled')",
        [account.id],
      );
      await this.deps.slots.demoteFailedMove(tx, account.id);
      await this.deps.jobs.setItem(tx, jobId, account.id, { result: 'error', error });
    });
    // SPEC-2/AC-122, AC-138: cảnh báo vận hành.
    await this.deps.alerts?.send({ subject: `Chuyển hub lỗi: ${account.address} ở setup incomplete`, text: `${account.address}: ${error}` });
  }
}
