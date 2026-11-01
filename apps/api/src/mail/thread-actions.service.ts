import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { selectForUpdate, withTransaction, type Tx } from '../db/transaction';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { requireAliasAddress } from './mail-alias';
import type { MailView } from './mail-view';
import { VIEW_FILTER } from './thread-list.repository';
import { applyTransitions } from './thread-state.machine';
import { lockThread, syncTrashLabels, type MovedMessage } from './trash-labels';
import { signUndoToken, verifyUndoToken } from './undo-token';

const logger = createLogger().child({ component: 'mail' });

// Khóa ký HMAC của Undo token (DSN-1/RZ-61); giá trị là tham số SSM mail.signing_key_param, nối ở MailModule.register.
export const UNDO_SIGNING_KEY = Symbol('UNDO_SIGNING_KEY');

// Mã 410 không có trong ErrorCode chung nên dùng mã riêng; bộ lọc lỗi đưa `code` của AppError vào thân.
const gone = (): AppError => new AppError('GONE', 410);
const conflict = (): AppError => new AppError(ErrorCode.CONFLICT, 409);
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);

// DSN-1/CMP-06, API-65, API-66, API-67, RZ-61. Quyền sở hữu hội thoại đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); mọi câu SQL vẫn khóa
// theo alias của phiên nên không đường nào đổi thư của alias khác (SPEC-3/R-17). Label Gmail SPAM/TRASH đổi trong cùng giao dịch qua client Gmail (PLAN-4/TK-26, SPEC-3/R-17); chưa có client (chưa nối Google vào ứng dụng) thì bỏ qua bước label.
@Injectable()
export class ThreadActionsService {
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(UNDO_SIGNING_KEY) private readonly signingKey: string,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  // SPEC-3/R-17: xóa chỉ áp thư của alias ở view hiện tại (Inbox: thư nhận; Sent: thư gửi; Spam: thư spam) trong một giao dịch, cả hội thoại cùng lúc (SPEC-3/AC-87, AC-131).
  // Trash và Imported không xóa được (SPEC-3/R-26): 409. Không có thư nào để xóa ở view đó cũng 409.
  async trash(session: Session, threadId: string, view: MailView): Promise<{ undoToken: string }> {
    await this.requireAlias(session);
    if (view === 'trash' || view === 'imported') throw conflict();
    const now = new Date();
    await this.run(async (tx) => {
      await lockThread(tx, session.accountId, threadId);
      const ids = await this.lockedIds(tx, session.accountId, threadId, VIEW_FILTER[view]);
      const moved = (await applyTransitions(tx, session.accountId, ids, 'delete', now)).flatMap(
        (applied): MovedMessage[] => (applied.result.kind === 'moved' ? [{ messageId: applied.messageId, fromSpam: applied.result.to.viewBeforeTrash === 'spam' }] : []),
      );
      if (moved.length === 0) throw conflict();
      await this.syncLabels(tx, session.accountId, 'delete', moved);
    });
    return { undoToken: signUndoToken(this.signingKey, { aliasId: session.accountId, threadId, at: now.getTime() }) };
  }

  // SPEC-3/R-17, X-02, X-08: Restore đưa mọi thư của alias đang ở Trash trong hội thoại về view gốc; không có thư ở Trash: 409.
  async restore(session: Session, threadId: string): Promise<void> {
    await this.requireAlias(session);
    await this.run(async (tx) => {
      await lockThread(tx, session.accountId, threadId);
      const ids = await this.lockedIds(tx, session.accountId, threadId, VIEW_FILTER.trash);
      if (ids.length === 0) throw conflict();
      await this.restoreIds(tx, session.accountId, ids);
    });
  }

  // SPEC-3/R-17, DSN-1/API-67: token sai chữ ký hay của alias khác là 404 như id lạ; quá 10 giây (tính ở server) là 410.
  // Chỉ đưa lại các thư vào Trash đúng lúc của token; đã Restore trước đó thì không còn thư nào: 404.
  async undo(session: Session, token: string): Promise<void> {
    await this.requireAlias(session);
    const verdict = verifyUndoToken(this.signingKey, token, Date.now());
    if (verdict.kind === 'invalid' || verdict.payload.aliasId !== session.accountId) throw aliasObjectNotFound();
    if (verdict.kind === 'expired') throw gone();
    const { threadId, at } = verdict.payload;
    await this.run(async (tx) => {
      await lockThread(tx, session.accountId, threadId);
      const ids = await this.lockedIds(tx, session.accountId, threadId, `${VIEW_FILTER.trash} AND s.entered_view_at = $3`, [new Date(at)]);
      if (ids.length === 0) throw aliasObjectNotFound();
      await this.restoreIds(tx, session.accountId, ids);
    });
  }

