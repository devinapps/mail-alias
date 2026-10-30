import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { HubReachabilityRepository } from './hub-reachability.repository';

export interface CheckInput {
  hubId: string;
  // Lượt tự động và lượt chạy tay đếm chung chuỗi lỗi Gmail (SPEC-1/AC-107).
  source: 'auto' | 'manual';
  impersonation: boolean;
  hubExists: boolean;
  gmail: boolean;
  // Calendar và Drive được nhận để người gọi truyền nguyên kết quả kiểm; lỗi của chúng không ảnh hưởng dấu (SPEC-1/AC-101, SPEC-1/AC-108).
  calendar: boolean;
  drive: boolean;
}

export type CheckOutcome = { kind: 'missing' } | { kind: 'applied'; marked: boolean; cleared: boolean };

// Số lượt liên tiếp lỗi Gmail thì hub mang dấu (SPEC-1/T-07).
const GMAIL_FAILS_TO_MARK = 2;

// SPEC-1/T-07, SPEC-1/R-08, DSN-1/RZ-08: đặt hay gỡ hub.unreachable_since sau mỗi lượt kiểm hub. Lượt đạt = mạo danh và Gmail cùng đạt.
// Khóa dòng hub nên hai lượt đến cùng lúc được tuần tự hóa và chuỗi đếm không mất lần cập nhật.
@Injectable()
export class HubReachabilityService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    private readonly repository: HubReachabilityRepository,
    private readonly alerts: AlertIncidentService,
  ) {}

  async applyCheck(input: CheckInput): Promise<CheckOutcome> {
    const now = this.clock.now();
    const outcome = await withTransaction(this.pool, async (tx): Promise<CheckOutcome> => {
      const hub = await this.repository.lock(tx, input.hubId);
      if (hub === null) return { kind: 'missing' };
      const passed = input.hubExists && input.impersonation && input.gmail;
      const streak = input.gmail ? 0 : hub.gmailFailStreak + 1;
      const hardFailure = !input.hubExists || !input.impersonation;
      if (passed) {
        await this.repository.save(tx, input.hubId, null, 0);
        return { kind: 'applied', marked: false, cleared: hub.unreachableSince !== null };
      }
      const mark = hardFailure || streak >= GMAIL_FAILS_TO_MARK;
      // Hub đã mang dấu giữ mốc đặt đầu tiên.
      const since = mark ? (hub.unreachableSince ?? now) : hub.unreachableSince;
      await this.repository.save(tx, input.hubId, since, streak);
      return { kind: 'applied', marked: mark && hub.unreachableSince === null, cleared: false };
    });
    // Sau khi giao dịch đã commit: cảnh báo chỉ nhìn thấy trạng thái đã ghi, và lỗi gửi không làm hỏng việc đặt dấu.
    if (outcome.kind === 'applied') {
      if (outcome.marked) this.alerts.notifyHubUnreachable(input.hubId);
      if (outcome.cleared) this.alerts.resolveHubUnreachable(input.hubId);
    }
    return outcome;
  }
}
