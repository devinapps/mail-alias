import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Logger } from 'pino';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { AlertIncidentRepository, type IncidentKey } from './alert-incident.repository';
import { AlertSender } from './alert-sender';
import { createLogger } from '../common/logging/logger';

const NO_HUB_CHECK = 'no_hub';
const HUB_UNREACHABLE_CHECK = 'unreachable';
// SPEC-1/R-08 (a): tối đa một email mỗi giờ cho mỗi alias, mốc neo vào lần gửi trước (DSN-1/RZ-08).
const ACCOUNT_REMINDER_SECONDS = 3600;
// Chống lặp trong tiến trình: một cookie còn sống của alias mất hub không được bơm hai truy vấn ghi cho mỗi request. Cùng khóa trong khoảng này thì bỏ qua
// (đã được xử lý hoặc sẽ được xử lý bởi lượt trước); đồng hồ app, nên test đổi giờ vẫn thấy.
const DEDUPE_MS = 60_000;
const DEDUPE_MAX_ENTRIES = 10_000;

// DSN-1/CMP-10, DSN-1/RZ-08, SPEC-1/R-08: cảnh báo khi alias không có hub dùng được. Gửi SAU khi đã trả phản hồi (setImmediate), không bao giờ làm hỏng
// request: lỗi chỉ ghi log. Nhắc mỗi giờ và đóng sự cố hub theo SPEC-4/R-11 là việc của PLAN của SPEC-4, mở rộng cùng service này.
const incidentId = (key: IncidentKey): string => `${key.kind}:${key.subject}:${key.check}`;

@Injectable()
export class AlertIncidentService {
  private readonly pending = new Set<Promise<void>>();
  private readonly recent = new Map<string, number>();
  // Các việc cùng khóa chạy nối đuôi nhau: mở rồi đóng sự cố của một hub không được đảo thứ tự (đóng chạy trước mở thì sự cố mồ côi).
  private readonly tails = new Map<string, Promise<void>>();
  private readonly logger: Logger = createLogger().child({ component: 'alert-incident' });

  constructor(
    private readonly repository: AlertIncidentRepository,
    // Tùy chọn: JobsModule dựng độc lập (không có AuthModule cấp SESSION_CLOCK) thì dùng đồng hồ hệ thống.
    @Optional() @Inject(SESSION_CLOCK) private readonly clock: SessionClock = { now: () => new Date() },
    // Chưa nối vào AppModule: cần khóa cấu hình From và region của SES do owner chốt (AlertsModule.register). Thiếu thì chỉ ghi sự cố và log.
    @Optional() private readonly sender?: AlertSender,
  ) {}

  // (a) Alias không có hub: cảnh báo toàn vẹn dữ liệu nêu tên alias, tối đa một thư mỗi giờ cho mỗi alias.
  notifyNoHub(account: { id: string; address: string }): void {
    if (this.seenRecently(`account:${account.id}`)) return;
    this.schedule(`account:${account.id}`, async () => {
      const now = this.clock.now();
      const send =
        (await this.repository.open('account', account.id, NO_HUB_CHECK, now)) ||
        (await this.repository.claimRenotify('account', account.id, NO_HUB_CHECK, now, ACCOUNT_REMINDER_SECONDS));
      if (send) {
        await this.deliver({
          subject: `Cảnh báo toàn vẹn dữ liệu: alias ${account.address} không có hub dùng được`,
          text: `Alias ${account.address} đăng nhập hoặc gửi request nhưng không có hub dùng được (chưa gán, hub bị tắt hay bị gỡ). Cần admin kiểm tra.`,
        });
      }
    });
  }

  // (b) Hub mang dấu không truy cập được: cảnh báo theo sự cố của hub, mở một lần cho mỗi hub, không nêu tên alias.
  notifyHubUnreachable(hubId: string): void {
    if (this.seenRecently(`hub:${hubId}`)) return;
    this.schedule(`hub:${hubId}`, async () => {
      if (!(await this.repository.open('hub', hubId, HUB_UNREACHABLE_CHECK, this.clock.now()))) return;
      const address = (await this.repository.hubAddress(hubId)) ?? hubId;
      await this.deliver({
        subject: `Sự cố hub ${address}: hộp thư không truy cập được`,
        text: `Hub ${address} đang mang dấu không truy cập được; người dùng của hub nhận thông báo tạm thời không truy cập được.`,
      });
    });
  }

