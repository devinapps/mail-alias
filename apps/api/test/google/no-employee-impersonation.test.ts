import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import { ScopeCheckService } from '../../src/google/scope-check.service';
import { TokenProvider } from '../../src/google/token-provider';

const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const HUBS = [
  { id: 'hub-a', address: 'hub-a@inapps.net' },
  { id: 'hub-b', address: 'hub-b@inapps.net' },
];
const ADMIN = 'admin@inapps.net';
const LOCKED_EMPLOYEE = 'nhanvien@inapps.net';

describe('không mạo danh hộp thư nhân viên (SPEC-4/R-06, DSN-1/RZ-82)', () => {
  it('SPEC-4/AC-19 hộp thư một nhân viên không phải hub bị khóa: kiểm scope và route thử Gmail trên mọi hub vẫn đạt, subject đã mạo danh chỉ gồm hub và quản trị viên directory', async () => {
    const subjects = new Set<string>();
    const gmailCalls: string[] = [];
    const doFetch = (async (url: string | URL, init?: RequestInit) => {
      const href = String(url);
      if (href.includes(':signJwt')) {
        const { payload } = JSON.parse(String(init?.body)) as { payload: string };
        return new Response(JSON.stringify({ signedJwt: Buffer.from(payload).toString('base64url') }), { status: 200 });
      }
      if (href.includes('/token')) {
        const assertion = new URLSearchParams(String(init?.body)).get('assertion')!;
        const { sub } = JSON.parse(Buffer.from(assertion, 'base64url').toString('utf8')) as { sub: string };
        subjects.add(sub);
        // Hộp thư nhân viên bị khóa: Google từ chối mạo danh nó.
        if (sub === LOCKED_EMPLOYEE) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
        return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
      }
      gmailCalls.push(href);
      return new Response(JSON.stringify({ sendAs: [] }), { status: 200 });
    }) as typeof fetch;
    const logger = createLogger({ level: 'silent' });
    const gate = new ImpersonationGate({ logger, hubAddresses: () => HUBS.map((hub) => hub.address), directoryAdmin: ADMIN, probeMailboxes: [], linkedMailboxes: [] });
    const auth = new GoogleAuthService(gate, new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'fed', logger, fetch: doFetch }));
    const gmail = new GmailMailClient(auth, { baseUrl: 'https://gmail.test', fetch: doFetch });
    const service = new ScopeCheckService({ query: async () => ({ rows: HUBS }) } as never, auth, gmail, undefined, { now: () => new Date() });

    const results = await service.run();

    for (const hub of HUBS) {
      const ofHub = results.filter((result) => result.hub === hub.address);
      expect(ofHub.length).toBeGreaterThan(0);
      expect(ofHub.every((result) => result.ok)).toBe(true);
    }
    // Route thử Gmail chạy trên mọi hub.
    expect(gmailCalls).toHaveLength(HUBS.length);
    expect([...subjects].every((sub) => sub === ADMIN || HUBS.some((hub) => hub.address === sub))).toBe(true);
    expect(subjects.has(LOCKED_EMPLOYEE)).toBe(false);
  });
});
