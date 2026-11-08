import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { AlertIncidentRepository } from '../../src/alerts/alert-incident.repository';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import type { AlertSender } from '../../src/alerts/alert-sender';
import type { HostMetrics } from '../../src/alerts/host-metrics';
import { ResourceAlertRepository } from '../../src/alerts/resource-alert.repository';
import { ResourceAlertCounter } from '../../src/alerts/resource-alert.state';
import { createLogger } from '../../src/common/logging/logger';
import { ResourceAlertJob } from '../../src/jobs/resource-alert.job';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);
const MINUTE = 60_000;
interface Mail {
  subject: string;
  text: string;
  at: Date;
}
type Values = (at: Date) => { cpu: number | null; memory: number | null };

// Một môi trường: CSDL riêng (resource_alert_state một dòng mỗi chỉ số).
interface Env {
  db: TestDatabase;
  pool: Pool;
}

const openEnv = async (): Promise<Env> => {
  const db = await createTestDatabase();
  const pool = new Pool({ connectionString: db.connectionUri });
  await runMigrations(pool);
  return { db, pool };
};

// Chạy job resource-alert ở mỗi mốc phút từ `from` tới `to` (đồng hồ giả); `reminders` thì job nhắc sự cố cũng chạy mỗi phút, cùng hộp thư giả.
const runMinutes = async (env: Env, name: string, mails: Mail[], from: string, to: string, values: Values, reminders = false) => {
  let now = T(from);
  const sender = {
    send: async (content: { subject: string; text: string }) => {
      mails.push({ ...content, at: now });
      return true;
    },
  };
  const metrics: HostMetrics = { cpu: async () => values(now).cpu, memory: async () => values(now).memory };
  const job = new ResourceAlertJob(new ResourceAlertCounter(new ResourceAlertRepository(env.pool), name, sender), metrics);
  const incidents = new AlertIncidentService(new AlertIncidentRepository(env.pool), { now: () => now }, sender as unknown as AlertSender);
  for (; now.getTime() <= T(to).getTime(); now = new Date(now.getTime() + MINUTE)) {
    await job.run({ job: job.name, scheduledFor: now, logger: createLogger() });
    if (reminders) await incidents.sendDueReminders();
  }
};

const about = (mails: Mail[], word: string) => mails.filter((m) => m.subject.toLowerCase().includes(word.toLowerCase()));

