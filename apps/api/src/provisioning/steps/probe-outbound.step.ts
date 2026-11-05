import { Inject, Injectable } from '@nestjs/common';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { confirmWithReadBack } from '../../google/read-back';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';
import { PROBE_MAILBOX, buildProbeMail, findProbe, sendProbe, type ProbeMailClient } from './probe-inbound.step';

export const PROBE_OUTBOUND_STEP_NAME = 'probe_outbound';

// Thư thử tới hộp thư kiểm tra nhưng From không phải alias (Gmail đã đổi thành địa chỉ hub vì chưa có send-as): lỗi dứt khoát, không đọc lại thêm.
class ProbeFromMismatchError extends Error {
  constructor(step: string) {
    super(`Bước "${step}": thư thử tới hộp thư kiểm tra nhưng From không phải địa chỉ alias`);
    this.name = 'ProbeFromMismatchError';
  }
}

// "Tên <địa chỉ>" hoặc địa chỉ trần, hạ chữ thường.
const addressOf = (from: string): string => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

// SPEC-2/R-07, DSN-1/RZ-28 bước `probe_outbound`: hub gửi một thư với From là alias tới hộp thư kiểm tra; đọc ở hộp thư kiểm tra (mạo danh theo
// luồng probe, SPEC-2/R-15) với đúng Message-ID rồi kiểm From là alias, không phải hub; mỗi bước chịu 10 phút (SPEC-2/R-06).
@Injectable()
export class ProbeOutboundStep implements ProvisioningStep {
  readonly name = PROBE_OUTBOUND_STEP_NAME;

  constructor(
    @Inject(GmailMailClient) private readonly gmail: ProbeMailClient,
    @Inject(PROBE_MAILBOX) private readonly probeMailbox: string,
  ) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    const probeRef = { flow: GOOGLE_FLOW.probe, mailbox: this.probeMailbox };
    const mail = buildProbeMail({ from: ctx.address, to: this.probeMailbox, subject: 'Kiem tra thu di', domainOf: ctx.address });
    const sentIds: string[] = [];
    try {
      await confirmWithReadBack(
        {
          name: this.name,
          write: async () => {
            sentIds.push(await sendProbe(this.gmail, { flow: ctx.flow, mailbox: ctx.hubAddress }, mail));
          },
          read: async () => {
            const headers = await findProbe(this.gmail, probeRef, sentIds, ['From']);
            if (headers === undefined) return false;
            const from = headers.find((item) => item.name.toLowerCase() === 'from')?.value ?? '';
            if (addressOf(from) !== ctx.address.toLowerCase()) throw new ProbeFromMismatchError(this.name);
            return true;
          },
        },
        firstCallAt,
        { clock: ctx.clock },
      );
      return { step: this.name, status: 'done', firstCallAt };
    } catch (error) {
      if (error instanceof ProbeFromMismatchError) {
        // StepFailureKind chưa có loại riêng cho From sai (group.step.ts ngoài Files của TK-14): dùng `conflict` kèm chữ nêu rõ.
        return { step: this.name, status: 'failed', firstCallAt, failure: { kind: 'conflict', message: error.message } };
      }
      return { step: this.name, status: 'failed', firstCallAt, failure: toStepFailure(this.name, error) };
    }
  }
}
