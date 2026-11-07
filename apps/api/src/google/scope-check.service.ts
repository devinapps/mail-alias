import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { PG_POOL } from '../db/db.module';
import { type ScopeFailureCause, scopeFailureCause } from './google-error-causes';
import { GmailMailClient } from './gmail-mail.client';
import { GoogleAuthService } from './google-auth.service';
import { GOOGLE_FLOW } from './google-flow';
import { GOOGLE_SCOPES, type GoogleScope } from './scopes';

export type ScopeName = 'Gmail' | 'Calendar' | 'Drive';

// Scope của hộp thư hub, theo tên dịch vụ nêu trong thư cảnh báo (SPEC-4/AC-18: thư nêu "Gmail").
export const HUB_SCOPE_CHECKS: readonly { scope: GoogleScope; name: ScopeName }[] = [
  { scope: GOOGLE_SCOPES.gmail_modify, name: 'Gmail' },
  { scope: GOOGLE_SCOPES.gmail_settings_sharing, name: 'Gmail' },
  { scope: GOOGLE_SCOPES.gmail_send, name: 'Gmail' },
  { scope: GOOGLE_SCOPES.calendar_readonly, name: 'Calendar' },
  { scope: GOOGLE_SCOPES.drive_readonly, name: 'Drive' },
];

export interface ScopeCheckResult {
  hubId: string;
  hub: string;
  scope: GoogleScope;
  scopeName: ScopeName;
  ok: boolean;
  cause?: ScopeFailureCause;
}

// Tên bước của sự cố (cột check_name): mang tên dịch vụ để thư của AlertIncidentService nêu nó.
export const scopeIncidentCheck = (result: Pick<ScopeCheckResult, 'scopeName' | 'scope'>): string => `scope ${result.scopeName} ${result.scope}`;

// DSN-1/API-93, DSN-1/RZ-82, SPEC-4/R-06: với mỗi hub enabled và mỗi scope, xin token MỚI (bỏ cache) qua GoogleAuthService (cổng mạo danh chạy trước),
// chỉ mạo danh hộp thư hub (không bao giờ hộp thư nhân viên, SPEC-4/AC-19). Token bỏ ngay, không lưu, không log. API Gmail chưa bật không lộ ở bước
// lấy token nên khi token gmail.modify qua thì có thêm một lời gọi đọc send-as.
@Injectable()
export class ScopeCheckService {
  // Kết quả lượt gần nhất (job theo lịch không trả gì).
  lastResults: ScopeCheckResult[] = [];

  constructor(
    @Inject(PG_POOL) private readonly pool: Pick<Pool, 'query'>,
    // Google chưa nối (ứng dụng web, test) thì `available` là false.
    @Optional() @Inject(GoogleAuthService) private readonly auth?: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(GmailMailClient) private readonly gmail?: Pick<GmailMailClient, 'listSendAs'>,
    @Optional() @Inject(AlertIncidentService) private readonly incidents?: Pick<AlertIncidentService, 'openIncident' | 'resolveIncident'>,
    @Optional() @Inject(SESSION_CLOCK) private readonly clock: SessionClock = { now: () => new Date() },
  ) {}

  get available(): boolean {
    return this.auth !== undefined;
  }

  // `hub`: địa chỉ của một hub enabled, chỉ kiểm hub đó.
  async run(options: { hub?: string } = {}): Promise<ScopeCheckResult[]> {
    const auth = this.auth;
    if (auth === undefined) throw new Error('ScopeCheckService: Google chưa được nối');
    const { rows } = await this.pool.query<{ id: string; address: string }>("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
    const hubs = options.hub === undefined ? rows : rows.filter((hub) => hub.address.toLowerCase() === options.hub!.toLowerCase());
    const results: ScopeCheckResult[] = [];
    for (const hub of hubs) {
      for (const check of HUB_SCOPE_CHECKS) {
        const base = { hubId: hub.id, hub: hub.address, scope: check.scope, scopeName: check.name };
        try {
          await auth.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: hub.address, scope: check.scope, fresh: true });
          if (check.scope === GOOGLE_SCOPES.gmail_modify && this.gmail !== undefined) await this.gmail.listSendAs({ flow: GOOGLE_FLOW.hub, mailbox: hub.address });
          results.push({ ...base, ok: true });
        } catch (error) {
          results.push({ ...base, ok: false, cause: scopeFailureCause(error) });
        }
      }
    }
    this.lastResults = results;
    return results;
  }

  // SPEC-4/R-11 qua TK-01: lỗi mở sự cố theo (hub, scope) và gửi thư ngay; đạt thì đóng sự cố.
  report(results: readonly ScopeCheckResult[]): void {
    if (this.incidents === undefined) return;
    const now = this.clock.now();
    for (const result of results) {
      const key = { kind: 'hub' as const, subject: result.hubId, check: scopeIncidentCheck(result) };
      if (result.ok) this.incidents.resolveIncident(key);
      else this.incidents.openIncident(key, now);
    }
  }
}
