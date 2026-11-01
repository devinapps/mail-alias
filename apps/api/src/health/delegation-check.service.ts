import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { AlertSender } from '../alerts/alert-sender';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GoogleNotFoundError } from '../google/google-errors';
import { GoogleAuthService } from '../google/google-auth.service';
import { GOOGLE_FLOW } from '../google/google-flow';
import { GOOGLE_SCOPES, type GoogleScope } from '../google/scopes';
import { API_NAMES, type ApiName, type ExplanationKind, classifyGoogleFailure, explainGoogleFailure } from './google-error-explainer';

export interface DelegationCheckResult {
  subject: string;
  scope: GoogleScope;
  ok: boolean;
  // null khi đạt.
  explanation: string | null;
  // Cho người gọi trong tiến trình (hàm dùng chung với cron, PLAN-3/TK-28): không nằm trong phản hồi của API-58.
  kind?: ExplanationKind;
  hubId?: string;
}

interface ScopeCheck {
  scope: GoogleScope;
  api: ApiName;
}

// Scope nào cần kiểm cho loại subject nào (SPEC-2/R-16: quản trị viên directory và hộp thư hub). Directory và Groups Settings luôn mạo danh
// quản trị viên directory; Gmail, Calendar và Drive đi dưới hộp thư hub.
export const DIRECTORY_ADMIN_SCOPES: readonly ScopeCheck[] = [
  { scope: GOOGLE_SCOPES.directory_user_readonly, api: API_NAMES.adminSdk },
  { scope: GOOGLE_SCOPES.directory_user, api: API_NAMES.adminSdk },
  { scope: GOOGLE_SCOPES.directory_group, api: API_NAMES.adminSdk },
  { scope: GOOGLE_SCOPES.groups_settings, api: API_NAMES.groupsSettings },
];
export const HUB_SCOPES: readonly ScopeCheck[] = [
  { scope: GOOGLE_SCOPES.gmail_modify, api: API_NAMES.gmail },
  { scope: GOOGLE_SCOPES.gmail_settings_sharing, api: API_NAMES.gmail },
  { scope: GOOGLE_SCOPES.gmail_send, api: API_NAMES.gmail },
  { scope: GOOGLE_SCOPES.calendar_readonly, api: API_NAMES.calendar },
  { scope: GOOGLE_SCOPES.drive_readonly, api: API_NAMES.drive },
];

interface Target {
  subject: string;
  hubId?: string;
  scopes: readonly ScopeCheck[];
}

// DSN-1/DM-46: khóa sự cố (subject_kind, subject, check_name). Hub: ('hub', id của hub, scope). Quản trị viên directory không thuộc hub nào nên dùng
// ('environment', 'directory_admin', scope); DM-46 nói subject của 'environment' là tên môi trường nhưng cấu hình chưa có tên đó.
export const DIRECTORY_ADMIN_INCIDENT_SUBJECT = 'directory_admin';

