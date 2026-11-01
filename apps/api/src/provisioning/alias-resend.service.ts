import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { withTransaction } from '../db/transaction';
import { GOOGLE_FLOW } from '../google/google-flow';
import { systemClock, type ReadBackClock } from '../google/read-back';
import type { AddressLock } from './address-lock';
import type { AliasStepResult } from './alias-provisioning.service';
import type { DirectoryConflictChecker } from './directory-conflict.checker';
import type { HubRepository } from './hub.repository';
import type { ProvisioningStepRepository } from './provisioning-step.repository';
import type { ReadyService } from './ready.service';
import type { SlotReservationService } from './slot-reservation.service';
import type { StepExecutor } from './step-executor';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã 409 do người làm đặt (DSN-1/API-33 chỉ nêu SPEC-2/R-04): alias không ở setup incomplete, và yêu cầu đổi hub khi gửi lại.
export const ACCOUNT_NOT_SETUP_INCOMPLETE = 'ACCOUNT_NOT_SETUP_INCOMPLETE';
export const RESEND_HUB_CHANGE_REFUSED = 'RESEND_HUB_CHANGE_REFUSED';

// DSN-1/API-33: 202 {steps[]}; thêm account_id và state (trạng thái thật sau lần chạy) như DSN-1/API-31.
export interface ResendAliasOutcome {
  account_id: string;
  state: string;
  steps: AliasStepResult[];
}

export interface AliasResendDeps {
  pool: Pool;
  addressLock: AddressLock;
  conflicts: Pick<DirectoryConflictChecker, 'assertAddressFree'>;
  slots: Pick<SlotReservationService, 'reserveExisting' | 'releaseOnCompletion'>;
  hubs: Pick<HubRepository, 'listAll'>;
  stepRepository: Pick<ProvisioningStepRepository, 'list'>;
  executor: Pick<StepExecutor, 'run'>;
  ready: Pick<ReadyService, 'check'>;
  clock?: ReadBackClock;
}

interface AccountRow {
  id: string;
  address: string;
  role: string;
  state: string;
  hub_id: string | null;
}

// Gửi lại cấp phát (SPEC-2/R-04, DSN-1/RZ-25): chỉ từ setup incomplete, chỉ với hub account đang trỏ tới, chỉ chạy bước còn thiếu rồi hai thư thử.
// Dùng cho cả alias dừng giữa chừng lúc tạo lẫn alias sang setup incomplete sau lần chuyển lỗi (SPEC-2/X-19, X-20): hub luôn là hub_id hiện tại của account.
// Lớp này không dùng decorator DI, như AliasProvisioningService: module dựng bằng factory khi có đủ client Google.
export class AliasResendService {
  private readonly clock: ReadBackClock;

  constructor(private readonly deps: AliasResendDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  // `requestedHubId`: hub admin nêu (nếu có); khác hub hiện tại thì từ chối trước mọi lời gọi Google (SPEC-2/R-04).
  async resend(accountId: string, requestedHubId?: string): Promise<ResendAliasOutcome> {
    const account = await this.find(accountId);
    // SPEC-2/R-04: khóa theo địa chỉ, bận thì 409 PROCESSING.
    return this.deps.addressLock.run(account.address, () => this.run(account.id, requestedHubId));
  }

  private async find(accountId: string): Promise<AccountRow> {
    if (!UUID.test(accountId)) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const { rows } = await this.deps.pool.query<AccountRow>('SELECT id, address, role, state, hub_id FROM account WHERE id = $1', [accountId]);
    const account = rows[0];
    // Chỉ alias mới có cấp phát để gửi lại; login admin không có hub.
    if (account === undefined || account.role !== 'alias' || account.hub_id === null) throw new AppError(ErrorCode.NOT_FOUND, 404);
    return account;
  }

  private async run(accountId: string, requestedHubId: string | undefined): Promise<ResendAliasOutcome> {
    // Đọc lại dưới khóa: trạng thái có thể đổi trong lúc chờ khóa.
    const account = await this.find(accountId);
    if (account.state !== 'setup_incomplete') throw new AppError(ACCOUNT_NOT_SETUP_INCOMPLETE, 409, { expectedState: 'setup_incomplete' });
    // SPEC-2/R-04, SPEC-2/AC-101: đổi hub bị từ chối, chưa có lệnh nào tới Google.
    if (requestedHubId !== undefined && requestedHubId !== account.hub_id) throw new AppError(RESEND_HUB_CHANGE_REFUSED, 409);
    const hubId = account.hub_id!;
    const hub = (await this.deps.hubs.listAll()).find((row) => row.id === hubId);
    if (hub === undefined) throw new AppError('HUB_UNAVAILABLE', 409);

    // SPEC-2/R-03, SPEC-2/AC-13: ngoại lệ gửi lại: group mang đúng địa chỉ alias mà hub đã là thành viên không bị coi là xung đột.
    await this.deps.conflicts.assertAddressFree(GOOGLE_FLOW.hub, { address: account.address, resend: { hubAddress: hub.address } });
    // DSN-1/RZ-25 bước 3 (gửi lại): chỗ của chính account không tính; gửi lại hai lần vẫn một dòng `create`.
    await this.deps.slots.reserveExisting({ accountId: account.id, address: account.address, hubId, kind: 'create' });

    // SPEC-2/R-04: chỉ bước chưa done chạy (StepExecutor bỏ bước done); đạt cả thì hai thư thử rồi mới đổi trạng thái.
    const base = { accountId: account.id, flow: GOOGLE_FLOW.hub, address: account.address, hubAddress: hub.address, clock: this.clock };
    const provisioned = await this.deps.executor.run(base);
    let state = 'setup_incomplete';
    if (provisioned.failedStep === undefined) {
      const ready = await this.deps.ready.check(base);
      state = ready.state;
      // SPEC-2/X-01, X-17, X-21: ready thì tải Google đã gồm alias, nhả chỗ giữ (ReadyService đặt enabled hoặc disabled theo cờ).
      if (ready.ready) await withTransaction(this.deps.pool, (tx) => this.deps.slots.releaseOnCompletion(tx, account.id));
    }
    const steps = (await this.deps.stepRepository.list(account.id)).map((row) => ({
      step: row.step,
      status: row.status,
      error: row.error_text,
      first_call_at: row.first_call_at,
    }));
    return { account_id: account.id, state, steps };
  }
}
