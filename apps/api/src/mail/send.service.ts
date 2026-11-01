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
import type { SendMailDto } from './send.dto';

const logger = createLogger().child({ component: 'mail' });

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
    const { rows } = await this.pool.query<{ hub: string }>('SELECT h.address AS hub FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [session.accountId]);
    const hub = rows[0]?.hub;
    const client = this.client;
    if (!hub || !client) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub };
    try {
      // SPEC-3/R-11, DSN-1/RZ-55: alias chưa là send-as của hub thì 422 và không gọi send.
      const sendAs = await client.listSendAs(ref);
      if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), alias))) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
      const raw = buildMimeMessage({
        from: { displayName: account?.displayName ?? '', address: alias },
        to: input.to,
        ...(input.cc === undefined ? {} : { cc: input.cc }),
        ...(input.bcc === undefined ? {} : { bcc: input.bcc }),
        subject: input.subject,
        text: input.bodyText,
      });
      const sent = await client.sendMessage(ref, raw);
      return { messageId: sent.id };
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.warn({ err: error }, 'Gửi thư qua Google thất bại');
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    }
  }
}