@Injectable()
export class DelegationIncidentRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pick<Pool, 'query'>) {}

  // true cho đúng một người gọi khi mở được sự cố mới (chưa có sự cố chưa resolved cùng khóa).
  async open(kind: 'hub' | 'environment', subject: string, check: string, at: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, last_notified_at) VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`,
      [kind, subject, check, at],
    );
    return rowCount === 1;
  }

  async resolve(kind: 'hub' | 'environment', subject: string, check: string, at: Date): Promise<void> {
    await this.pool.query(
      'UPDATE alert_incident SET resolved_at = $4 WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL',
      [kind, subject, check, at],
    );
  }
}

type TokenOutcome = { ok: true } | { ok: false; error: unknown };

// SPEC-2/R-16, DSN-1/RZ-37, DSN-1/API-58: một hàm dùng chung cho lượt chạy tay (POST /api/admin/health/delegation) và cron (PLAN-3/TK-34).
// Với mỗi subject (quản trị viên directory, mỗi hub enabled) và mỗi scope: xin token RIÊNG, mới (`fresh`, không cache), qua GoogleAuthService
// (cổng mạo danh chạy trước). Token bị bỏ ngay sau khi biết kết quả: không lưu, không log, không đưa vào kết quả hay thư cảnh báo.
// API chưa bật không lộ ở bước lấy token (token vẫn cấp được) nên mỗi (subject, API) có thêm một lời gọi đọc nhỏ bằng client sẵn có,
// chỉ khi token của đúng scope mà lời gọi đó dùng đã qua, để lỗi token của scope khác không bị gán cho API.
@Injectable()
export class DelegationCheckService {
  private readonly logger: Logger = createLogger().child({ component: 'delegation-check' });

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    private readonly incidents: DelegationIncidentRepository,
    // Quản trị viên directory đọc từ google.directory_admin; không có cấu hình thì cũng không chạy được.
    @Optional() @Inject(CONFIG) private readonly config?: AppConfig,
    // Google chưa nối vào AppModule (PLAN-3/TK-51): thiếu thì `available` là false và route trả 501.
    @Optional() private readonly auth?: GoogleAuthService,
    @Optional() private readonly directory?: DirectoryClient,
    @Optional() private readonly gmail?: GmailMailClient,
    // Thiếu khóa cấu hình alerts thì không có bộ gửi: sự cố vẫn được ghi, thư chưa gửi (cùng cách của AlertIncidentService).
    @Optional() private readonly sender?: AlertSender,
  ) {}

  get available(): boolean {
    return this.config !== undefined && this.auth !== undefined && this.directory !== undefined && this.gmail !== undefined;
  }

  async run(): Promise<{ results: DelegationCheckResult[] }> {
    const auth = this.auth;
    if (this.config === undefined || auth === undefined || this.directory === undefined || this.gmail === undefined) throw new Error('DelegationCheckService: Google chưa được nối');
    const hubs = await this.pool.query<{ id: string; address: string }>("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
    const targets: Target[] = [
      { subject: this.config.google.directory_admin, scopes: DIRECTORY_ADMIN_SCOPES },
      ...hubs.rows.map((hub) => ({ subject: hub.address, hubId: hub.id, scopes: HUB_SCOPES })),
    ];

    // Từng subject, từng scope một (SPEC-2/R-16).
    const tokens = new Map<Target, Map<GoogleScope, TokenOutcome>>();
    for (const target of targets) {
      const outcomes = new Map<GoogleScope, TokenOutcome>();
      for (const { scope } of target.scopes) {
        outcomes.set(scope, await this.requestToken(auth, target.subject, scope));
      }
      tokens.set(target, outcomes);
    }
    const authorizedElsewhere = [...tokens.values()].some((outcomes) => [...outcomes.values()].some((outcome) => outcome.ok));

    const results: DelegationCheckResult[] = [];
    for (const target of targets) {
      const outcomes = tokens.get(target)!;
      const probes = new Map<ApiName, unknown>();
      for (const { scope, api } of target.scopes) {
        const outcome = outcomes.get(scope)!;
        let failure: { error: unknown; api?: ApiName } | undefined = outcome.ok ? undefined : { error: outcome.error };
        if (outcome.ok) {
          const probeError = await this.probe(target, api, outcomes, probes);
          if (probeError !== undefined) failure = { error: probeError.error, api };
        }
        results.push(this.resultOf(target, scope, failure, authorizedElsewhere));
      }
    }
    await this.report(results);
    return { results };
  }

  private async requestToken(auth: GoogleAuthService, mailbox: string, scope: GoogleScope): Promise<TokenOutcome> {
    try {
      // Token chỉ sống trong lời gọi này; chỉ biết xin được hay không.
      await auth.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox, scope, fresh: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  // Một lời gọi đọc cho mỗi (subject, API), nhớ kết quả cho các scope còn lại của API đó. Calendar và Drive chưa có client nên chỉ kiểm token.
  private async probe(target: Target, api: ApiName, outcomes: Map<GoogleScope, TokenOutcome>, memo: Map<ApiName, unknown>): Promise<{ error: unknown } | undefined> {
    const call = this.probeFor(target, api);
    if (call === undefined) return undefined;
    // Chỉ chạy khi token của chính scope mà lời gọi dùng đã qua.
    if (outcomes.get(call.scope)?.ok !== true) return undefined;
    if (!memo.has(api)) {
      try {
        await call.run();
        memo.set(api, undefined);
      } catch (error) {
        memo.set(api, call.tolerate?.(error) ? undefined : { error });
      }
    }
    return memo.get(api) as { error: unknown } | undefined;
  }

  private probeFor(target: Target, api: ApiName): { scope: GoogleScope; run: () => Promise<unknown>; tolerate?: (error: unknown) => boolean } | undefined {
    const flow = GOOGLE_FLOW.hub;
    switch (api) {
      case API_NAMES.adminSdk:
        return { scope: GOOGLE_SCOPES.directory_user_readonly, run: () => this.directory!.getUser(flow, target.subject) };
      case API_NAMES.groupsSettings:
        // Địa chỉ này không phải group: 404 nghĩa là API đã bật và trả lời được.
        return { scope: GOOGLE_SCOPES.groups_settings, run: () => this.directory!.getGroupSettings(flow, target.subject), tolerate: (error) => error instanceof GoogleNotFoundError };
      case API_NAMES.gmail:
        return { scope: GOOGLE_SCOPES.gmail_modify, run: () => this.gmail!.listSendAs({ flow, mailbox: target.subject }) };
      default:
        return undefined;
    }
  }

  private resultOf(target: Target, scope: GoogleScope, failure: { error: unknown; api?: ApiName } | undefined, authorizedElsewhere: boolean): DelegationCheckResult {
    const base = { subject: target.subject, scope, ...(target.hubId === undefined ? {} : { hubId: target.hubId }) };
    if (failure === undefined) return { ...base, ok: true, explanation: null };
    const explanation = explainGoogleFailure(failure.error, { authorizedElsewhere, mailbox: target.subject, scope }, failure.api);
    // Log chỉ mang scope và loại lỗi: không địa chỉ, không thân phản hồi, không token.
    this.logger.warn({ scope, kind: classifyGoogleFailure(failure.error, { authorizedElsewhere }).kind }, 'Delegation health check failed');
    return { ...base, ok: false, explanation: explanation.text, kind: explanation.kind };
  }

  // Sự cố theo khóa (DM-46): chỉ lỗi mới mở sự cố mới mới vào thư; lượt sau cùng lỗi thì không gửi lại, cặp đã đạt thì đóng sự cố.
  // Một thư cho cả lượt. Lỗi ghi sự cố hay gửi thư chỉ ghi log, không làm mất kết quả của lượt kiểm.
  private async report(results: DelegationCheckResult[]): Promise<void> {
    try {
      const now = this.clock.now();
      const fresh: DelegationCheckResult[] = [];
      for (const result of results) {
        const kind = result.hubId === undefined ? 'environment' : 'hub';
        const subject = result.hubId ?? DIRECTORY_ADMIN_INCIDENT_SUBJECT;
        if (result.ok) await this.incidents.resolve(kind, subject, result.scope, now);
        else if (await this.incidents.open(kind, subject, result.scope, now)) fresh.push(result);
      }
      if (fresh.length === 0) return;
      if (this.sender === undefined) {
        this.logger.warn('Chưa cấu hình bộ gửi cảnh báo (AlertSender): sự cố đã ghi, chưa gửi thư');
        return;
      }
      await this.sender.send({
        subject: `Cảnh báo health check delegation: ${fresh.length} lỗi mới`,
        text: fresh.map((result) => `${result.subject} | ${result.scope}: ${result.explanation}`).join('\n\n'),
      });
    } catch (error) {
      this.logger.error({ err: error }, 'Không xử lý được cảnh báo health check delegation');
    }
  }
}
