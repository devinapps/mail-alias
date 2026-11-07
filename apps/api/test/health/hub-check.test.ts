import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import type { GoogleAuthService } from '../../src/google/google-auth.service';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { HubReachabilityModule } from '../../src/health/health.module';
import { HubCheckService, type HubProbe } from '../../src/health/hub-check.service';
import { HubReachabilityService } from '../../src/health/hub-reachability.service';
import { seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

// Google giả: từng hub, từng bước lỗi hay đạt ở lượt kế tiếp.
interface Failures {
  impersonation: Set<string>;
  gmail: Set<string>;
  calendar: Set<string>;
  drive: Set<string>;
}

describe('HubCheckService.runHubCheck (SPEC-4/R-12, DSN-1/RZ-88, DSN-1/RZ-37)', () => {
  let harness: Harness;
  let pool: Pool;
  let alerts: AlertIncidentService;
  let clock: { now(): Date };
  let service: HubCheckService;
  const original = { now: undefined as undefined | (() => Date) };
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();
  const fail: Failures = { impersonation: new Set(), gmail: new Set(), calendar: new Set(), drive: new Set() };
  const scopes: string[] = [];
  // Token giả mang địa chỉ hộp thư để bước đọc biết hub nào.
  const thrower = (set: Set<string>) => async (token: string) => {
    if (set.has(token)) throw new Error('google lỗi');
  };

  beforeAll(async () => {
    harness = await startHarness([HubReachabilityModule]);
    pool = harness.pool;
    alerts = harness.app.get(AlertIncidentService, { strict: false });
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
    const auth = {
      getAccessToken: async (request: { mailbox: string; scope: string; fresh?: boolean }) => {
        scopes.push(request.scope);
        expect(request.fresh).toBe(true);
        if (fail.impersonation.has(request.mailbox)) throw new Error('mạo danh lỗi');
        return request.mailbox;
      },
    } as unknown as GoogleAuthService;
    const probe: HubProbe = { gmail: thrower(fail.gmail), calendar: thrower(fail.calendar), drive: thrower(fail.drive) };
    service = new HubCheckService(harness.app.get(HubReachabilityService, { strict: false }), alerts, clock, auth, probe);
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    original.now = clock.now;
    await pool.query('DELETE FROM alert_incident');
    send.mockReset().mockResolvedValue(true);
    (alerts as unknown as { sender: unknown }).sender = { send };
    for (const set of Object.values(fail)) set.clear();
    scopes.length = 0;
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const run = async (time: string, hub: { id: string; address: string }, kind: 'scheduled' | 'manual') => {
    const when = T(time);
    clock.now = () => when;
    await service.runHubCheck(hub, kind);
    await alerts.settled();
  };
  const hubOf = async (fields: Record<string, unknown> = {}) => {
    const id = await seedHub(pool, fields);
    const { rows } = await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [id]);
    return { id, address: rows[0]!.address };
  };
  const marked = async (hubId: string) =>
    (await pool.query<{ unreachable_since: Date | null }>('SELECT unreachable_since FROM hub WHERE id = $1', [hubId])).rows[0]!.unreachable_since;
  const openIncidents = async (hubId: string) =>
    (await pool.query<{ check_name: string }>("SELECT check_name FROM alert_incident WHERE subject_kind = 'hub' AND subject = $1 AND resolved_at IS NULL", [hubId])).rows.map(
      (row) => row.check_name,
    );

  it('SPEC-4/AC-131 H1 lỗi lịch một lượt, H2 lỗi Gmail một lượt rồi đạt: không hub nào bị đánh dấu, vẫn có cảnh báo lỗi lịch của H1', async () => {
    const h1 = await hubOf();
    const h2 = await hubOf();
    fail.calendar.add(h1.address);
    fail.gmail.add(h2.address);
    await run('10:00:00', h1, 'scheduled');
    await run('10:00:00', h2, 'scheduled');
    fail.calendar.clear();
    fail.gmail.clear();
    await run('10:15:00', h1, 'scheduled');
    await run('10:15:00', h2, 'scheduled');

    expect(await marked(h1.id)).toBeNull();
    expect(await marked(h2.id)).toBeNull();
    expect(send.mock.calls.some(([content]) => content.subject.includes('đọc lịch') && content.subject.includes(h1.address) && content.subject.includes('bắt đầu'))).toBe(true);
    // Chỉ scope readonly cho Calendar và Drive.
    expect(scopes).toContain(GOOGLE_SCOPES.calendar_readonly);
    expect(scopes).toContain(GOOGLE_SCOPES.drive_readonly);
    expect(scopes).not.toContain(GOOGLE_SCOPES.calendar);
    expect(scopes).not.toContain(GOOGLE_SCOPES.drive_file);
  });

  it('SPEC-4/AC-133 mạo danh H3 thất bại một lượt: đặt dấu ngay ở lượt đó', async () => {
    const h3 = await hubOf();
    fail.impersonation.add(h3.address);
    await run('11:00:00', h3, 'scheduled');
    expect(await marked(h3.id)).toEqual(T('11:00:00'));
  });

  it('SPEC-4/AC-139 H2 mang dấu, lượt tay mạo danh và Gmail đạt, lịch lỗi: gỡ dấu, vẫn có cảnh báo lịch', async () => {
    const h2 = await hubOf({ unreachable_since: T('09:00:00'), gmail_fail_streak: 2 });
    fail.calendar.add(h2.address);
    await run('12:00:00', h2, 'manual');
    expect(await marked(h2.id)).toBeNull();
    expect(await openIncidents(h2.id)).toContain('đọc lịch');
    expect(send.mock.calls.some(([content]) => content.subject.includes('đọc lịch'))).toBe(true);
  });
});
