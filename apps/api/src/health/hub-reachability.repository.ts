import { Injectable } from '@nestjs/common';
import { type Tx, selectForUpdate } from '../db/transaction';

export interface HubReachabilityRow {
  unreachableSince: Date | null;
  gmailFailStreak: number;
}

// DSN-1/DM-15: hub.unreachable_since và hub.gmail_fail_streak. Mọi hàm chạy trong giao dịch của người gọi, sau khi khóa dòng hub.
@Injectable()
export class HubReachabilityRepository {
  async lock(tx: Tx, hubId: string): Promise<HubReachabilityRow | null> {
    const { rows } = await selectForUpdate<{ unreachable_since: Date | null; gmail_fail_streak: number }>(
      tx,
      'SELECT unreachable_since, gmail_fail_streak FROM hub WHERE id = $1',
      [hubId],
    );
    return rows[0] ? { unreachableSince: rows[0].unreachable_since, gmailFailStreak: rows[0].gmail_fail_streak } : null;
  }

  async save(tx: Tx, hubId: string, unreachableSince: Date | null, gmailFailStreak: number): Promise<void> {
    await tx.query('UPDATE hub SET unreachable_since = $2, gmail_fail_streak = $3 WHERE id = $1', [hubId, unreachableSince, gmailFailStreak]);
  }
}
