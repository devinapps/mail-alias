import type { Pool } from 'pg';
import type { PasswordHasher } from '../auth/password-hasher';
import { AppError } from '../common/errors/error-codes';
import { withTransaction } from '../db/transaction';
import { GOOGLE_FLOW } from '../google/google-flow';
import { systemClock, type ReadBackClock } from '../google/read-back';
import { ACCOUNT_ADDRESS_EXISTS } from '../accounts/admin-login.service';
import type { ValidatedAliasInput } from '../accounts/ports';
import type { AddressLock } from './address-lock';
import type { DirectoryConflictChecker } from './directory-conflict.checker';
import type { HubRepository } from './hub.repository';
import type { ProvisioningStepRepository } from './provisioning-step.repository';
import type { ReadyService } from './ready.service';
import type { SlotReservationService } from './slot-reservation.service';
import type { StepExecutor } from './step-executor';

const UNIQUE_VIOLATION = '23505';

export interface AliasStepResult {
  step: string;
  status: string;
  error: string | null;
  first_call_at: Date | null;
}

// DSN-1/API-31, SPEC-2/F-01: 202 {account_id, state, steps[]}. `state` là trạng thái sau lần chạy này: enabled (hoặc disabled theo SPEC-2/X-17,
// X-21) khi mọi bước và hai thư thử đạt (SPEC-2/AC-12), còn không thì setup_incomplete và `steps` nêu bước lỗi.
export interface CreateAliasOutcome {
  account_id: string;
  state: string;
  steps: AliasStepResult[];
}

export interface AliasProvisioningDeps {
  pool: Pool;
  addressLock: AddressLock;
  conflicts: Pick<DirectoryConflictChecker, 'assertAddressFree'>;
  slots: Pick<SlotReservationService, 'reserve' | 'releaseOnCompletion'>;
  hubs: Pick<HubRepository, 'listAll'>;
  hasher: Pick<PasswordHasher, 'hash'>;
  stepRepository: Pick<ProvisioningStepRepository, 'list'>;
  executor: Pick<StepExecutor, 'run'>;
  ready: Pick<ReadyService, 'check'>;
  clock?: ReadBackClock;
}

// Tạo alias một thao tác (DSN-1/RZ-25): khóa theo địa chỉ, kiểm directory, giữ chỗ và INSERT account setup_incomplete trong cùng giao dịch, rồi bốn bước
// cấp phát, hai thư thử ready và nhả chỗ giữ. Đầu vào đã qua CreateAccountValidator (SPEC-2/R-02). Audit do @AuditAction của controller ghi (SPEC-2/R-23).
// Lớp này không dùng decorator DI: AccountsModule dựng nó bằng factory chỉ khi module Google và WorkspacePreparer có mặt, nên thiếu thì route trả 501.
export class AliasProvisioningService {
  private readonly clock: ReadBackClock;

  constructor(private readonly deps: AliasProvisioningDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  async createAlias(input: ValidatedAliasInput): Promise<CreateAliasOutcome> {
    // SPEC-2/R-04, DSN-1/RZ-25 bước 1: khóa theo địa chỉ bọc quanh cả giữ chỗ lẫn cấp phát; bận thì 409 PROCESSING và không chạy gì.
    return this.deps.addressLock.run(input.address, () => this.run(input));
  }

  private async run(input: ValidatedAliasInput): Promise<CreateAliasOutcome> {
    // SPEC-2/R-03: kiểm directory TRƯỚC khi ghi bất cứ gì; không truyền `resend` (ngoại lệ đó chỉ của lần gửi lại, TK-16).
    await this.deps.conflicts.assertAddressFree(GOOGLE_FLOW.hub, { address: input.address });
    const passwordHash = await this.deps.hasher.hash(input.password);
    // DSN-1/RZ-25 bước 2 và 3: đọc tải Google rồi giao dịch ngắn đếm chỗ; INSERT account setup_incomplete cùng giao dịch với chỗ giữ.
    const reservation = await this.reserve(input, passwordHash);
    const hub = (await this.deps.hubs.listAll()).find((row) => row.id === reservation.hubId);
    if (hub === undefined) throw new AppError('HUB_UNAVAILABLE', 409);

    // DSN-1/RZ-25 bước 4 và 5: bước cấp phát theo thứ tự, rồi hai thư thử; bước lỗi thì giữ setup_incomplete và chỗ giữ (SPEC-2/X-10).
    const base = { accountId: reservation.accountId, flow: GOOGLE_FLOW.hub, address: input.address, hubAddress: hub.address, clock: this.clock };
    const provisioned = await this.deps.executor.run(base);
    let state = 'setup_incomplete';
    if (provisioned.failedStep === undefined) {
      const ready = await this.deps.ready.check(base);
      state = ready.state;
      // SPEC-2/X-01: ready thì tải Google đã gồm alias, nhả chỗ `create`.
      if (ready.ready) await withTransaction(this.deps.pool, (tx) => this.deps.slots.releaseOnCompletion(tx, reservation.accountId));
    }
    const steps = (await this.deps.stepRepository.list(reservation.accountId)).map((row) => ({
      step: row.step,
      status: row.status,
      error: row.error_text,
      first_call_at: row.first_call_at,
    }));
    return { account_id: reservation.accountId, state, steps };
  }

  private async reserve(input: ValidatedAliasInput, passwordHash: string): Promise<{ hubId: string; accountId: string }> {
    try {
      return await this.deps.slots.reserve({
        address: input.address,
        hubId: input.hubId,
        createAccount: async (tx, hubId) => {
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
             VALUES ($1, $2, 'alias', 'setup_incomplete', $3, 1, false, $4) RETURNING id`,
            [input.address, input.displayName, passwordHash, hubId],
          );
          return rows[0]!.id;
        },
      });
    } catch (error) {
      // Địa chỉ đã có dòng account trong app (kể cả khi directory trống): cùng mã 409 với tạo login admin.
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === UNIQUE_VIOLATION) throw new AppError(ACCOUNT_ADDRESS_EXISTS, 409);
      throw error;
    }
  }
}
