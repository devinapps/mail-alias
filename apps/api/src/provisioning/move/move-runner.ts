import type { Pool } from 'pg';
import { AppError } from '../../common/errors/error-codes';
import { withTransaction } from '../../db/transaction';
import type { SessionRepository } from '../../auth/session.repository';
import type { DirectoryClient } from '../../google/directory.client';
import { GoogleNotFoundError } from '../../google/google-errors';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { confirmWithReadBack, retryWithBackoff, systemClock, type ReadBackClock } from '../../google/read-back';
import type { AdminJobRepository, ItemOutcome } from '../admin-job.repository';
import type { AddressLock } from '../address-lock';
import type { HubRow } from '../hub.repository';
import type { SlotReservationService } from '../slot-reservation.service';
import type { ProvisioningStep, ProvisioningStepContext, StepFailure, StepResult } from '../steps/group.step';
import { toStepFailure } from '../step-executor';
import type { CopyPort } from './copy.port';
import { copyWithRetry } from './copy-retry';
import { MoveFailureService } from './move-failure.service';
import type { AlertSender } from '../../alerts/alert-sender';

type Db = Pick<Pool, 'query'>;

// SPEC-2/R-19, PLAN-3 mục Notes: alias đang chuyển hub không gửi được thư. Dấu là chỗ giữ `move_source` hay `move_target` của alias;
// đường gửi mail (PLAN-4) chỉ cần gọi hàm này.
export async function isSendBlocked(db: Db, accountId: string): Promise<boolean> {
  const { rowCount } = await db.query("SELECT 1 FROM slot_reservation WHERE account_id = $1 AND kind IN ('move_source', 'move_target') LIMIT 1", [accountId]);
  return (rowCount ?? 0) > 0;
}

export interface MoveRunnerDeps {
  pool: Pool;
  addressLock: Pick<AddressLock, 'run'>;
  slots: Pick<SlotReservationService, 'reserveExisting' | 'holdMoveSource' | 'releaseMoveTarget' | 'releaseMoveSource' | 'demoteFailedMove'>;
  sessions: Pick<SessionRepository, 'revokeAll'>;
  directory: Pick<DirectoryClient, 'deleteGroup' | 'getGroup' | 'listMembers'>;
  // Bước `group` (DSN-1/RZ-26) và `send_as` của cấp phát, chạy với hub đích; hai thư thử của SPEC-2/R-07.
  group: ProvisioningStep;
  sendAs: ProvisioningStep;
  inbound: ProvisioningStep;
  outbound: ProvisioningStep;
  copy: CopyPort;
  jobs: Pick<AdminJobRepository, 'setItem' | 'finish'>;
  clock?: ReadBackClock;
  // PLAN-1/TK-29: cảnh báo vận hành khi thêm lại vào hub cũ cũng lỗi (SPEC-2/AC-122).
  alerts?: Pick<AlertSender, 'send'>;
}

interface AccountRow {
  id: string;
  address: string;
  state: string;
  hub_id: string | null;
  hub_address: string | null;
}

class ItemFailure extends Error {}

// SPEC-2/R-06, R-19, DSN-1/RZ-27, RZ-40: bước thêm địa chỉ vào hub đích của lần chuyển. Xung đột vì hub cũ chưa nhả địa chỉ thì thử lại lệnh thêm
// (vẫn tới hub đích) với back-off tới khi bước đọc lại thấy hub đích giữ địa chỉ, tối đa 10 phút từ lần gọi đầu; xung đột khác thất bại ngay.
// Chỉ bước này được thử lại; đường cấp phát alias mới không đi qua đây nên xung đột của nó thất bại ngay nêu bên giữ (SPEC-2/AC-155).
export async function addOnTargetHub(step: ProvisioningStep, ctx: ProvisioningStepContext, heldByOldHub: (failure: StepFailure) => Promise<boolean>): Promise<StepResult> {
  const onTarget = { ...ctx, firstCallAt: ctx.firstCallAt ?? ctx.clock.now() };
  let result: StepResult = await step.run(onTarget);
  let first = true;
  await retryWithBackoff(
    async () => {
      if (!first) result = await step.run(onTarget);
      first = false;
      return result.status === 'failed' && result.failure.kind === 'conflict' && (await heldByOldHub(result.failure));
    },
    onTarget.firstCallAt,
    { clock: ctx.clock },
  );
  return result;
}

