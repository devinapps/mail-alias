import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { ProvisioningStepRepository } from './provisioning-step.repository';
import { StepExecutor, type StepRunInput } from './step-executor';
import type { StepFailure } from './steps/group.step';
import { ProbeInboundStep } from './steps/probe-inbound.step';
import { ProbeOutboundStep } from './steps/probe-outbound.step';

export interface ReadyResult {
  ready: boolean;
  // Trạng thái account sau kiểm: setup_incomplete, enabled hoặc disabled.
  state: string;
  failedStep?: string;
  failure?: StepFailure;
}

// SPEC-2/R-07, DSN-1/RZ-28: chạy hai thư thử; chỉ khi cả hai done mới UPDATE state (X-01, X-17, X-21).
@Injectable()
export class ReadyService {
  private readonly executor: StepExecutor;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(ProvisioningStepRepository) steps: ProvisioningStepRepository,
    @Inject(ProbeInboundStep) inbound: ProbeInboundStep,
    @Inject(ProbeOutboundStep) outbound: ProbeOutboundStep,
  ) {
    // StepExecutor sắp theo STEP_ORDER không có probe_*: hai bước cùng chỉ số, sắp ổn định nên giữ thứ tự inbound rồi outbound.
    this.executor = new StepExecutor(steps, [inbound, outbound]);
  }

  async check(input: StepRunInput): Promise<ReadyResult> {
    const run = await this.executor.run(input);
    if (run.failedStep !== undefined) {
      // SPEC-2/X-10: chưa ready thì giữ setup incomplete, nêu tên bước lỗi.
      return { ready: false, state: await this.stateOf(input.accountId), failedStep: run.failedStep, ...(run.failure === undefined ? {} : { failure: run.failure }) };
    }
    // SPEC-2/X-01: enabled; SPEC-2/X-17 (migrated_disabled) và SPEC-2/X-21 (disabled_before_move): disabled. Chỉ đi từ setup_incomplete.
    const { rows } = await this.pool.query<{ state: string }>(
      `UPDATE account
          SET state = CASE WHEN migrated_disabled OR disabled_before_move THEN 'disabled'::account_state ELSE 'enabled'::account_state END
        WHERE id = $1 AND state = 'setup_incomplete'
        RETURNING state`,
      [input.accountId],
    );
    return { ready: true, state: rows[0]?.state ?? (await this.stateOf(input.accountId)) };
  }

  private async stateOf(accountId: string): Promise<string> {
    const { rows } = await this.pool.query<{ state: string }>('SELECT state FROM account WHERE id = $1', [accountId]);
    return rows[0]?.state ?? 'setup_incomplete';
  }
}