describe('job resource-alert (SPEC-4/R-24, DSN-1/RZ-100)', () => {
  let production: Env;
  let staging: Env;

  beforeAll(async () => {
    [production, staging] = await Promise.all([openEnv(), openEnv()]);
  }, 240_000);
  afterAll(async () => {
    for (const env of [production, staging]) {
      await env?.pool.end();
      await env?.db.drop();
    }
  });
  beforeEach(async () => {
    for (const env of [production, staging]) {
      await env.pool.query('DELETE FROM alert_incident');
      await env.pool.query('DELETE FROM resource_alert_state');
    }
  });

  it('lịch mỗi phút, không chạy bù lúc khởi động', () => {
    const job = new ResourceAlertJob({} as ResourceAlertCounter, { cpu: async () => null, memory: async () => null });
    expect([job.name, job.schedule, job.catchUp]).toEqual(['resource-alert', '* * * * *', false]);
  });

  it('SPEC-4/AC-140 CPU 71 % lúc 10:00:00 tới 10:04:00: đúng một thư nêu CPU và production, không muộn hơn 10:09:00, chưa thư lúc 10:03:59', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '09:55:00', '10:03:00', (at) => ({ cpu: at >= T('10:00:00') ? 71 : 65, memory: 60 }));
    expect(mails).toHaveLength(0);
    await runMinutes(production, 'production', mails, '10:04:00', '10:09:00', () => ({ cpu: 71, memory: 60 }));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toContain('CPU');
    expect(mails[0]!.subject).toContain('production');
    expect(mails[0]!.at.getTime()).toBeLessThanOrEqual(T('10:09:00').getTime());
  });

  it('SPEC-4/AC-141 bộ nhớ 71 % lúc 10:00:00 tới 10:04:00: một thư nêu bộ nhớ và production, không thư CPU, chưa thư lúc 10:03:59', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '09:55:00', '10:03:00', (at) => ({ cpu: 60, memory: at >= T('10:00:00') ? 71 : 60 }));
    expect(mails).toHaveLength(0);
    await runMinutes(production, 'production', mails, '10:04:00', '10:09:00', () => ({ cpu: 60, memory: 71 }));
    expect(mails).toHaveLength(1);
    expect(about(mails, 'bộ nhớ')).toHaveLength(1);
    expect(mails[0]!.subject).toContain('production');
    expect(mails[0]!.at.getTime()).toBeLessThanOrEqual(T('10:09:00').getTime());
    expect(about(mails, 'CPU')).toHaveLength(0);
  });

  it('SPEC-4/AC-144 CPU 71 % từ 10:00:00 tới 12:30:00 rồi 60 %: đúng 4 thư CPU, thư hết sau lần đo 12:35:00', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '10:00:00', '13:30:00', (at) => ({ cpu: at <= T('12:30:00') ? 71 : 60, memory: 60 }), true);
    const cpu = about(mails, 'CPU');
    expect(cpu).toHaveLength(4);
    expect(mails).toHaveLength(4);
    expect(cpu[0]!.at.getTime()).toBeLessThanOrEqual(T('10:09:00').getTime());
    expect(cpu[2]!.at.getTime() - cpu[1]!.at.getTime()).toBe(3600_000);
    expect(cpu[3]!.subject).toContain('đã hết');
    expect(cpu[3]!.at).toEqual(T('12:35:00'));
  });

  it('SPEC-4/AC-148 CPU và bộ nhớ 71 % từ 10:00:00, CPU 60 % từ 10:30:00: hai thư bắt đầu riêng, chỉ chuỗi CPU kết thúc', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '10:00:00', '10:45:00', (at) => ({ cpu: at >= T('10:30:00') ? 60 : 71, memory: 71 }));
    const started = mails.filter((m) => m.subject.includes('bắt đầu'));
    expect(started).toHaveLength(2);
    expect(about(started, 'CPU')).toHaveLength(1);
    expect(about(started, 'bộ nhớ')).toHaveLength(1);
    for (const mail of started) {
      expect(mail.subject).toContain('production');
      expect(mail.at.getTime()).toBeLessThanOrEqual(T('10:09:00').getTime());
    }
    const ended = mails.filter((m) => m.subject.includes('đã hết'));
    expect(ended).toHaveLength(1);
    expect(ended[0]!.subject).toContain('CPU');
    expect(ended[0]!.at).toEqual(T('10:34:00'));
  });

  it('SPEC-4/AC-149 staging CPU 71 % và production 60 %: một thư nêu CPU và staging, không thư nêu production', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '09:55:00', '10:15:00', () => ({ cpu: 60, memory: 60 }));
    await runMinutes(staging, 'staging', mails, '09:55:00', '10:15:00', (at) => ({ cpu: at >= T('10:00:00') && at <= T('10:04:00') ? 71 : 65, memory: 60 }));
    const started = mails.filter((m) => m.subject.includes('bắt đầu'));
    expect(started).toHaveLength(1);
    expect(started[0]!.subject).toContain('CPU');
    expect(started[0]!.subject).toContain('staging');
    expect(started[0]!.at.getTime()).toBeLessThanOrEqual(T('10:09:00').getTime());
    expect(mails.filter((m) => `${m.subject} ${m.text}`.includes('production'))).toHaveLength(0);
  });

  it('không đọc được số liệu: lần đo null làm đứt chuỗi', async () => {
    const mails: Mail[] = [];
    await runMinutes(production, 'production', mails, '10:00:00', '10:08:00', (at) => ({ cpu: at.getTime() === T('10:04:00').getTime() ? null : 71, memory: 60 }));
    expect(mails).toHaveLength(0);
  });
});
