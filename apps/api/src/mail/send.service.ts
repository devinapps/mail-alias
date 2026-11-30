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
import { buildMimeMessage, composeSignedBody, logoContentId } from './mime-builder';
import { sanitizeSignature } from './signature/signature-sanitizer';
import { MessageOwnershipRepository } from './message-ownership.repository';
import { SendLedgerRepository } from './send-ledger.repository';
import type { SendMailDto } from './send.dto';
import { StagedFileRepository } from '../temp-files/staged-file.repository';
import { QuotaReason } from '../temp-files/quota.service';
import { MAX_UPLOAD_BYTES, TempFileStore } from '../temp-files/temp-file-store';
import { findAttachment } from './attachment-list';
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
  // Đồng hồ cho hạn bản tạm (test thay được).
  private readonly now = (): Date => new Date();

  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  async send(session: Session, input: SendMailDto): Promise<{ messageId: string }> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi lời gọi Google.
    const account = await this.accounts.findById(session.accountId);
    const alias = requireAliasAddress(account?.address);
    // DSN-1/API-76: đính kèm gốc chỉ đi với chuyển tiếp.
    if (input.forwardAttachmentIds !== undefined && input.reply?.mode !== 'forward') throw new AppError(ErrorCode.BAD_REQUEST, 400);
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
        // SPEC-3/R-15, R-19, R-04: đính kèm gốc theo partId; id lạ 404, tổng gốc cộng mới (theo size của Gmail) quá 25 MB thì 413 trước khi tải.
        const originals = await this.originalAttachments(client, ref, input, staged);
        // SPEC-3/R-36, DSN-1/RZ-104: đọc chữ ký lúc gửi, lọc lại theo allowlist hiện hành; rỗng thì như không chữ ký.
        const signature = input.signature === true ? await this.currentSignature(db, session.accountId) : undefined;
        // SPEC-3/R-35, AC-162, DSN-1/RZ-103: logo inline cộng vào tổng 25 MB của thư.
        if (signature?.logo) {
          const total = originals.reduce((sum, file) => sum + file.size, 0) + staged.reduce((sum, file) => sum + Number(file.size), 0) + signature.logo.content.length;
          if (total > MAX_UPLOAD_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: QuotaReason.MESSAGE_TOTAL });
        }
        // SPEC-3/R-11, DSN-1/RZ-55: alias chưa là send-as của hub thì 422 và không gọi send.
        const sendAs = await client.listSendAs(ref);
        if (!sendAs.some((entry) => sameAddress(normalizeAddress(entry.sendAsEmail), alias))) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
        // SPEC-3/AC-70: lần trước có thể Google đã nhận mà phản hồi mất; thư mang Message-ID của bản soạn đã có trong Sent thì coi là đã gửi.
        const existing = await client.findSentByMessageId(ref, row.rfc822MessageId);
        let messageId = existing[0]?.id;
        if (messageId === undefined) {
          // SPEC-3/R-13, DSN-1/RZ-57: trả lời mang threadId, In-Reply-To và References (chuỗi trước cộng thư được trả lời) của thư gốc.
          // Chuyển tiếp là thư mới tới người khác nên không đặt threadId, In-Reply-To, References.
          const threading = input.reply === undefined || input.reply.mode === 'forward' ? undefined : await this.replyThreading(client, ref, input.reply.messageId);
          const forwarded = await Promise.all(originals.map(async (file) => ({ filename: file.name, content: await this.originalBytes(client, ref, input.reply!.messageId, file.part) })));
          const attachments = [...forwarded, ...(await Promise.all(staged.map(async (file) => ({ filename: file.original_name, content: await this.store.read(file.disk_path) }))))];
          const raw = buildMimeMessage({
            from: { displayName: account?.displayName ?? '', address: alias },
            to: input.to,
            ...(input.cc === undefined ? {} : { cc: input.cc }),
            ...(input.bcc === undefined ? {} : { bcc: input.bcc }),
            subject: input.subject,
            ...(signature === undefined
              ? { text: input.bodyText }
              : {
                  ...composeSignedBody(input.bodyText, input.quotedText, signature.html, signature.logo?.sha256 ?? null),
                  ...(signature.logo === undefined ? {} : { inline: { contentId: logoContentId(signature.logo.sha256), contentType: signature.logo.type, content: signature.logo.content } }),
                }),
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
    // SPEC-3/R-20, DSN-1/RZ-64: lần gửi là một lần dùng; bản quá 59 phút không dùng coi như không còn (409, alias tải lại).
    const usable = await StagedFileRepository.touchUsable(db, aliasId, ids, this.now());
    const { rows } = await db.query<StagedRow>('SELECT id, original_name, size, bytes_received, disk_path FROM staged_file WHERE alias_id = $1 AND id = ANY($2::uuid[])', [aliasId, usable]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered = ids.map((id) => byId.get(id));
    if (ordered.some((row) => row === undefined || Number(row.bytes_received) < Number(row.size))) throw new AppError(ErrorCode.CONFLICT, 409, { reason: 'ATTACHMENTS_UPLOADING' });
    return ordered as StagedRow[];
  }

  // Đính kèm gốc được chọn, theo thứ tự forwardAttachmentIds, loại trùng. Không có gì thì không gọi Google.
  private async originalAttachments(client: GmailMailClient, ref: { flow: typeof GOOGLE_FLOW.hub; mailbox: string }, input: SendMailDto, staged: StagedRow[]) {
    const ids = [...new Set(input.forwardAttachmentIds ?? [])];
    if (ids.length === 0) return [];
    const message = await client.getMessageFull(ref, input.reply!.messageId);
    const originals = ids.map((id) => {
      const part = findAttachment(message.payload, id);
      if (!part) throw aliasObjectNotFound();
      return { part, name: part.filename ?? '', size: part.body?.size ?? 0 };
    });
    const total = originals.reduce((sum, file) => sum + file.size, 0) + staged.reduce((sum, file) => sum + Number(file.size), 0);
    if (total > MAX_UPLOAD_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: QuotaReason.MESSAGE_TOTAL });
    return originals;
  }

  // Byte của đính kèm gốc: lấy thẳng từ Gmail (không qua staged_file); đính kèm nhỏ nằm ngay trong body.data.
  private async originalBytes(client: GmailMailClient, ref: { flow: typeof GOOGLE_FLOW.hub; mailbox: string }, messageId: string, part: NonNullable<ReturnType<typeof findAttachment>>): Promise<Buffer> {
    const attachmentId = part.body?.attachmentId;
    return attachmentId !== undefined && attachmentId !== '' ? client.getAttachment(ref, messageId, attachmentId) : Buffer.from(part.body?.data ?? '', 'base64url');
  }

  // Chữ ký hiện tại của alias (cùng giao dịch gửi); chưa có hay rỗng sau lọc là undefined.
  private async currentSignature(db: PoolClient, aliasId: string): Promise<{ html: string; logo?: { sha256: string; type: string; content: Buffer } } | undefined> {
    const { rows } = await db.query<{ html: string; logo: Buffer | null; logo_type: string | null; logo_sha256: string | null }>('SELECT html, logo, logo_type, logo_sha256 FROM alias_signature WHERE account_id = $1', [aliasId]);
    const row = rows[0];
    if (!row) return undefined;
    const html = sanitizeSignature(row.html, row.logo_sha256).html;
    if (html === '') return undefined;
    return { html, ...(row.logo && row.logo_sha256 && row.logo_type ? { logo: { sha256: row.logo_sha256, type: row.logo_type, content: row.logo } } : {}) };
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
