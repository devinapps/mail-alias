import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailApiError, GmailMailClient } from '../google/gmail-mail.client';
import type { GmailPayload } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import { LINK_TTL_MS, signAttachmentLink, verifyAttachmentLink } from '../temp-files/signed-link';
import { isAttachment } from './message-content';

const logger = createLogger().child({ component: 'mail' });

// Khóa ký HMAC của link tải (DSN-1/RZ-64); giá trị thật là tham số SSM mail.signing_key_param, nối ở MailModule.register (cùng chỗ UNDO_SIGNING_KEY).
export const LINK_SIGNING_KEY = Symbol('LINK_SIGNING_KEY');

// Mã 410 không có trong ErrorCode chung nên dùng mã riêng (như Undo của thread-actions.service).
const gone = (): AppError => new AppError('GONE', 410);
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
const isNotFound = (error: unknown): boolean => error instanceof GmailApiError && error.status === 404;

// SPEC-3/R-20, DSN-1/DM-34: tìm part đính kèm theo partId (duyệt đệ quy mọi độ sâu; thiếu partId thì dùng đường dẫn chỉ số, như listAttachments).
// Part nội dung hay multipart không phải đính kèm nên không bao giờ khớp.
export function findAttachment(payload: GmailPayload | undefined, partId: string, path = ''): GmailPayload | undefined {
  if (!payload) return undefined;
  if (isAttachment(payload) && (payload.partId ?? path) === partId) return payload;
  for (const [index, part] of (payload.parts ?? []).entries()) {
    const found = findAttachment(part, partId, path === '' ? `${index}` : `${path}.${index}`);
    if (found) return found;
  }
  return undefined;
}

export interface AttachmentFile {
  name: string;
  bytes: Buffer;
}

// DSN-1/CMP-06, API-78, API-79. Quyền sở hữu thư đã được AliasIsolationGuard tra trước handler của API-78; dịch vụ vẫn tra lại theo alias của phiên ở cả hai
// đường nên link của alias khác hay thư đã purged không bao giờ ra byte (SPEC-3/R-20).
@Injectable()
export class AttachmentLinkService {
  // Client Gmail do GoogleModule cung cấp: chưa có thì trả 503.
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(LINK_SIGNING_KEY) private readonly signingKey: string,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  // API-78: đường dẫn ký sống 5 phút (hạn = tạo + 300 giây, SPEC-3/R-20). Part không có hoặc không phải đính kèm: 404; Gmail lỗi: 503.
  async createLink(session: Session, messageId: string, attachmentId: string): Promise<{ url: string }> {
    if (!(await this.part(session.accountId, messageId, attachmentId))) throw aliasObjectNotFound();
    const token = signAttachmentLink(this.signingKey, { aliasId: session.accountId, messageId, partId: attachmentId, exp: Date.now() + LINK_TTL_MS });
    return { url: `/api/files/${token}` };
  }

  // API-79: chữ ký sai hay alias khác là 404 (kiểm trước hạn, như Undo); đúng alias mà quá hạn là 410.
  async download(session: Session, token: string): Promise<AttachmentFile> {
    const verdict = verifyAttachmentLink(this.signingKey, token, Date.now());
    if (verdict.kind === 'invalid' || verdict.claims.aliasId !== session.accountId) throw aliasObjectNotFound();
    if (verdict.kind === 'expired') throw gone();
    const { messageId, partId } = verdict.claims;
    const found = await this.part(session.accountId, messageId, partId);
    if (!found) throw aliasObjectNotFound();
    try {
      // Đính kèm nhỏ có thể nằm ngay trong body.data; còn lại lấy qua attachmentId. Toàn bộ tệp ở trong bộ nhớ (trần 25 MB).
      const { part, hub } = found;
      const attachmentId = part.body?.attachmentId;
      const bytes =
        attachmentId !== undefined && attachmentId !== ''
          ? await this.client!.getAttachment({ flow: GOOGLE_FLOW.hub, mailbox: hub }, messageId, attachmentId)
          : Buffer.from(part.body?.data ?? '', 'base64url');
      return { name: part.filename ?? '', bytes };
    } catch (error) {
      if (isNotFound(error)) throw aliasObjectNotFound();
      logger.warn({ err: error }, 'Tải đính kèm từ Google thất bại');
      throw unavailable();
    }
  }

  private async part(aliasId: string, messageId: string, partId: string): Promise<{ part: GmailPayload; hub: string } | undefined> {
    const { rows } = await this.pool.query<{ hub: string }>(
      `SELECT h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`,
      [aliasId, messageId],
    );
    if (!rows[0]) throw aliasObjectNotFound();
    if (!this.client) throw unavailable();
    try {
      const full = await this.client.getMessageFull({ flow: GOOGLE_FLOW.hub, mailbox: rows[0].hub }, messageId);
      const part = findAttachment(full.payload, partId);
      return part ? { part, hub: rows[0].hub } : undefined;
    } catch (error) {
      if (isNotFound(error)) throw aliasObjectNotFound();
      logger.warn({ err: error }, 'Tải cấu trúc thư từ Google thất bại');
      throw unavailable();
    }
  }
}
