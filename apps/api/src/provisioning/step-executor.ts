import { Inject, Injectable } from '@nestjs/common';
import type { GoogleFlow } from '../google/google-flow';
import { ConflictHolderError, ReadBackTimeoutError, googleErrorInfo, type ReadBackClock } from '../google/read-back';
import { ProvisioningStepRepository, type StepName } from './provisioning-step.repository';
import type { ProvisioningStep, StepFailure, StepResult } from './steps/group.step';

// DSN-1/RZ-25 bước 4: chạy provisioning_step còn thiếu theo thứ tự group, send_as, calendar, drive_folder (probe là việc của TK-14).
export const PROVISIONING_STEPS = Symbol('PROVISIONING_STEPS');
export const STEP_ORDER: readonly StepName[] = ['group', 'send_as', 'calendar', 'drive_folder'];

// PLAN-3/TK-54: kết quả done có thể mang `note` (ghi vào error_text của dòng bước); StepResult của group.step.ts nằm ngoài Files nên mở rộng ở đây.
export type NotedResult = StepResult & { note?: string };

export interface StepRunInput {
  accountId: string;
  flow: GoogleFlow;
  address: string;
  hubAddress: string;
  clock: ReadBackClock;
}

export interface StepRunResult {
  // Bước đầu tiên thất bại (các bước sau không chạy); thiếu khi mọi bước đã done.
  failedStep?: string;
  failure?: StepFailure;
}

// Chuyển lỗi của một bước thành StepFailure nêu tên bước; lỗi không lường trước (lỗi lập trình) vẫn ném.
export function toStepFailure(step: string, error: unknown): StepFailure {
  if (error instanceof ReadBackTimeoutError) return { kind: 'timeout', message: error.message };
  if (error instanceof ConflictHolderError) return { kind: 'conflict', message: error.message, ...(error.holder === undefined ? {} : { holder: error.holder }) };
  const info = googleErrorInfo(error);
  if (info === undefined) throw error;
  return { kind: 'google_error', message: `Bước "${step}" gặp lỗi Google ${info.status} (${info.reason})`, googleStatus: info.status, googleReason: info.reason };
}

@Injectable()
export class StepExecutor {
  private readonly ordered: ProvisioningStep[];

  constructor(
    @Inject(ProvisioningStepRepository) private readonly steps: ProvisioningStepRepository,
    @Inject(PROVISIONING_STEPS) steps_: ProvisioningStep[],
  ) {
    this.ordered = [...steps_].sort((a, b) => STEP_ORDER.indexOf(a.name as StepName) - STEP_ORDER.indexOf(b.name as StepName));
  }

  // SPEC-2/R-04: chỉ chạy bước chưa done; dừng ở bước đầu tiên thất bại và nêu tên bước đó.
  async run(input: StepRunInput): Promise<StepRunResult> {
    const done = new Set((await this.steps.list(input.accountId)).filter((row) => row.status === 'done').map((row) => row.step));
    for (const step of this.ordered) {
      const name = step.name as StepName;
      if (done.has(name)) continue;
      const firstCallAt = await this.steps.begin(input.accountId, name, input.clock.now());
      const result = await step.run({ flow: input.flow, address: input.address, hubAddress: input.hubAddress, clock: input.clock, firstCallAt });
      if (result.status === 'done') {
        await this.steps.finish(input.accountId, name, { status: 'done', note: (result as NotedResult).note }, input.clock.now());
        continue;
      }
      await this.steps.finish(input.accountId, name, { status: 'failed', error: result.failure.message }, input.clock.now());
      return { failedStep: name, failure: result.failure };
    }
    return {};
  }
}
