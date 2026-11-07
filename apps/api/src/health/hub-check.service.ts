import { Inject, Injectable, Optional } from '@nestjs/common';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { GoogleAuthService } from '../google/google-auth.service';
import { GOOGLE_FLOW } from '../google/google-flow';
import { GOOGLE_SCOPES, type GoogleScope } from '../google/scopes';
import { classifyGoogleFailure } from './google-error-explainer';
import { HubReachabilityService } from './hub-reachability.service';

export type HubCheckKind = 'scheduled' | 'manual';

// Một lời gọi đọc nhỏ cho mỗi API, với token do HubCheckService xin. Không dùng CalendarClient hay DriveClient vì chúng xin scope ghi.
export interface HubProbe {
  gmail(token: string): Promise<void>;
  calendar(token: string): Promise<void>;
  drive(token: string): Promise<void>;
}
export const HUB_PROBE = Symbol('HUB_PROBE');

const read = async (url: string, token: string): Promise<void> => {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Google trả ${response.status}`);
};
export const httpHubProbe: HubProbe = {
  gmail: (token) => read('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1', token),
  calendar: (token) => read('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1', token),
  drive: (token) => read('https://www.googleapis.com/drive/v3/files?pageSize=1', token),
};

// Tên bước trong khóa sự cố (DSN-1/DM-46 check_name) và trong thư cảnh báo.
export const HUB_CHECK_STEPS = { gmail: 'đọc mail', calendar: 'đọc lịch', drive: 'đọc Drive' } as const;

// SPEC-4/R-12, DSN-1/RZ-88, DSN-1/RZ-37: hàm duy nhất kiểm một hub, cho lượt tự động và lượt tay (SPEC-2/R-16). Mạo danh bằng token mới, đọc Gmail,
// liệt kê Calendar và Drive chỉ bằng scope readonly. Dấu và chuỗi lỗi Gmail đi qua HubReachabilityService.applyCheck, chung bộ đếm hub.gmail_fail_streak.
@Injectable()
export class HubCheckService {
  constructor(
    private readonly reachability: HubReachabilityService,
    private readonly alerts: AlertIncidentService,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Optional() private readonly auth?: GoogleAuthService,
    @Optional() @Inject(HUB_PROBE) private readonly probe: HubProbe = httpHubProbe,
  ) {}

  async runHubCheck(hub: { id: string; address: string }, kind: HubCheckKind): Promise<void> {
    const auth = this.auth;
    if (auth === undefined) throw new Error('HubCheckService: Google chưa được nối');
    const token = (scope: GoogleScope) => auth.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: hub.address, scope, fresh: true });
    const source = kind === 'manual' ? 'manual' : 'auto';

    // Mạo danh: token mới cho hộp thư hub. Gmail chưa có scope readonly trong GOOGLE_SCOPES nên dùng gmail.modify, chỉ để đọc.
    let gmailToken: string;
    try {
      gmailToken = await token(GOOGLE_SCOPES.gmail_modify);
    } catch (error) {
      // SPEC-4/R-12: mạo danh lỗi hay hub không tồn tại thì đặt dấu ngay.
      const hubExists = classifyGoogleFailure(error, { authorizedElsewhere: false }).kind !== 'user_missing_or_suspended';
      await this.reachability.applyCheck({ hubId: hub.id, source, impersonation: false, hubExists, gmail: false, calendar: false, drive: false });
      return;
    }
    const gmail = await this.step(hub.id, HUB_CHECK_STEPS.gmail, () => this.probe.gmail(gmailToken));
    const calendar = await this.step(hub.id, HUB_CHECK_STEPS.calendar, async () => this.probe.calendar(await token(GOOGLE_SCOPES.calendar_readonly)));
    const drive = await this.step(hub.id, HUB_CHECK_STEPS.drive, async () => this.probe.drive(await token(GOOGLE_SCOPES.drive_readonly)));
    // SPEC-4/R-12: lỗi Calendar hay Drive không đổi dấu; mạo danh và Gmail cùng đạt thì gỡ dấu, Gmail lỗi 2 lượt liên tiếp thì đặt.
    await this.reachability.applyCheck({ hubId: hub.id, source, impersonation: true, hubExists: true, gmail, calendar, drive });
  }

  // DSN-1/RZ-87: mỗi bước lỗi mở sự cố theo (hub, bước); bước đạt đóng sự cố đang mở của nó.
  private async step(hubId: string, check: string, run: () => Promise<void>): Promise<boolean> {
    const key = { kind: 'hub' as const, subject: hubId, check };
    try {
      await run();
      this.alerts.resolveIncident(key);
      return true;
    } catch {
      this.alerts.openIncident(key, this.clock.now());
      return false;
    }
  }
}
