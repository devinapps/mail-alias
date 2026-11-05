import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { advisoryXactLock, type Tx, withTransaction } from '../../db/transaction';

export interface AliasCalendarOwner {
  address: string;
  hubAddress: string;
}

// DSN-2/DM-01: bảng alias_calendar (một dòng mỗi alias), cùng chủ lịch (địa chỉ alias và hub) để mạo danh hub.
@Injectable()
export class AliasCalendarRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async calendarId(accountId: string, tx?: Tx): Promise<string | null> {
    const sql = 'SELECT calendar_id FROM alias_calendar WHERE account_id = $1';
    const result = tx === undefined ? await this.pool.query<{ calendar_id: string }>(sql, [accountId]) : await tx.query<{ calendar_id: string }>(sql, [accountId]);
    return result.rows[0]?.calendar_id ?? null;
  }

  async owner(accountId: string): Promise<AliasCalendarOwner | null> {
    const result = await this.pool.query<{ address: string; hub_address: string }>(
      'SELECT a.address, h.address AS hub_address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1',
      [accountId],
    );
    const row = result.rows[0];
    return row === undefined ? null : { address: row.address, hubAddress: row.hub_address };
  }

  async accountIdByAddress(address: string): Promise<string | null> {
    const result = await this.pool.query<{ id: string }>('SELECT id FROM account WHERE address = $1', [address]);
    return result.rows[0]?.id ?? null;
  }

  // DSN-2/RZ-01: khóa `cal:<account_id>` dùng chung cho tạo bù lúc mở và bước cấp phát `calendar`.
  withCalendarLock<T>(accountId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTransaction(this.pool, async (tx) => {
      await advisoryXactLock(tx, `cal:${accountId}`);
      return fn(tx);
    });
  }

  // Chỉ ghi alias_calendar; không đổi cột nào của account (SPEC-8/R-01).
  async upsert(tx: Tx, accountId: string, calendarId: string): Promise<void> {
    await tx.query(
      'INSERT INTO alias_calendar (account_id, calendar_id) VALUES ($1, $2) ON CONFLICT (account_id) DO UPDATE SET calendar_id = EXCLUDED.calendar_id, created_at = now()',
      [accountId, calendarId],
    );
  }
}
