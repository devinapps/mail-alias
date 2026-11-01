import { Inject, Injectable } from '@nestjs/common';
import { GmailSendAsClient } from '../../google/gmail.client';
import { confirmWithReadBack } from '../../google/read-back';
import { createSendAsWithRetry } from '../../google/send-as';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';

// DSN-1/RZ-25, DSN-1/RZ-27 bước `send_as`: đăng ký địa chỉ alias làm send-as trên hộp thư của hub (thử lại theo TK-07), done khi đọc lại thấy.
// createSendAsWithRetry không xử lý 409 khi chạy lại bước đã tạo sẵn, nên 409 đi theo `conflict`: nhận khi send-as đó đã có thật trên hub.
@Injectable()
export class SendAsStep implements ProvisioningStep {
  readonly name = 'send_as';

  constructor(@Inject(GmailSendAsClient) private readonly gmail: Pick<GmailSendAsClient, 'getSendAs' | 'createSendAs'>) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    const ref = { flow: ctx.flow, mailbox: ctx.hubAddress };
    try {
      await confirmWithReadBack(
        {
          name: this.name,
          write: () => createSendAsWithRetry(this.gmail, ref, { sendAsEmail: ctx.address }, { clock: ctx.clock }),
          read: async () => {
            await this.gmail.getSendAs(ref, ctx.address);
            return true;
          },
          conflict: {
            intendedHolder: ctx.hubAddress,
            lookupHolder: async () => {
              try {
                await this.gmail.getSendAs(ref, ctx.address);
                return ctx.hubAddress;
              } catch (error) {
                // 404: không có send-as nào giữ địa chỉ (409 do thứ khác), không tra ra bên giữ.
                if (error instanceof Error && 'status' in error && (error as { status: unknown }).status === 404) return undefined;
                throw error;
              }
            },
          },
        },
        firstCallAt,
        { clock: ctx.clock },
      );
      return { step: this.name, status: 'done', firstCallAt };
    } catch (error) {
      return { step: this.name, status: 'failed', firstCallAt, failure: toStepFailure(this.name, error) };
    }
  }
}
