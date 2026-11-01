import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { normalizeAddress, sameAddress } from '../mail-index/address';
import { validateOutgoingHeaders } from './header-validator';
import { requireAliasAddress } from './mail-alias';
import { buildMimeMessage } from './mime-builder';
import { MessageOwnershipRepository } from './message-ownership.repository';
import { SendLedgerRepository } from './send-ledger.repository';
import type { SendMailDto } from './send.dto';

const logger = createLogger().child({ component: 'mail' });

// Message-ID duy nhất cho bản soạn, miền lấy từ địa chỉ alias.
const newMessageId = (alias: string): string => `<${randomUUID()}@${alias.slice(alias.lastIndexOf('@') + 1)}>`;

// DSN-1/API-76, CMP-06. Gửi thư đầu tiên của một bản soạn (TK-33 thêm idempotencyKey và dò Sent).
@Injectable()
export class SendService {
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  async send(session: Session, input: SendMailDto): Promise<{ messageId: string }> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi lời gọi Google.
    const account = await this.accounts.findById(session.accountId);
    const alias = requireAliasAddress(account?.address);
    // SPEC-3/R-24, DSN-1/RZ-68: kiểm header trước mọi bước gửi.
    validateOutgoingHeaders({ to: input.to, cc: input.cc ?? [], bcc: input.bcc ?? [], subject: input.subject });
    const { rows } = await this.pool.query<{ hub_id: string; hub: string }>('SELECT h.id AS hub_id, h.address AS hub FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [session.accountId]);
    const hub = rows[0]?.hub;
    const client = this.client;
    if (!hub || !client) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub };
    // SPEC-3/R-21, DSN-1/RZ-54: khóa dòng sổ của bản soạn suốt lúc gửi; lần bấm đồng thời chờ rồi nhận kết quả cũ.
    // Giao dịch luôn COMMIT (kể cả khi gửi lỗi) để dòng `sending` và Message-ID còn lại cho lần Retry dò trong Sent.
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const row = await SendLedgerRepository.claim(db, session.accountId, input.idempotencyKey, newMessageId(alias));
      if (row.state === 'sent') return { messageId: row.gmailMessageId! };
      try {
        // SPEC-3/R-11, DSN-1/RZ-55: alias chưa là send-as của hub thì 422 và không gọi send.
        const sendAs = await client.listSendAs(ref);
        if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), alias))) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
        // SPEC-3/AC-70: lần trước có thể Google đã nhận mà phản hồi mất; thư mang Message-ID của bản soạn đã có trong Sent thì coi là đã gửi.
        const existing = await client.findSentByMessageId(ref, row.rfc822MessageId);
        let messageId = existing[0]?.id;
        if (messageId === undefined) {
          const raw = buildMimeMessage({
            from: { displayName: account?.displayName ?? '', address: alias },
            to: input.to,
            ...(input.cc === undefined ? {} : { cc: input.cc }),
            ...(input.bcc === undefined ? {} : { bcc: input.bcc }),
            subject: input.subject,
            text: input.bodyText,
          });
          // buildMimeMessage không phát Message-ID: thêm đầu thư để dò được trong Sent.
          messageId = (await client.sendMessage(ref, `Message-ID: ${row.rfc822MessageId}\r\n${raw}`)).id;
        }
        // SPEC-3/R-12, DSN-1/RZ-56: cùng giao dịch với markSent, ghi sở hữu cho alias cùng hub trong To, Cc, Bcc.
        await MessageOwnershipRepository.recordSameHubSend(db, rows[0]!.hub_id, messageId, [...input.to, ...(input.cc ?? []), ...(input.bcc ?? [])]);
        await SendLedgerRepository.markSent(db, session.accountId, input.idempotencyKey, messageId);
        return { messageId };
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.warn({ err: error }, 'Gửi thư qua Google thất bại');
        throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
      }
    } finally {
      try {
        await db.query('COMMIT');
      } finally {
        db.release();
      }
    }
  }
}