// DSN-1/RZ-40: chuyển từng alias một, đường thành công. Lớp không dùng decorator DI, như AliasResendService: module dựng bằng factory.
export class MoveRunner {
  private readonly clock: ReadBackClock;
  private readonly failures: MoveFailureService;

  constructor(private readonly deps: MoveRunnerDeps) {
    this.clock = deps.clock ?? systemClock;
    this.failures = new MoveFailureService({ pool: deps.pool, slots: deps.slots, group: deps.group, jobs: deps.jobs, alerts: deps.alerts, clock: this.clock });
  }

  // Chạy cả job (202 trả trước, DSN-1/API-47); mỗi alias ghi kết quả của nó, job sang done khi hết.
  async run(jobId: string, accountIds: string[], target: HubRow): Promise<void> {
    try {
      // SPEC-2/R-19: từng alias một.
      for (const accountId of accountIds) {
        const outcome = await this.moveOne(jobId, accountId, target).catch((error: unknown) => ({ result: 'error' as const, error: describe(error) }));
        if (outcome !== undefined) await this.deps.jobs.setItem(this.deps.pool, jobId, accountId, outcome);
      }
    } finally {
      await this.deps.jobs.finish(jobId);
    }
  }

  private async find(accountId: string): Promise<AccountRow | undefined> {
    const { rows } = await this.deps.pool.query<AccountRow>(
      "SELECT a.id, a.address, a.state, a.hub_id, h.address AS hub_address FROM account a LEFT JOIN hub h ON h.id = a.hub_id WHERE a.id = $1 AND a.role = 'alias'",
      [accountId],
    );
    return rows[0];
  }

  // Trả undefined khi kết quả đã ghi cùng giao dịch nhả chỗ giữ.
  private async moveOne(jobId: string, accountId: string, target: HubRow): Promise<ItemOutcome | undefined> {
    const first = await this.find(accountId);
    if (first === undefined) return { result: 'error', error: 'NOT_FOUND' };
    // DSN-1/RZ-25 bước 1: khóa theo địa chỉ giữ suốt lần chuyển.
    return this.deps.addressLock.run(first.address, async () => {
      const account = await this.find(accountId);
      if (account === undefined) return { result: 'error', error: 'NOT_FOUND' };
      // SPEC-2/R-21, SPEC-2/AC-59: chạy lại, alias đã ở hub đích thì không đổi gì.
      if (account.hub_id === target.id && !(await isSendBlocked(this.deps.pool, account.id))) return { result: 'done' };
      if (account.state === 'cleanup_pending' || account.state === 'setup_incomplete') return { result: 'error', error: 'MOVE_ACCOUNT_NOT_MOVABLE' };
      return this.moveLocked(jobId, account as AccountRow & { hub_id: string; hub_address: string }, target);
    });
  }