  // SPEC-3/R-18, X-04: Not spam đưa mọi thư của alias đang ở Spam trong hội thoại về Inbox (view active) và gỡ label SPAM chung; thư view khác giữ nguyên,
  // Spam của alias khác cùng hub không đổi (SPEC-3/AC-13). Không có thư ở Spam: 409.
  async notSpam(session: Session, threadId: string): Promise<void> {
    await this.requireAlias(session);
    await this.run(async (tx) => {
      await lockThread(tx, session.accountId, threadId);
      const ids = await this.lockedIds(tx, session.accountId, threadId, VIEW_FILTER.spam);
      if (ids.length === 0) throw conflict();
      const moved = (await applyTransitions(tx, session.accountId, ids, 'notSpam', new Date())).flatMap((applied) => (applied.result.kind === 'moved' ? [applied.messageId] : []));
      await this.removeSpamLabel(tx, session.accountId, moved);
    });
  }

  // SPEC-3/R-26, X-10: chuyển mọi thư của alias đang ở Imported trong hội thoại về Inbox; không có thư ở Imported: 409. Thư nhập đã bị gỡ SPAM và TRASH nên không đổi label.
  async moveToInbox(session: Session, threadId: string): Promise<void> {
    await this.requireAlias(session);
    await this.run(async (tx) => {
      await lockThread(tx, session.accountId, threadId);
      const ids = await this.lockedIds(tx, session.accountId, threadId, VIEW_FILTER.imported);
      if (ids.length === 0) throw conflict();
      await applyTransitions(tx, session.accountId, ids, 'moveToInbox', new Date());
    });
  }

  // Gmail lỗi ném ra: giao dịch rollback và trả 503 (cùng cách với TRASH, PLAN-4/TK-26).
  private async removeSpamLabel(tx: Tx, aliasId: string, messageIds: string[]): Promise<void> {
    if (!this.client || messageIds.length === 0) return;
    const { rows } = await tx.query<{ address: string }>('SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [aliasId]);
    const hub = rows[0]?.address;
    if (!hub) return;
    for (const messageId of messageIds) await this.client.modifyMessage({ flow: GOOGLE_FLOW.hub, mailbox: hub }, messageId, { addLabelIds: [], removeLabelIds: ['SPAM'] });
  }

  // Restore và Undo: đưa thư về view gốc rồi gỡ TRASH chung (SPEC-3/R-17).
  private async restoreIds(tx: Tx, aliasId: string, ids: string[]): Promise<void> {
    const moved = (await applyTransitions(tx, aliasId, ids, 'restore', new Date())).flatMap(
      (applied): MovedMessage[] => (applied.result.kind === 'moved' ? [{ messageId: applied.messageId, fromSpam: false }] : []),
    );
    await this.syncLabels(tx, aliasId, 'restore', moved);
  }

  // Lỗi Gmail ném ra: giao dịch rollback và dịch vụ trả 503, trạng thái trong app không đổi.
  private async syncLabels(tx: Tx, aliasId: string, event: 'delete' | 'restore', moved: MovedMessage[]): Promise<void> {
    if (this.client) await syncTrashLabels(tx, this.client, aliasId, event, moved);
  }

  private async requireAlias(session: Session): Promise<void> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn.
    requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
  }

  // Lỗi DB là 503 và giao dịch rollback nên trạng thái không đổi; AppError nghiệp vụ đi qua nguyên vẹn.
  private async run(work: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await withTransaction(this.pool, work);
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.warn({ err: error }, 'Đổi view của hội thoại thất bại');
      throw unavailable();
    }
  }

  // Khóa dòng trạng thái của alias cho các thư của hội thoại thỏa `filter` (alias là $1, hội thoại là $2, tham số thêm từ $3).
  private async lockedIds(tx: Tx, aliasId: string, threadId: string, filter: string, extra: unknown[] = []): Promise<string[]> {
    const { rows } = await selectForUpdate<{ id: string }>(
      tx,
      `SELECT s.gmail_message_id AS id
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND m.thread_id = $2 AND ${filter}
        ORDER BY s.gmail_message_id`,
      [aliasId, threadId, ...extra],
    );
    return rows.map((row) => row.id);
  }
}
