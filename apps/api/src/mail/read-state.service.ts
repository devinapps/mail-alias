import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { Session } from '../common/guards/session.guard';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { requireAliasAddress } from './mail-alias';

const logger = createLogger().child({ component: 'mail' });

// DSN-1/API-63: ghi đánh dấu lỗi là lỗi tạm thời 503; một câu UPDATE nên trạng thái không đổi và lần mở sau gọi lại (SPEC-3/R-16).
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);

// DSN-1/CMP-06, API-63, API-64, RZ-60. Quyền sở hữu của id hội thoại đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); câu UPDATE vẫn khóa
// theo alias của phiên nên không đường nào đổi thư của alias khác (SPEC-3/R-06).
@Injectable()
export class ReadStateService {
  constructor(
    private readonly accounts: AccountRepository,
    @Inject(PG_POOL) private readonly pool: Pool,
  ) {}

  // SPEC-3/R-16: mở hội thoại thì đặt read = true cho mọi thư của alias trong hội thoại (DSN-1/API-63).
  markRead(session: Session, threadId: string): Promise<void> {
    return this.write(session, threadId, true);
  }

  // SPEC-3/R-16: Mark unread đặt read = false, bền qua tải lại trang vì nằm ở DB (DSN-1/API-64).
  markUnread(session: Session, threadId: string): Promise<void> {
    return this.write(session, threadId, false);
  }

  // Thư alias đã gửi (sent_by_alias) luôn đã đọc: Mark unread không đặt nó chưa đọc (nếu không, thư gửi hiện chưa đọc ở Trash vì dấu theo view là bool_or(NOT read)).
  // Viết bằng `read = $3 OR sent_by_alias` thay vì lọc bỏ dòng gửi để rowCount vẫn đếm cả hội thoại chỉ có thư gửi (không bị nhận nhầm là 404).
  // Trạng thái chỉ ở alias_message_state của chính alias; không đọc hay sửa label UNREAD của Gmail (SPEC-3/R-06, R-16).
  private async write(session: Session, threadId: string, read: boolean): Promise<void> {
    // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn.
    requireAliasAddress((await this.accounts.findById(session.accountId))?.address);
    let rowCount: number | null;
    try {
      ({ rowCount } = await this.pool.query(
        `UPDATE alias_message_state s
            SET read = $3 OR s.sent_by_alias
           FROM account a
           JOIN message_index m ON m.hub_id = a.hub_id
          WHERE s.alias_id = $1 AND a.id = s.alias_id AND m.id = s.gmail_message_id AND m.thread_id = $2 AND s.view <> 'purged'`,
        [session.accountId, threadId, read],
      ));
    } catch (error) {
      logger.warn({ err: error }, 'Ghi trạng thái đọc thất bại');
      throw unavailable();
    }
    // Không còn thư nào của alias (tồn tại ở guard nhưng mất ngay sau đó): cùng 404 (SPEC-3/R-04).
    if (!rowCount) throw aliasObjectNotFound();
  }
}
