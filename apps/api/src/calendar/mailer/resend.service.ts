import type { PoolClient } from 'pg';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import type { PendingEmail, PendingEmailRepository } from './pending-email.repository';

export type ResendOutcome = 'sent' | 'partial';

// DSN-2/API-07, RZ-18: gửi lại các thư chờ của một sự kiện. `deliver` dựng lại và gửi thư của một dòng, trả false khi gửi thư lỗi.
export class ResendService {
  constructor(private readonly pending: PendingEmailRepository) {}

  async resend(accountId: string, eventId: string, deliver: (row: PendingEmail) => Promise<boolean>): Promise<ResendOutcome> {
    const rows = await this.pending.list(accountId, eventId);
    if (rows.length === 0) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const held: { row: PendingEmail; connection: PoolClient }[] = [];
    try {
      for (const row of rows) {
        const connection = await this.pending.tryLock(row.id);
        // SPEC-8/R-18: đang có lần gửi lại khác cho dòng này; khách chỉ nhận một thư.
        if (connection === null) throw new AppError(ErrorCode.CONFLICT, 409);
        held.push({ row, connection });
      }
      // Lần gửi lại trước có thể vừa xong và xóa dòng.
      const live: PendingEmail[] = [];
      for (const { row } of held) if (await this.pending.exists(row.id)) live.push(row);
      if (live.length === 0) throw new AppError(ErrorCode.NOT_FOUND, 404);

      let outcome: ResendOutcome = 'sent';
      for (const row of live) {
        if (await deliver(row)) await this.pending.remove(row.id);
        // SPEC-8/R-18: vẫn lỗi thì giữ dòng để gửi lại lần sau.
        else outcome = 'partial';
      }
      return outcome;
    } finally {
      for (const { row, connection } of held) await this.pending.unlock(connection, row.id);
    }
  }
}
