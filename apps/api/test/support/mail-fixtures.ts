import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { seedAccount, seedHub, testAddress, type SeededAccount, type SeedAccountInput } from './accounts';
import type { DeliverInput, FakeGmail, FakeMailbox, FakeMessage } from './fake-gmail';

// PLAN-4/TK-01: fixture hub, account alias và thư cho test mail. Địa chỉ dựng lúc chạy (luật không literal địa chỉ), thư dựng dạng RFC 5322 thô
// như Gmail trả ở format=raw.

export interface RawMailInput {
  from: string;
  to: string[];
  cc?: string[];
  subject?: string;
  messageId?: string;
  date?: Date;
  body?: string;
  // Header Delivered-To (một dòng cho mỗi địa chỉ), nguồn so khớp alias thứ ba của SPEC-3/R-01.
  deliveredTo?: string[];
  // Header thêm nguyên văn, ví dụ In-Reply-To.
  extraHeaders?: Record<string, string>;
}

// CRLF, không có xuống dòng thừa sau phần thân.
export function rawMail(input: RawMailInput): string {
  const lines = [
    `From: ${input.from}`,
    `To: ${input.to.join(', ')}`,
    ...(input.cc && input.cc.length > 0 ? [`Cc: ${input.cc.join(', ')}`] : []),
    `Subject: ${input.subject ?? 'Chu de'}`,
    `Date: ${(input.date ?? new Date('2024-01-02T03:04:05Z')).toUTCString()}`,
    `Message-ID: ${input.messageId ?? `<${randomUUID()}@example.invalid>`}`,
    ...(input.deliveredTo ?? []).map((address) => `Delivered-To: ${address}`),
    ...Object.entries(input.extraHeaders ?? {}).map(([name, value]) => `${name}: ${value}`),
    'Content-Type: text/plain; charset=UTF-8',
  ];
  return `${lines.join('\r\n')}\r\n\r\n${input.body ?? 'Noi dung'}`;
}

export type DeliverMailInput = RawMailInput & Omit<DeliverInput, 'raw'>;

// Thư đến hộp thư hub của máy chủ giả; mặc định label INBOX và UNREAD.
export function deliverMail(mailbox: FakeMailbox, input: DeliverMailInput): FakeMessage {
  const { id, threadId, labelIds, internalDate, ...mail } = input;
  return mailbox.deliver({
    raw: rawMail(mail),
    ...(id === undefined ? {} : { id }),
    ...(threadId === undefined ? {} : { threadId }),
    ...(labelIds === undefined ? {} : { labelIds }),
    ...(internalDate === undefined ? {} : { internalDate }),
  });
}

export interface MailHubFixture {
  hubId: string;
  address: string;
  mailbox: FakeMailbox;
}

// Dòng hub trong DB (migration đã chạy) và hộp thư cùng địa chỉ trong máy chủ giả.
export async function seedMailHub(pool: Pool, fake: FakeGmail, fields: Record<string, unknown> = {}): Promise<MailHubFixture> {
  const address = typeof fields.address === 'string' ? fields.address : testAddress(`hub${randomUUID().replaceAll('-', '').slice(0, 12)}`);
  const hubId = await seedHub(pool, { ...fields, address });
  return { hubId, address, mailbox: fake.addMailbox(address) };
}

// Account alias thuộc hub, băm mật khẩu bằng PasswordHasher thật (seedAccount).
export function seedMailAlias(pool: Pool, hubId: string, input: SeedAccountInput = {}): Promise<SeededAccount> {
  return seedAccount(pool, { ...input, hubId });
}
