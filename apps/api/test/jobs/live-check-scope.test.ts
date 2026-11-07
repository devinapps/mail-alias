import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AlertIncidentRepository } from '../../src/alerts/alert-incident.repository';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import type { AlertSender } from '../../src/alerts/alert-sender';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import { ScopeCheckService } from '../../src/google/scope-check.service';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { TokenProvider } from '../../src/google/token-provider';
import { createLiveCheckCommand } from '../../src/jobs/commands/live-check';
import { createGmailScopeGate } from '../../src/jobs/commands/scope-gate';
import { PostgresReleaseRepository } from '../../src/ops-cli/release/release.repository';
import { ReleaseStateMachine } from '../../src/ops-cli/release/release-state.machine';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const ORIGIN = 'https://mail.example.test';
const V1 = '00000000-0000-4000-8000-000000000001';
const V2 = '00000000-0000-4000-8000-000000000002';
const V2_SHA = 'b'.repeat(40);
const DIGEST = `sha256:${'a'.repeat(64)}`;
const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const H1 = 'h1@inapps.net';
const H2 = 'h2@inapps.net';
const GMAIL_SCOPES: string[] = [GOOGLE_SCOPES.gmail_modify, GOOGLE_SCOPES.gmail_settings_sharing, GOOGLE_SCOPES.gmail_send];

// Ba kiểm của SPEC-4/T-06 đạt cho v2.
const healthyFetch = (async (url: string | URL) => {
  const href = String(url);
  if (href.endsWith('/api/health/live')) return new Response(JSON.stringify({ status: 'ok', version: V2_SHA }), { status: 200 });
  if (href.endsWith('/api/auth/session')) return new Response(null, { status: 401 });
  if (href.endsWith('/config.json')) return new Response(JSON.stringify({ apiUrl: ORIGIN }), { status: 200 });
  return new Response(null, { status: 404 });
}) as typeof fetch;

// Google giả: từ chối (hộp thư, scope) đã gỡ khỏi delegation bằng 400 unauthorized_client; đếm mọi lần đổi token.
function fakeGoogle(revoked: Set<string>) {
  const exchanges: { sub: string; scope: string }[] = [];
  const doFetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes(':signJwt')) {
      const { payload } = JSON.parse(String(init?.body)) as { payload: string };
      return new Response(JSON.stringify({ signedJwt: Buffer.from(payload).toString('base64url') }), { status: 200 });
    }
    const assertion = new URLSearchParams(String(init?.body)).get('assertion')!;
    const claims = JSON.parse(Buffer.from(assertion, 'base64url').toString('utf8')) as { sub: string; scope: string };
    exchanges.push(claims);
    if (revoked.has(`${claims.sub} ${claims.scope}`)) return new Response(JSON.stringify({ error: 'unauthorized_client' }), { status: 400 });
    return new Response(JSON.stringify({ access_token: `tok-${exchanges.length}`, expires_in: 3600 }), { status: 200 });
  }) as typeof fetch;
  return { doFetch, exchanges };
}

