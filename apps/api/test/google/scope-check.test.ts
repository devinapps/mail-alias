import { Cron } from 'croner';
import { describe, expect, it } from 'vitest';
import type { AlertIncidentRepository } from '../../src/alerts/alert-incident.repository';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import type { AlertSender } from '../../src/alerts/alert-sender';
import { createLogger } from '../../src/common/logging/logger';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import { ScopeCheckService } from '../../src/google/scope-check.service';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { TokenProvider } from '../../src/google/token-provider';
import { ScopeCheckJob } from '../../src/jobs/commands/scope-check';

const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const HUBS = [
  { id: 'hub-a', address: 'hub-a@inapps.net' },
  { id: 'hub-b', address: 'hub-b@inapps.net' },
];
const ADMIN = 'admin@inapps.net';
const GMAIL_SCOPES: string[] = [GOOGLE_SCOPES.gmail_modify, GOOGLE_SCOPES.gmail_settings_sharing, GOOGLE_SCOPES.gmail_send];

// Google giả: signJwt trả payload làm JWT, đổi token từ chối scope đã gỡ khỏi delegation bằng 400 unauthorized_client.
function fakeGoogle(options: { revoked: () => Set<string>; lockedSubjects?: Set<string> }) {
  const exchanges: { sub: string; scope: string }[] = [];
  const doFetch = (async (url: string | URL, init?: RequestInit) => {
    const href = String(url);
    if (href.includes(':signJwt')) {
      const { payload } = JSON.parse(String(init?.body)) as { payload: string };
      return new Response(JSON.stringify({ signedJwt: Buffer.from(payload).toString('base64url') }), { status: 200 });
    }
    const assertion = new URLSearchParams(String(init?.body)).get('assertion')!;
    const claims = JSON.parse(Buffer.from(assertion, 'base64url').toString('utf8')) as { sub: string; scope: string };
    exchanges.push(claims);
    if (options.lockedSubjects?.has(claims.sub)) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    if (options.revoked().has(claims.scope)) return new Response(JSON.stringify({ error: 'unauthorized_client' }), { status: 400 });
    return new Response(JSON.stringify({ access_token: `tok-${exchanges.length}`, expires_in: 3600 }), { status: 200 });
  }) as typeof fetch;
  return { doFetch, exchanges };
}

function buildAuth(doFetch: typeof fetch) {
  const logger = createLogger({ level: 'silent' });
  const gate = new ImpersonationGate({ logger, hubAddresses: () => HUBS.map((hub) => hub.address), directoryAdmin: ADMIN, probeMailboxes: [], linkedMailboxes: [] });
  const tokens = new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'fed', logger, fetch: doFetch });
  return new GoogleAuthService(gate, tokens);
}

const hubPool = { query: async () => ({ rows: HUBS }) };

describe('scope-check (DSN-1/API-93, SPEC-4/R-06)', () => {
  it('SPEC-4/AC-18 scope Gmail gỡ khỏi delegation lúc 10:00: lỗi Gmail ở từng hub kèm "scope chưa ủy quyền", không dùng token cache, thư nêu "Gmail" trước 10:15:00', async () => {
    const revoked = new Set<string>();
    const google = fakeGoogle({ revoked: () => revoked });
    const auth = buildAuth(google.doFetch);
    // Token Gmail đã nằm trong cache từ trước 10:00.
    for (const hub of HUBS) await auth.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: hub.address, scope: GOOGLE_SCOPES.gmail_modify });

    // 10:00: owner gỡ scope Gmail khỏi delegation.
    for (const scope of GMAIL_SCOPES) revoked.add(scope);
    let now = new Date('2026-11-07T10:00:00Z');
    const clock = { now: () => now };
    const mails: { subject: string; text: string; at: Date }[] = [];
    const sender = { send: async (content: { subject: string; text: string }) => (mails.push({ ...content, at: clock.now() }), true) } as unknown as AlertSender;
    const opened = new Set<string>();
    const repository = {
      open: async (kind: string, subject: string, check: string) => (opened.has(`${kind}${subject}${check}`) ? false : (opened.add(`${kind}${subject}${check}`), true)),
      resolveOpen: async () => null,
      hubAddress: async (id: string) => HUBS.find((hub) => hub.id === id)?.address ?? null,
    } as unknown as AlertIncidentRepository;
    const incidents = new AlertIncidentService(repository, clock, sender);
    const service = new ScopeCheckService(hubPool as never, auth, undefined, incidents, clock);
    const job = new ScopeCheckJob(service);

    // Chu kỳ giám sát 15 phút: lượt kế tiếp sau 10:00 là 10:15:00.
    const next = new Cron(job.schedule, { timezone: 'UTC' }).nextRun(new Date('2026-11-07T10:00:00Z'));
    expect(next?.toISOString()).toBe('2026-11-07T10:15:00.000Z');
    now = next!;

    const exchangesBefore = google.exchanges.length;
    await job.run({ job: job.name, scheduledFor: now, logger: createLogger({ level: 'silent' }) });
    await incidents.settled();

    const results = service.lastResults;
    for (const hub of HUBS) {
      const gmail = results.filter((result) => result.hub === hub.address && GMAIL_SCOPES.includes(result.scope));
      expect(gmail).toHaveLength(3);
      for (const result of gmail) expect(result).toMatchObject({ ok: false, scopeName: 'Gmail', cause: 'scope chưa ủy quyền' });
      const others = results.filter((result) => result.hub === hub.address && !GMAIL_SCOPES.includes(result.scope));
      expect(others.every((result) => result.ok)).toBe(true);
    }
    // Không dùng token cache: mỗi (hub, scope) gọi Google lấy token mới, kể cả gmail.modify đã có trong cache.
    expect(google.exchanges.length - exchangesBefore).toBe(results.length);
    expect(mails.length).toBeGreaterThan(0);
    for (const mail of mails) {
      expect(mail.subject).toContain('Gmail');
      expect(mail.at.getTime()).toBeLessThanOrEqual(new Date('2026-11-07T10:15:00Z').getTime());
    }
    for (const hub of HUBS) expect(mails.some((mail) => mail.subject.includes(hub.address))).toBe(true);
  });
});