  // Hub hết mang dấu: đóng sự cố hub (DSN-1/RZ-08). Bỏ khóa chống lặp để lần đặt dấu kế tiếp, dù ngay sau đó, mở sự cố mới.
  resolveHubUnreachable(hubId: string): void {
    this.recent.delete(`hub:${hubId}`);
    this.schedule(`hub:${hubId}`, () => this.repository.resolve('hub', hubId, HUB_UNREACHABLE_CHECK, this.clock.now()));
  }

  // SPEC-4/R-11, DSN-1/RZ-87: mở sự cố theo khóa (hub hoặc tài khoản cùng bước hoặc scope), started_at = lúc lỗi đầu tiên. Chỉ lời gọi chèn được dòng mới gửi
  // thư bắt đầu, ngay, không await trong request; request và lượt kiểm sau của sự cố đang mở không tạo thư (không thư theo từng request hay từng lượt kiểm).
  openIncident(key: IncidentKey, startedAt: Date): void {
    const id = incidentId(key);
    if (this.seenRecently(id)) return;
    this.schedule(id, async () => {
      if (!(await this.repository.open(key.kind, key.subject, key.check, startedAt))) return;
      await this.deliver(await this.content(key, 'bắt đầu', startedAt));
    });
  }

  // DSN-1/RZ-87: sự cố hết thì đặt resolved_at và gửi thư hết (chỉ khi thật sự đóng một sự cố đang mở). Bỏ khóa chống lặp để lần lỗi kế tiếp mở sự cố mới.
  resolveIncident(key: IncidentKey): void {
    const id = incidentId(key);
    this.recent.delete(id);
    this.schedule(id, async () => {
      const startedAt = await this.repository.resolveOpen(key, this.clock.now());
      if (startedAt) await this.deliver(await this.content(key, 'đã hết', startedAt));
    });
  }

  // DSN-1/RZ-87: lượt nhắc của job mỗi phút, mốc neo vào started_at. Lượt đã thử vẫn được tính; lỗi gửi chỉ ghi log.
  async sendDueReminders(): Promise<void> {
    const due = await this.repository.claimDueReminders(this.clock.now(), { kind: 'account', check: NO_HUB_CHECK });
    for (const incident of due) {
      try {
        await this.deliver(await this.content(incident, 'nhắc lại', incident.startedAt));
      } catch (error) {
        this.logger.error({ err: error }, 'Không gửi được thư nhắc sự cố');
      }
    }
  }

  private async content(key: IncidentKey, phase: string, startedAt: Date): Promise<{ subject: string; text: string }> {
    const label = key.kind === 'hub' ? `hub ${(await this.repository.hubAddress(key.subject)) ?? key.subject}` : `${key.kind} ${key.subject}`;
    return {
      subject: `Sự cố ${label} (${key.check}): ${phase}`,
      text: `Sự cố ${label}, bước ${key.check}, bắt đầu lúc ${startedAt.toISOString()}: ${phase}.`,
    };
  }

  // Chờ mọi cảnh báo đang chờ gửi xong (dùng trong test).
  async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  private async deliver(content: { subject: string; text: string }): Promise<void> {
    if (!this.sender) {
      this.logger.warn('Chưa cấu hình bộ gửi cảnh báo (AlertSender): sự cố đã ghi, chưa gửi thư');
      return;
    }
    await this.sender.send(content);
  }

  private seenRecently(key: string): boolean {
    const now = this.clock.now().getTime();
    const last = this.recent.get(key);
    if (last !== undefined && now - last >= 0 && now - last < DEDUPE_MS) return true;
    if (this.recent.size >= DEDUPE_MAX_ENTRIES) {
      for (const [entry, at] of this.recent) if (Math.abs(now - at) >= DEDUPE_MS) this.recent.delete(entry);
      if (this.recent.size >= DEDUPE_MAX_ENTRIES) this.recent.clear();
    }
    this.recent.set(key, now);
    return false;
  }

  private schedule(key: string, task: () => Promise<void>): void {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const job: Promise<void> = previous
      .then(() => new Promise<void>((resolve) => setImmediate(resolve)))
      .then(task)
      .catch((error: unknown) => this.logger.error({ err: error }, 'Không xử lý được cảnh báo sự cố'))
      .finally(() => {
        this.pending.delete(job);
        if (this.tails.get(key) === job) this.tails.delete(key);
      });
    this.tails.set(key, job);
    this.pending.add(job);
  }
}
