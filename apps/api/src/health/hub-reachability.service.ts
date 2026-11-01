import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { GOOGLE_SCOPES, type GoogleScope } from '../google/scopes';
import type { DelegationCheckResult } from './delegation-check.service';
import type { ExplanationKind } from './google-error-explainer';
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

// Lỗi của cả hộp thư (không riêng một scope): không mạo danh được hub. `user_missing_or_suspended` còn nghĩa hub không tồn tại trên Google.
const IMPERSONATION_FAILURES: ReadonlySet<ExplanationKind> = new Set(['missing_token_creator', 'delegation_unauthorized', 'user_missing_or_suspended']);
const GMAIL_SCOPES: ReadonlySet<GoogleScope> = new Set([GOOGLE_SCOPES.gmail_modify, GOOGLE_SCOPES.gmail_settings_sharing, GOOGLE_SCOPES.gmail_send]);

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

  // SPEC-2/R-16, DSN-1/RZ-37: hàm dùng chung cho health check chạy tay và tự động. Mỗi hub trong kết quả là một lượt kiểm: mạo danh lỗi hay hub không
  // tồn tại thì đặt dấu ngay, lỗi Gmail đếm theo chuỗi 2 lượt, lỗi Calendar hay Drive không ảnh hưởng (SPEC-2/AC-146); đạt thì gỡ dấu (SPEC-2/AC-136).
  // Kết quả không thuộc hub nào (quản trị viên directory) bị bỏ qua.
  async applyDelegationResults(source: CheckInput['source'], results: readonly DelegationCheckResult[]): Promise<CheckOutcome[]> {
    const byHub = new Map<string, DelegationCheckResult[]>();
    for (const result of results) {
      if (result.hubId === undefined) continue;
      byHub.set(result.hubId, [...(byHub.get(result.hubId) ?? []), result]);
    }
    const outcomes: CheckOutcome[] = [];
    for (const [hubId, hubResults] of byHub) {
      const failed = hubResults.filter((result) => !result.ok);
      const failedIn = (scopes: (scope: GoogleScope) => boolean) => failed.some((result) => scopes(result.scope));
      outcomes.push(
        await this.applyCheck({
          hubId,
          source,
          impersonation: !failed.some((result) => result.kind !== undefined && IMPERSONATION_FAILURES.has(result.kind)),
          hubExists: !failed.some((result) => result.kind === 'user_missing_or_suspended'),
          gmail: !failedIn((scope) => GMAIL_SCOPES.has(scope)),
          calendar: !failedIn((scope) => scope === GOOGLE_SCOPES.calendar_readonly),
          drive: !failedIn((scope) => scope === GOOGLE_SCOPES.drive_readonly),
        }),
      );
    }
    return outcomes;
  }
}
