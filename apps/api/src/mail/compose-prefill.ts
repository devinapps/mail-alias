import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import type { GmailMessage } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import { parseAddressList, sameAddress } from '../mail-index/address';
import { requireAliasAddress } from './mail-alias';
import { selectContent, type MessageContent } from './message-content';
import { type AttachmentInfo, listAttachments } from './thread-detail.service';

const logger = createLogger().child({ component: 'mail' });

export const COMPOSE_MODES = ['reply', 'replyAll', 'forward'] as const;
export type ComposeMode = (typeof COMPOSE_MODES)[number];

// SPEC-3/R-13, DSN-1/RZ-57: "đã có tiền tố trả lời" là "Re:" không phân biệt chữ hoa, có hoặc không có dấu cách; "Aw:", "TL:" không tính.
const REPLY_PREFIX = /^re:\s?/i;
const FORWARD_PREFIX = /^fwd:/i;

export const replySubject = (subject: string): string => (REPLY_PREFIX.test(subject) ? subject : `Re: ${subject}`);
// SPEC-3/R-15: không thêm "Fwd:" khi tiêu đề đã bắt đầu bằng "Fwd:".
export const forwardSubject = (subject: string): string => (FORWARD_PREFIX.test(subject) ? subject : `Fwd: ${subject}`);

// Mỗi địa chỉ một lần theo sameAddress (SPEC-3/R-02), bỏ chính alias (SPEC-3/R-13: người nhận không bao giờ là alias).
function recipients(candidates: readonly string[], alias: string): string[] {
  const result: string[] = [];
  for (const address of candidates) {
    if (address === '' || sameAddress(address, alias) || result.some((existing) => sameAddress(existing, address))) continue;
    result.push(address);
  }
  return result;
}

export interface ReplyHeaders {
  from: string[];
  replyTo: string[];
  to: string[];
  cc: string[];
  sentByAlias: boolean;
}

// Bảng quyết định SPEC-3/R-13: thư alias đã gửi thì To và Cc của thư đó; ngược lại Reply-To nếu có, còn lại người gửi. Reply all (SPEC-3/R-14) gộp thêm
// To và Cc của thư gốc (TK-36). Bản Reply là một danh sách người nhận duy nhất nên đặt hết ở `to`.
export function replyRecipients(headers: ReplyHeaders, alias: string, all = false): { to: string[]; cc: string[] } {
  if (headers.sentByAlias) return { to: recipients([...headers.to, ...headers.cc], alias), cc: [] };
  const sender = headers.replyTo.length > 0 ? headers.replyTo : headers.from;
  if (!all) return { to: recipients(sender, alias), cc: [] };
  // SPEC-3/R-14, AC-27, AC-98: To = người gửi (hoặc Reply-To) rồi To của thư gốc; Cc = Cc của thư gốc chưa có trong To.
  const to = recipients([...sender, ...headers.to], alias);
  return { to, cc: recipients(headers.cc, alias).filter((address) => !to.some((existing) => sameAddress(existing, address))) };
}

export interface ComposePrefill {
  to: string[];
  cc: string[];
  subject: string;
  // Phần trích: tóm tắt header và nội dung gốc (văn bản thuần hay HTML đã làm sạch, SPEC-3/R-22); web dựng khối trích từ đây.
  quote: { from: string; to: string[]; cc: string[]; date: string; subject: string } & MessageContent;
  // Đính kèm gốc, chỉ khi chuyển tiếp (SPEC-3/R-15).
  attachments: AttachmentInfo[];
}

const header = (message: GmailMessage, name: string): string =>
  message.payload?.headers?.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// DSN-1/API-77, RZ-57. Quyền sở hữu của id đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48).
@Injectable()
export class ComposePrefillService {
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  async prefill(session: Session, messageId: string, mode: ComposeMode): Promise<ComposePrefill> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn và lời gọi Google.
    const alias = requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
    const { rows } = await this.pool.query<{ hub: string; sent_by_alias: boolean }>(
      `SELECT h.address AS hub, s.sent_by_alias
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`,
      [session.accountId, messageId],
    );
    const row = rows[0];
    if (!row) throw aliasObjectNotFound();
    if (!this.client) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    let message: GmailMessage;
    try {
      message = await this.client.getMessageFull({ flow: GOOGLE_FLOW.hub, mailbox: row.hub }, messageId);
    } catch (error) {
      logger.warn({ err: error }, 'Tải thư để soạn trả lời từ Google thất bại');
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    }
    const list = (name: string): string[] => parseAddressList(header(message, name));
    const subject = header(message, 'Subject');
    const target =
      mode === 'forward'
        ? { to: [], cc: [] }
        : replyRecipients({ from: list('From'), replyTo: list('Reply-To'), to: list('To'), cc: list('Cc'), sentByAlias: row.sent_by_alias }, alias, mode === 'replyAll');
    return {
      ...target,
      subject: mode === 'forward' ? forwardSubject(subject) : replySubject(subject),
      quote: { from: header(message, 'From'), to: list('To'), cc: list('Cc'), date: header(message, 'Date'), subject, ...selectContent(message) },
      attachments: mode === 'forward' ? listAttachments(message.payload) : [],
    };
  }
}
