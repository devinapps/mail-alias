import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { AliasObjectLookup } from '../common/guards/alias-isolation.guard';
import { PG_POOL } from '../db/db.module';

// Loại đối tượng mail mà AliasIsolationGuard hỏi (khai bằng @IsolatedObject).
export const MAIL_OBJECT = { thread: 'mail.thread', message: 'mail.message' } as const;

// Id thư và hội thoại Gmail là chuỗi hex; chỉ nhận ký tự chữ, số, gạch dưới và gạch nối. Id khác dạng là sai định dạng và không chạm DB.
// Byte NUL (từ đường dẫn mã hóa phần trăm) cũng không bao giờ tới Postgres vì Postgres từ chối nó bằng lỗi, thành 500 thay vì 404 (DSN-1/RZ-48).
export const ID_FORMAT = /^[A-Za-z0-9_-]+$/;

// SPEC-3/R-04, DSN-1/RZ-48: tra sở hữu theo cặp alias và id trong bảng alias_message_state, nên chỉ thư có dòng trạng thái của chính alias mới thuộc alias.
// Thư của alias cùng hub, thư đã purged và id lạ đều trả false như nhau.
@Injectable()
export class MailOwnershipLookup implements AliasObjectLookup {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async owns(kind: string, aliasId: string, id: string): Promise<boolean> {
    if (!ID_FORMAT.test(id)) return false;
    if (kind === MAIL_OBJECT.message) {
      const { rowCount } = await this.pool.query(
        "SELECT 1 FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2 AND view <> 'purged'",
        [aliasId, id],
      );
      return rowCount !== null && rowCount > 0;
    }
    if (kind === MAIL_OBJECT.thread) {
      // Hội thoại của alias là hội thoại có ít nhất một thư của alias (SPEC-3/R-05); thread_id nằm ở chỉ mục của hub của alias.
      const { rowCount } = await this.pool.query(
        `SELECT 1
           FROM alias_message_state s
           JOIN account a ON a.id = s.alias_id
           JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
          WHERE s.alias_id = $1 AND m.thread_id = $2 AND s.view <> 'purged'
          LIMIT 1`,
        [aliasId, id],
      );
      return rowCount !== null && rowCount > 0;
    }
    return false;
  }
}
