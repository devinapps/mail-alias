import { Injectable } from '@nestjs/common';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { AlertIncidentService } from './alert-incident.service';

// DSN-1/RZ-87, CMP-13: cron mỗi phút gửi thư nhắc cho sự cố chưa hết tới mốc started_at + (k+1) giờ.
@Injectable()
export class IncidentReminderJob implements JobDefinition {
  readonly name = 'incident-reminder';
  readonly schedule = '* * * * *';
  // Lượt lỡ không cần bù: lượt kế tiếp tính lại mốc từ started_at và chỉ gửi một thư.
  readonly catchUp = false;

  constructor(private readonly incidents: AlertIncidentService) {}

  async run(_context: JobContext): Promise<void> {
    await this.incidents.sendDueReminders();
  }
}
