import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { SessionRepository } from '../auth/session.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { type Tx, withTransaction } from '../db/transaction';
import { assertAnotherAdminEnabled, CANNOT_DISABLE_SELF } from './admin-guard-lock';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã 409 của hai từ chối theo trạng thái (DSN-1/API-35, API-36): do người làm đặt.
export const ACCOUNT_NOT_ENABLED = 'ACCOUNT_NOT_ENABLED';
export const ACCOUNT_NOT_DISABLED = 'ACCOUNT_NOT_DISABLED';

// Tắt và bật lại login (SPEC-2/R-10, DSN-1/RZ-31). Chỉ đổi cơ sở dữ liệu của app: không gọi Google, mail tới địa chỉ vẫn được nhận và giữ ở hub.
// Tự tắt và admin enabled cuối (PLAN-3/TK-20) dùng cùng khóa FOR UPDATE NOWAIT như DSN-1/RZ-29 (admin-guard-lock).
@Injectable()
export class AccountStateService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly sessions: SessionRepository,
  ) {}

  // DSN-1/API-35: chỉ từ enabled; phiên bị xóa trong cùng giao dịch với UPDATE (DSN-1/RZ-10) nên không có lúc tài khoản disabled mà phiên còn sống.
  // `actorId` là admin gọi; bỏ trống thì không kiểm tự tắt (controller phải truyền session.accountId).
  async disable(id: string, actorId?: string): Promise<{ state: 'disabled' }> {
    // SPEC-2/R-10: admin không được tự tắt login của mình.
    if (actorId !== undefined && actorId.toLowerCase() === id.toLowerCase()) throw new AppError(CANNOT_DISABLE_SELF, 409);
    return this.change(id, 'enabled', 'disabled', ACCOUNT_NOT_ENABLED, async (tx) => {
      // SPEC-2/R-10, DSN-1/RZ-31: khóa NOWAIT và đếm admin enabled khác trong cùng giao dịch với UPDATE.
      await assertAnotherAdminEnabled(tx, id);
      // SPEC-2/R-10: tắt giữ nguyên hai cờ migrated_disabled và disabled_before_move.
      const { rowCount } = await tx.query("UPDATE account SET state = 'disabled' WHERE id = $1 AND state = 'enabled'", [id]);
      if (rowCount === 1) await this.sessions.revokeAll(id, tx);
      return rowCount === 1;
    });
  }

  // DSN-1/API-36: chỉ từ disabled; bật lại xóa hai cờ migrated_disabled và disabled_before_move (SPEC-2/DF-10, DF-11).
  enable(id: string): Promise<{ state: 'enabled' }> {
    return this.change(id, 'disabled', 'enabled', ACCOUNT_NOT_DISABLED, async (tx) => {
      const { rowCount } = await tx.query(
        "UPDATE account SET state = 'enabled', migrated_disabled = false, disabled_before_move = false WHERE id = $1 AND state = 'disabled'",
        [id],
      );
      return rowCount === 1;
    });
  }

  // Không đổi được thì phân biệt không tồn tại (404, kể cả id sai dạng) với sai trạng thái (409, không đổi gì).
  private async change<S extends string>(id: string, from: string, to: S, conflict: string, apply: (tx: Tx) => Promise<boolean>): Promise<{ state: S }> {
    if (!UUID.test(id)) throw new AppError(ErrorCode.NOT_FOUND, 404);
    return withTransaction(this.pool, async (tx) => {
      if (await apply(tx)) return { state: to };
      const { rowCount } = await tx.query('SELECT 1 FROM account WHERE id = $1', [id]);
      throw rowCount === 1 ? new AppError(conflict, 409, { expectedState: from }) : new AppError(ErrorCode.NOT_FOUND, 404);
    });
  }
}