  private async moveLocked(jobId: string, account: AccountRow & { hub_id: string; hub_address: string }, target: HubRow): Promise<ItemOutcome | undefined> {
    // SPEC-2/R-19, DSN-1/RZ-40: giữ chỗ move_target ở hub đích (RZ-25) trước khi đổi gì trên Google.
    await this.deps.slots.reserveExisting({ accountId: account.id, address: account.address, hubId: target.id, kind: 'move_target' });
    // SPEC-2/R-19: giữ chỗ ở hub cũ suốt lần chuyển; kết thúc mọi phiên (SPEC-1/R-10); từ đây alias không gửi được (isSendBlocked).
    await withTransaction(this.deps.pool, async (tx) => {
      await this.deps.slots.holdMoveSource(tx, account.hub_id, account.id);
      await this.deps.sessions.revokeAll(account.id, tx);
    });

    const flow = GOOGLE_FLOW.hub;
    const startedAt = this.clock.now();
    // SPEC-2/R-19, SPEC-2/AC-123: xóa địa chỉ ở hub cũ rồi mới thêm ở hub đích, không bao giờ tạo trước.
    await this.removeFromOldHub(account.address);
    const onTarget: ProvisioningStepContext = { flow, address: account.address, hubAddress: target.address, clock: this.clock };
    const added = await addOnTargetHub(this.deps.group, onTarget, (failure) => this.heldByOldHub(account.address, account.hub_address, failure));
    // SPEC-2/R-19, DSN-1/RZ-40: thêm ở hub đích lỗi thì thêm lại vào hub cũ (MoveFailureService ghi kết quả).
    if (added.status === 'failed') {
      await this.failures.handle({ jobId, account, targetAddress: target.address, failure: added.failure });
      return undefined;
    }
    // SPEC-2/N-02, DSN-1/RZ-40: downtime từ lệnh xóa tới khi đọc lại thấy hub đích giữ địa chỉ.
    const downtimeMs = Math.round(this.clock.now() - startedAt);
    await this.step(this.deps.sendAs, onTarget);

    // DSN-1/RZ-40: tài khoản trỏ hub đích và nhả move_target trong cùng giao dịch.
    await withTransaction(this.deps.pool, async (tx) => {
      await tx.query('UPDATE account SET hub_id = $2 WHERE id = $1', [account.id, target.id]);
      await this.deps.slots.releaseMoveTarget(tx, account.id);
    });

    // SPEC-2/R-19, SPEC-2/AC-71: chép mail, lịch, file sang hub đích trước khi tính là xong.
    // SPEC-2/R-19, SPEC-2/AC-152: chép lỗi thì tự thử lại; alias ở lại hub đích, không thêm lại vào hub cũ.
    const copied = await copyWithRetry(
      this.deps.copy,
      { accountId: account.id, address: account.address, fromHubAddress: account.hub_address, toHubAddress: target.address },
      this.clock,
    );
    // SPEC-2/R-19, R-07, SPEC-2/AC-57: hai thư thử trên hub đích; lỗi thì chưa tính đã chuyển và vẫn chặn gửi (giữ move_source).
    await this.step(this.deps.inbound, onTarget);
    await this.step(this.deps.outbound, onTarget);

    // DSN-1/RZ-40, RZ-25 bước 5: nhả move_source trong giao dịch ghi kết quả cuối của alias.
    await withTransaction(this.deps.pool, async (tx) => {
      await this.deps.slots.releaseMoveSource(tx, account.id);
      await this.deps.jobs.setItem(tx, jobId, account.id, { result: 'done', downtimeMs, uncopied: copied.uncopied });
    });
    // SPEC-2/R-19, SPEC-2/AC-152: còn phần chưa chép thì cảnh báo vận hành liệt kê từng phần, như kết quả của alias.
    if (copied.uncopied.length > 0) {
      await this.deps.alerts?.send({ subject: `Chuyển hub: ${account.address} còn phần chưa chép`, text: `${account.address} sang ${target.address}, chưa chép: ${copied.uncopied.join(', ')}` });
    }
    return undefined;
  }

  // Xóa group của địa chỉ (hub cũ là thành viên duy nhất); xong khi đọc lại không còn group. 404 khi xóa: đã xóa ở lần chạy trước.
  private async removeFromOldHub(address: string): Promise<void> {
    const flow = GOOGLE_FLOW.hub;
    try {
      await confirmWithReadBack(
        {
          name: 'remove_old_hub',
          write: async () => {
            try {
              await this.deps.directory.deleteGroup(flow, address);
            } catch (error) {
              if (!(error instanceof GoogleNotFoundError)) throw error;
            }
          },
          read: async () => {
            try {
              await this.deps.directory.getGroup(flow, address);
              return false;
            } catch (error) {
              if (error instanceof GoogleNotFoundError) return true;
              throw error;
            }
          },
        },
        this.clock.now(),
        { clock: this.clock },
      );
    } catch (error) {
      throw new ItemFailure(toStepFailure('remove_old_hub', error).message);
    }
  }

  // Bên giữ sau xung đột là hub cũ: không tra ra bên giữ (group vừa xóa ở hub cũ, Google chưa nhả địa chỉ), hoặc group của địa chỉ còn có hub cũ là thành viên.
  private async heldByOldHub(address: string, oldHubAddress: string, failure: StepFailure): Promise<boolean> {
    if (failure.holder === undefined) return true;
    if (failure.holder !== 'group') return false;
    try {
      const members = await this.deps.directory.listMembers(GOOGLE_FLOW.hub, address);
      return members.some((member) => member.email.trim().toLowerCase() === oldHubAddress.trim().toLowerCase());
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return true;
      throw error;
    }
  }

  private async step(step: ProvisioningStep, ctx: ProvisioningStepContext): Promise<void> {
    const result = await step.run(ctx);
    if (result.status === 'failed') throw new ItemFailure(result.failure.message);
  }
}

function describe(error: unknown): string {
  if (error instanceof ItemFailure) return error.message;
  if (error instanceof AppError) return error.code;
  return 'INTERNAL_ERROR';
}
