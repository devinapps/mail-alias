import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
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
import { TempFileStore } from '../temp-files/temp-file-store';
import { ID_FORMAT } from './mail-ownership.lookup';

interface StagedRow {
  id: string;
  original_name: string;
  size: string;
  bytes_received: string;
  disk_path: string;
}

const logger = createLogger().child({ component: 'mail' });

// Message-ID duy nhất cho bản soạn, miền lấy từ địa chỉ alias.
const newMessageId = (alias: string): string => `<${randomUUID()}@${alias.slice(alias.lastIndexOf('@') + 1)}>`;

// DSN-1/API-76, CMP-06. Gửi thư đầu tiên của một bản soạn (TK-33 thêm idempotencyKey và dò Sent).
@Injectable()
export class SendService {
  // Chỉ dùng đọc và xóa theo disk_path đã lưu ở staged_file nên không cần thư mục tạm.
  private readonly store = new TempFileStore('');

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
    // SPEC-3/R-04, AC-10: thư được trả lời phải thuộc alias (thư alias khác, đã purged, id lạ đều 404) trước mọi bước gửi.
    if (input.reply !== undefined && !(await this.ownsMessage(session.accountId, input.reply.messageId))) throw aliasObjectNotFound();
    if (!hub || !client) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub };
    // SPEC-3/R-21, DSN-1/RZ-54: khóa dòng sổ của bản soạn suốt lúc gửi; lần bấm đồng thời chờ rồi nhận kết quả cũ.
    // Giao dịch luôn COMMIT (kể cả khi gửi lỗi) để dòng `sending` và Message-ID còn lại cho lần Retry dò trong Sent.
    let consumed: string[] = [];
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const row = await SendLedgerRepository.claim(db, session.accountId, input.idempotencyKey, newMessageId(alias));
      if (row.state === 'sent') return { messageId: row.gmailMessageId! };
      try {
        // SPEC-3/R-19, DSN-1/RZ-63: còn tệp đang tải hay không còn bản tạm thì 409, không gọi Google.
        const staged = await this.stagedFiles(db, session.accountId, input.uploadIds ?? []);
        // SPEC-3/R-11, DSN-1/RZ-55: alias chưa là send-as của hub thì 422 và không gọi send.
        const sendAs = await client.listSendAs(ref);
        if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), alias))) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
        // SPEC-3/AC-70: lần trước có thể Google đã nhận mà phản hồi mất; thư mang Message-ID của bản soạn đã có trong Sent thì coi là đã gửi.
        const existing = await client.findSentByMessageId(ref, row.rfc822MessageId);
        let messageId = existing[0]?.id;
        if (messageId === undefined) {
          // SPEC-3/R-13, DSN-1/RZ-57: trả lời mang threadId, In-Reply-To và References (chuỗi trước cộng thư được trả lời) của thư gốc.
          const threading = input.reply === undefined ? undefined : await this.replyThreading(client, ref, input.reply.messageId);
          const attachments = await Promise.all(staged.map(async (file) => ({ filename: file.original_name, content: await this.store.read(file.disk_path) })));
          const raw = buildMimeMessage({
            from: { displayName: account?.displayName ?? '', address: alias },
            to: input.to,
            ...(input.cc === undefined ? {} : { cc: input.cc }),
            ...(input.bcc === undefined ? {} : { bcc: input.bcc }),
            subject: input.subject,
            text: input.bodyText,
            ...(attachments.length === 0 ? {} : { attachments }),
            ...(threading === undefined ? {} : { inReplyTo: threading.inReplyTo, references: threading.references }),
          });
          // buildMimeMessage không phát Message-ID: thêm đầu thư để dò được trong Sent.
          messageId = (await client.sendMessage(ref, `Message-ID: ${row.rfc822MessageId}\r\n${raw}`, threading === undefined ? {} : { threadId: threading.threadId })).id;
        }
        // SPEC-3/R-12, DSN-1/RZ-56: cùng giao dịch với markSent, ghi sở hữu cho alias cùng hub trong To, Cc, Bcc.
        await MessageOwnershipRepository.recordSameHubSend(db, rows[0]!.hub_id, messageId, [...input.to, ...(input.cc ?? []), ...(input.bcc ?? [])]);
        await SendLedgerRepository.markSent(db, session.accountId, input.idempotencyKey, messageId);
        // SPEC-3/R-20, DSN-1/RZ-64: bản tạm bị xóa ngay sau gửi thành công (dòng cùng giao dịch, byte trên đĩa sau COMMIT).
        if (staged.length > 0) await db.query('DELETE FROM staged_file WHERE alias_id = $1 AND id = ANY($2::uuid[])', [session.accountId, staged.map((file) => file.id)]);
        consumed = staged.map((file) => file.disk_path);
        return { messageId };
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.warn({ err: error }, 'Gửi thư qua Google thất bại');
        throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
      }
    } finally {
      try {
        await db.query('COMMIT');
        await Promise.all(consumed.map((path) => this.store.remove(path)));
      } finally {
        db.release();
      }
    }
  }

  // Bản tạm của alias theo uploadIds, giữ đúng thứ tự. Mỗi tệp phải tải đủ byte; id lạ hay của alias khác coi như không có (SPEC-3/R-04).
  private async stagedFiles(db: PoolClient, aliasId: string, uploadIds: string[]): Promise<StagedRow[]> {
    const ids = [...new Set(uploadIds)];
    if (ids.length === 0) return [];
    const { rows } = await db.query<StagedRow>('SELECT id, original_name, size, bytes_received, disk_path FROM staged_file WHERE alias_id = $1 AND id = ANY($2::uuid[])', [aliasId, ids]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered = ids.map((id) => byId.get(id));
    if (ordered.some((row) => row === undefined || Number(row.bytes_received) < Number(row.size))) throw new AppError(ErrorCode.CONFLICT, 409, { reason: 'ATTACHMENTS_UPLOADING' });
    return ordered as StagedRow[];
  }

  private async ownsMessage(aliasId: string, messageId: string): Promise<boolean> {
    if (!ID_FORMAT.test(messageId)) return false;
    const { rowCount } = await this.pool.query("SELECT 1 FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2 AND view <> 'purged'", [aliasId, messageId]);
    return rowCount !== null && rowCount > 0;
  }

  private async replyThreading(client: GmailMailClient, ref: { flow: typeof GOOGLE_FLOW.hub; mailbox: string }, messageId: string) {
    const message = await client.getMessageFull(ref, messageId);
    const header = (name: string): string => message.payload?.headers?.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())?.value ?? '';
    const own = header('Message-ID').trim();
    const chain = header('References').split(/\s+/).filter((id) => id !== '');
    return { threadId: message.threadId, inReplyTo: own, references: own === '' || chain.includes(own) ? chain : [...chain, own] };
  }
}
