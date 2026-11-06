import { Injectable } from '@nestjs/common';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import type { Session, SessionReader } from '../common/guards/session.guard';
import { readSessionToken } from '../common/session-cookie';
import { SessionService } from './session.service';

// Cổng đọc phiên của SessionGuard (PLAN-1/TK-12): cookie phiên của app → băm → dòng `session` còn hạn. Mọi thứ khác là null (401).
@Injectable()
export class CookieSessionReader implements SessionReader {
  constructor(
    private readonly sessions: SessionService,
    private readonly alerts: AlertIncidentService,
  ) {}

  async read(request: object): Promise<Session | null> {
    const token = readSessionToken(request);
    if (token === undefined) return null;
    const live = await this.sessions.resolve(token);
    if (live === null) return null;
    // DSN-1/API-18, SPEC-1/R-08: alias đang có phiên mà mất hub dùng được thì 401 (không hub nào khác được dùng) kèm cảnh báo, gửi sau khi trả phản hồi.
    if (live.hub !== 'usable') {
      if (live.hub === 'no_hub') this.alerts.notifyNoHub({ id: live.accountId, address: live.address });
      else this.alerts.notifyHubUnreachable(live.hubId!);
      return null;
    }
    return { accountId: live.accountId, role: live.role, mustChangePassword: live.mustChangePassword, createdAt: live.createdAt };
  }
}
