import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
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


// DSN-1/RZ-28 0.9.0: Gmail thay Message-ID lúc gửi, nên thư thử khớp theo một mã ngẫu nhiên (chỉ chữ và số, Gmail tìm được theo một token) trong Subject.
export const newProbeCode = (): string => randomUUID().replace(/-/g, '');
export const probeSubject = (label: string, code: string): string => `${label} ${code}`;

// "Tên <địa chỉ>, địa chỉ khác" thành danh sách địa chỉ chữ thường.
export const addressesOf = (header: string): string[] =>
  header
    .split(',')
    .map((part) => (/<([^>]+)>/.exec(part)?.[1] ?? part).trim().toLowerCase())
    .filter((address) => address !== '');

export const headerOfMessage = (message: { payload?: { headers?: { name: string; value: string }[] } }, name: string): string | undefined =>
  message.payload?.headers?.find((item) => item.name.toLowerCase() === name)?.value;

// Khớp khi Subject chứa mã và To gồm đúng địa chỉ nhận (SPEC-2/R-07: thư thử được giao tới đúng hộp thư).
export const probeMatches = (message: { payload?: { headers?: { name: string; value: string }[] } }, code: string, recipient: string): boolean =>
  (headerOfMessage(message, 'subject') ?? '').includes(code) && addressesOf(headerOfMessage(message, 'to') ?? '').includes(recipient.toLowerCase());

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
    const code = newProbeCode();
    const mail = buildProbeMail({ from: this.probeMailbox, to: ctx.address, subject: probeSubject('Kiem tra thu den', code), domainOf: this.probeMailbox });
    try {
      await confirmWithReadBack(
        {
          name: this.name,
          write: () => this.gmail.sendMessage({ flow: GOOGLE_FLOW.probe, mailbox: this.probeMailbox }, mail.raw),
          read: async () => {
            const page = await this.gmail.listMessages(hubRef, { labelIds: ['INBOX'], q: `subject:${code}` });
            for (const ref of page.messages) {
              const found = await this.gmail.getMessageMetadata(hubRef, ref.id, ['Subject', 'To']);
              if (probeMatches(found, code, ctx.address)) return true;
            }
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
