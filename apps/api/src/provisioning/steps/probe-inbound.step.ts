import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import type { GmailMailboxRef } from '../../google/gmail-mail.types';
import { confirmWithReadBack } from '../../google/read-back';
import { toStepFailure } from '../step-executor';
import type { ProvisioningStep, ProvisioningStepContext, StepResult } from './group.step';

// Hộp thư kiểm tra (SPEC-2/R-07) đặt trong cấu hình môi trường; do module chủ cấp qua DI.
export const PROBE_MAILBOX = Symbol('PROBE_MAILBOX');

export type ProbeMailClient = Pick<GmailMailClient, 'sendMessage' | 'listMessages' | 'getMessageMetadata'>;

export interface ProbeMail {
  raw: string;
  // Dạng đầy đủ có dấu ngoặc nhọn, như trong header.
  messageId: string;
}

// Thư thử RFC 5322 tối giản; Message-ID riêng mỗi lần gửi để khớp thư đã nhận. Phần miền của Message-ID lấy từ `domainOf`.
export function buildProbeMail(input: { from: string; to: string; subject: string; domainOf: string }): ProbeMail {
  const messageId = `<probe-${randomUUID()}@${input.domainOf.slice(input.domainOf.lastIndexOf('@') + 1)}>`;
  const lines = [
    `From: ${input.from}`,
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    `Message-ID: ${messageId}`,
    'Content-Type: text/plain; charset=UTF-8',
  ];
  return { raw: `${lines.join('\r\n')}\r\n\r\nThu thu kiem tra ready`, messageId };
}

export const bareMessageId = (messageId: string): string => messageId.replace(/^<(.*)>$/s, '$1');

// SPEC-2/R-07: Gmail đặt Message-ID riêng cho thư gửi qua API (bỏ Message-ID trong thư), nên khóa để tìm thư thử là Message-ID đọc lại
// từ bản đã gửi trong hộp thư người gửi; thiếu header thì dùng Message-ID của thư.
export async function sendProbe(gmail: ProbeMailClient, sender: GmailMailboxRef, mail: ProbeMail): Promise<string> {
  const sent = await gmail.sendMessage(sender, mail.raw);
  const copy = await gmail.getMessageMetadata(sender, sent.id, ['Message-ID']);
  const header = copy.payload?.headers?.find((item) => item.name.toLowerCase() === 'message-id')?.value;
  return bareMessageId((header ?? mail.messageId).trim());
}

// Tìm trong INBOX của hộp thư nhận một thư có Message-ID thuộc danh sách đã gửi; trả headers của thư tìm thấy.
export async function findProbe(
  gmail: ProbeMailClient,
  recipient: GmailMailboxRef,
  messageIds: readonly string[],
  headers: string[],
): Promise<{ name: string; value: string }[] | undefined> {
  for (const messageId of messageIds) {
    const page = await gmail.listMessages(recipient, { labelIds: ['INBOX'], q: `rfc822msgid:${messageId}` });
    for (const ref of page.messages) {
      const found = await gmail.getMessageMetadata(recipient, ref.id, ['Message-ID', ...headers]);
      const list = found.payload?.headers ?? [];
      const header = list.find((item) => item.name.toLowerCase() === 'message-id')?.value;
      if (header !== undefined && bareMessageId(header.trim()) === messageId) return list;
    }
  }
  return undefined;
}

// SPEC-2/R-07: địa chỉ vừa tạo có thể chưa nhận thư (thư thử bị trả về); chưa thấy thư sau khoảng này thì gửi lại, vẫn trong 10 phút của R-06.
export const PROBE_RESEND_MS = 120_000;

export const PROBE_INBOUND_STEP_NAME = 'probe_inbound';

// SPEC-2/R-07, DSN-1/RZ-28 bước `probe_inbound`: hộp thư kiểm tra gửi một thư tới alias, rồi đọc trên hộp thư hub (mạo danh hub) tới khi thấy
// thư trong INBOX với đúng Message-ID, trong 10 phút tính từ lần gọi đầu của bước (SPEC-2/R-06).
@Injectable()
export class ProbeInboundStep implements ProvisioningStep {
  readonly name = PROBE_INBOUND_STEP_NAME;

  constructor(
    @Inject(GmailMailClient) private readonly gmail: ProbeMailClient,
    @Inject(PROBE_MAILBOX) private readonly probeMailbox: string,
  ) {}

  async run(ctx: ProvisioningStepContext): Promise<StepResult> {
    const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
    const hubRef = { flow: ctx.flow, mailbox: ctx.hubAddress };
    const probeRef = { flow: GOOGLE_FLOW.probe, mailbox: this.probeMailbox };
    const sentIds: string[] = [];
    let lastSentAt = 0;
    const send = async (): Promise<void> => {
      const mail = buildProbeMail({ from: this.probeMailbox, to: ctx.address, subject: 'Kiem tra thu den', domainOf: this.probeMailbox });
      sentIds.push(await sendProbe(this.gmail, probeRef, mail));
      lastSentAt = ctx.clock.now();
    };
    try {
      await confirmWithReadBack(
        {
          name: this.name,
          write: send,
          read: async () => {
            if ((await findProbe(this.gmail, hubRef, sentIds, [])) !== undefined) return true;
            if (ctx.clock.now() - lastSentAt >= PROBE_RESEND_MS) await send();
            return false;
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
