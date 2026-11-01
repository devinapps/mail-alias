import { Inject, Injectable } from '@nestjs/common';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { confirmWithReadBack } from '../../google/read-back';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';
import { PROBE_MAILBOX, bareMessageId, buildProbeMail, type ProbeMailClient } from './probe-inbound.step';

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
    try {
      await confirmWithReadBack(
        {
          name: this.name,
          write: () => this.gmail.sendMessage({ flow: ctx.flow, mailbox: ctx.hubAddress }, mail.raw),
          read: async () => {
            const page = await this.gmail.listMessages(probeRef, { labelIds: ['INBOX'], q: `rfc822msgid:${bareMessageId(mail.messageId)}` });
            for (const ref of page.messages) {
              const found = await this.gmail.getMessageMetadata(probeRef, ref.id, ['Message-ID', 'From']);
              const headers = found.payload?.headers ?? [];
              const value = (name: string) => headers.find((item) => item.name.toLowerCase() === name)?.value;
              const id = value('message-id');
              if (id === undefined || bareMessageId(id.trim()) !== bareMessageId(mail.messageId)) continue;
              if (addressOf(value('from') ?? '') !== ctx.address.toLowerCase()) throw new ProbeFromMismatchError(this.name);
              return true;
            }
            return false;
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
