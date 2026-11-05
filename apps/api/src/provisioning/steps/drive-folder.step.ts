import { Inject, Injectable } from '@nestjs/common';
import { confirmWithReadBack } from '../../google/read-back';
import { toStepFailure, type NotedResult } from '../step-executor';
import { DEFERRED_NOTE, WORKSPACE_PREPARER, type WorkspacePreparer } from '../workspace-preparer.port';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';

// DSN-1/RZ-25 bước `drive_folder`: như `calendar`, qua cổng WorkspacePreparer.
@Injectable()
export class DriveFolderStep implements ProvisioningStep {
  readonly name = 'drive_folder' as const;

  constructor(@Inject(WORKSPACE_PREPARER) private readonly preparer: WorkspacePreparer) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    const target = { address: ctx.address, hubAddress: ctx.hubAddress };
    try {
      await confirmWithReadBack(
        { name: this.name, write: () => this.preparer.ensureDriveFolder(ctx.flow, target), read: () => this.preparer.hasDriveFolder(ctx.flow, target) },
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
