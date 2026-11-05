import { Inject, Injectable } from '@nestjs/common';
import { confirmWithReadBack } from '../../google/read-back';
import { toStepFailure, type NotedResult } from '../step-executor';
import { DEFERRED_NOTE, WORKSPACE_PREPARER, type WorkspacePreparer } from '../workspace-preparer.port';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';

// DSN-1/RZ-25 bước `calendar`: qua cổng WorkspacePreparer, chỉ done khi đọc lại thấy (SPEC-2/R-06, 10 phút từ first_call_at).
@Injectable()
export class CalendarStep implements ProvisioningStep {
  readonly name = 'calendar' as const;

  constructor(@Inject(WORKSPACE_PREPARER) private readonly preparer: WorkspacePreparer) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    const target = { address: ctx.address, hubAddress: ctx.hubAddress };
    try {
      await confirmWithReadBack(
        { name: this.name, write: () => this.preparer.ensureCalendar(ctx.flow, target), read: () => this.preparer.hasCalendar(ctx.flow, target) },
        firstCallAt,
        { clock: ctx.clock },
      );
      const done: NotedResult = { step: this.name, status: 'done', firstCallAt, ...(this.preparer.deferredSteps?.has(this.name) === true ? { note: DEFERRED_NOTE } : {}) };
      return done;
    } catch (error) {
      return { step: this.name, status: 'failed', firstCallAt, failure: toStepFailure(this.name, error) };
    }
  }
}