describe('live-check nối kiểm scope (SPEC-4/R-06, DSN-1/API-92, DSN-1/RZ-82)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  const hubIds = new Map<string, string>();

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'live-check-scope-'));
    for (const file of ['0001_hub_account.sql', '0008_release.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await pool.query('DELETE FROM release');
    await pool.query('DELETE FROM hub');
    hubIds.clear();
    // v1 live; v2 vừa lên production (còn passed_staging cho tới khi pipeline ghi event deploy_production).
    await pool.query("INSERT INTO release (id, version_id, digest, state, run_id) VALUES ($1, $2, $3, 'live', '1')", [V1, 'a'.repeat(40), DIGEST]);
    await pool.query("INSERT INTO release (id, version_id, digest, state, run_id) VALUES ($1, $2, $3, 'passed_staging', '2')", [V2, V2_SHA, DIGEST]);
  });

  async function addHub(address: string, marked = false): Promise<void> {
    const { rows } = await pool.query<{ id: string }>(
      "INSERT INTO hub (address, state, unreachable_since) VALUES ($1, 'enabled', $2) RETURNING id",
      [address, marked ? new Date('2026-11-07T09:00:00Z') : null],
    );
    hubIds.set(address, rows[0].id);
  }

  // Một lần chạy `live-check production v2` với cổng scope thật (ScopeCheckService trên Google giả) và kho `release` thật.
  async function runLiveCheck(google: ReturnType<typeof fakeGoogle>) {
    const logger = createLogger({ level: 'silent' });
    const clock = { now: () => new Date('2026-11-07T10:00:00Z') };
    const mails: { subject: string; text: string }[] = [];
    const sender = { send: async (content: { subject: string; text: string }) => (mails.push(content), true) } as unknown as AlertSender;
    const opened = new Set<string>();
    const incidentRepository = {
      open: async (kind: string, subject: string, check: string) => !opened.has(`${kind}${subject}${check}`) && opened.add(`${kind}${subject}${check}`) !== undefined,
      resolveOpen: async () => null,
      hubAddress: async (id: string) => [...hubIds].find(([, hubId]) => hubId === id)?.[0] ?? null,
    } as unknown as AlertIncidentRepository;
    const incidents = new AlertIncidentService(incidentRepository, clock, sender);
    const gate = new ImpersonationGate({ logger, hubAddresses: () => [...hubIds.keys()], directoryAdmin: 'admin@inapps.net', probeMailboxes: [], linkedMailboxes: [] });
    const tokens = new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'fed', logger, fetch: google.doFetch });
    const service = new ScopeCheckService(pool, new GoogleAuthService(gate, tokens), undefined, incidents, clock);

    const out: string[] = [];
    const command = createLiveCheckCommand({
      logger,
      open: () => ({ store: new PostgresReleaseRepository(pool, logger), close: async () => undefined }),
      webOrigin: () => ORIGIN,
      fetch: healthyFetch,
      gmailScopeGate: createGmailScopeGate({ service, pool }),
    });
    const code = await command.run(['production', V2], { out: (line) => out.push(line), err: (line) => out.push(line) });
    await incidents.settled();
    return { code, out, mails };
  }

  // Bước của pipeline (PLAN-1/TK-43, TK-44): exit 0 là live_check_ok true, khác 0 là false.
  const machine = () => new ReleaseStateMachine(new PostgresReleaseRepository(pool, createLogger({ level: 'silent' })));
  const state = async (id: string) => (await pool.query<{ state: string }>('SELECT state FROM release WHERE id = $1', [id])).rows[0].state;

  it('SPEC-4/AC-92 kiểm live đạt, scope Gmail lỗi ở H1: exit 1, v2 ở live_check_failed, v1 vẫn live, thư nêu "Gmail" và "H1", không rollback', async () => {
    await addHub(H1);
    const google = fakeGoogle(new Set(GMAIL_SCOPES.map((scope) => `${H1} ${scope}`)));

    const { code, out, mails } = await runLiveCheck(google);
    await machine().apply(V2, { event: 'deploy_production', deploy_ok: true, live_check_ok: code === 0 });

    expect(code).toBe(1);
    expect(out).toContain('version: ok');
    expect(await state(V2)).toBe('live_check_failed');
    expect(await state(V1)).toBe('live');
    expect(mails.some((mail) => mail.subject.includes('Gmail') && mail.subject.includes(H1))).toBe(true);
  });

  it('SPEC-4/AC-123 kiểm live và Gmail đạt, Calendar lỗi: exit 0, v2 ở live, thư nêu "Calendar"', async () => {
    await addHub(H1);
    const google = fakeGoogle(new Set([`${H1} ${GOOGLE_SCOPES.calendar_readonly}`]));

    const { code, out, mails } = await runLiveCheck(google);
    await machine().apply(V2, { event: 'deploy_production', deploy_ok: true, live_check_ok: code === 0 });

    expect(code).toBe(0);
    expect(out.some((line) => line.includes('Calendar') && line.includes('cảnh báo'))).toBe(true);
    expect(await state(V2)).toBe('live');
    expect(mails.some((mail) => mail.subject.includes('Calendar'))).toBe(true);
  });

  it('SPEC-4/AC-124 v2 ở live_check_failed vì Gmail; ủy quyền lại rồi chạy lại kiểm live: token mới, đạt, v2 ở live', async () => {
    await addHub(H1);
    const revoked = new Set(GMAIL_SCOPES.map((scope) => `${H1} ${scope}`));
    const google = fakeGoogle(revoked);
    const first = await runLiveCheck(google);
    await machine().apply(V2, { event: 'deploy_production', deploy_ok: true, live_check_ok: first.code === 0 });
    expect(await state(V2)).toBe('live_check_failed');

    revoked.clear();
    const before = google.exchanges.length;
    const rerun = await runLiveCheck(google);
    await machine().apply(V2, { event: 'rerun_live_check', live_check_ok: rerun.code === 0 });

    expect(rerun.code).toBe(0);
    // Token mới: mỗi scope Gmail của H1 đổi token lại với Google, không dùng cache của lượt trước.
    for (const scope of GMAIL_SCOPES) {
      expect(google.exchanges.slice(before).some((claims) => claims.sub === H1 && claims.scope === scope)).toBe(true);
    }
    expect(await state(V2)).toBe('live');
    expect(await state(V1)).toBe('replaced');
  });

  it('SPEC-4/AC-138 H2 mang dấu "không truy cập được", Gmail đạt ở H1 và lỗi ở H2: v2 ở live, vẫn có thư cho H2', async () => {
    await addHub(H1);
    await addHub(H2, true);
    const google = fakeGoogle(new Set(GMAIL_SCOPES.map((scope) => `${H2} ${scope}`)));

    const { code, mails } = await runLiveCheck(google);
    await machine().apply(V2, { event: 'deploy_production', deploy_ok: true, live_check_ok: code === 0 });

    expect(code).toBe(0);
    expect(await state(V2)).toBe('live');
    expect(mails.some((mail) => mail.subject.includes(H2))).toBe(true);
  });
});
