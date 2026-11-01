import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DelegationCheckService, type DelegationCheckResult } from '../../src/health/delegation-check.service';
import { type ExplanationKind, explainGoogleFailure } from '../../src/health/google-error-explainer';
import { createLogger } from '../../src/common/logging/logger';
import { PG_POOL } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GoogleApiError, GoogleForbiddenError, GoogleNotFoundError } from '../../src/google/google-errors';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { GoogleTokenError, TokenProvider } from '../../src/google/token-provider';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-27, DSN-1/API-58, DSN-1/RZ-37, SPEC-2/R-16: health check delegation, từng subject và từng scope xin token riêng.
const ADMIN = BASE_CONFIG_VALUES.directoryAdmin;
const HUB_1 = testAddress('hub-1');
const HUB_2 = testAddress('hub-2');
const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const PASSWORD = 'Aa1!aaaa';
const GMAIL = GOOGLE_SCOPES.gmail_modify;

// Điểm cuối IAM Credentials và đổi JWT lấy token là hàm fetch giả đưa cho TokenProvider THẬT, nên lỗi tới đúng dạng mà GoogleTokenError mang
// (bước, mã HTTP, reason); Directory và Gmail đi tới FakeGoogle (HTTP thật). Token là chuỗi cố định theo hộp thư để FakeGoogle nhận ra người gọi.
interface TokenBehaviour {
  sign?: () => { status: number; body: unknown } | undefined;
  exchange?: (claims: { sub: string; scope: string }) => { status: number; body: unknown } | undefined;
}
const behaviour: TokenBehaviour = {};
const tokenFor = (mailbox: string): string => `tok-secret-${mailbox}`;

const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fakeTokenFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  const body = String(init?.body ?? '');
  if (url.endsWith(':signJwt')) {
    const failed = behaviour.sign?.();
    if (failed) return reply(failed.status, failed.body);
    const payload = (JSON.parse(body) as { payload: string }).payload;
    return reply(200, { keyId: 'k1', signedJwt: `hdr.${Buffer.from(payload).toString('base64url')}.sig` });
  }
  const assertion = new URLSearchParams(body).get('assertion') as string;
  const claims = JSON.parse(Buffer.from(assertion.split('.')[1]!, 'base64url').toString('utf8')) as { sub: string; scope: string };
  const failed = behaviour.exchange?.(claims);
  if (failed) return reply(failed.status, failed.body);
  return reply(200, { access_token: tokenFor(claims.sub), expires_in: 3600, token_type: 'Bearer' });
};

const fake = new FakeGoogle();

@Global()
@Module({
  providers: [
    {
      provide: ImpersonationGate,
      inject: [PG_POOL],
      useFactory: (pool: Pool) =>
        new ImpersonationGate({
          logger: createLogger(),
          hubAddresses: async () => (await pool.query<{ address: string }>('SELECT address FROM hub')).rows.map((row) => row.address),
          directoryAdmin: ADMIN,
          probeMailboxes: [BASE_CONFIG_VALUES.probeMailbox],
          linkedMailboxes: [],
        }),
    },
    {
      provide: TokenProvider,
      useFactory: () => new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'federated-secret', logger: createLogger(), fetch: fakeTokenFetch }),
    },
    GoogleAuthService,
    { provide: DirectoryClient, inject: [GoogleAuthService], useFactory: (auth: GoogleAuthService) => new DirectoryClient(auth, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl }) },
    { provide: GmailMailClient, inject: [GoogleAuthService], useFactory: (auth: GoogleAuthService) => new GmailMailClient(auth, { baseUrl: fake.baseUrl }) },
  ],
  exports: [GoogleAuthService, DirectoryClient, GmailMailClient],
})
class GoogleStubModule {}

describe('health check delegation (DSN-1/API-58, SPEC-2/R-16)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: DelegationCheckService;
  let cookie: string;
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([GoogleStubModule]);
    pool = harness.pool;
    service = harness.app.get(DelegationCheckService, { strict: false });
    (service as unknown as { sender: unknown }).sender = { send };
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    expect(login.status).toBe(200);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });

  beforeEach(async () => {
    behaviour.sign = undefined;
    behaviour.exchange = undefined;
    fake.reset();
    send.mockReset().mockResolvedValue(true);
    await pool.query('DELETE FROM alert_incident');
    await pool.query('DELETE FROM hub');
    await seedHub(pool, { address: HUB_1 });
    await seedHub(pool, { address: HUB_2 });
    fake.addUser(ADMIN, { isAdmin: true });
    fake.addMailbox(HUB_1, { token: tokenFor(HUB_1) });
    fake.addMailbox(HUB_2, { token: tokenFor(HUB_2) });
  });

  const failing = (results: DelegationCheckResult[]) => results.filter((entry) => !entry.ok);
  const alertText = (index = 0): string => {
    const content = send.mock.calls[index]![0];
    return `${content.subject}\n${content.text}`;
  };

  it('mọi subject và mọi scope đạt thì không lỗi và không cảnh báo, mỗi cặp một token riêng', async () => {
    const { results } = await service.run();
    expect(results).toHaveLength(4 + 5 * 2);
    expect(failing(results)).toEqual([]);
    expect(results.map((entry) => entry.subject)).toEqual(expect.arrayContaining([ADMIN, HUB_1, HUB_2]));
    expect(new Set(results.map((entry) => `${entry.subject} ${entry.scope}`)).size).toBe(results.length);
    // Hai scope mới của owner nằm trong danh sách kiểm.
    const scopes = results.map((entry) => entry.scope);
    expect(scopes).toContain(GOOGLE_SCOPES.directory_user);
    expect(scopes).toContain(GOOGLE_SCOPES.gmail_settings_sharing);
    expect(send).not.toHaveBeenCalled();
  });

  it('SPEC-2/AC-49 scope Gmail bị gỡ khỏi delegation: kết quả lỗi nêu đúng scope Gmail, nguyên nhân scope chưa ủy quyền và cách sửa, vận hành nhận cảnh báo', async () => {
    behaviour.exchange = ({ scope }) => (scope === GMAIL ? { status: 400, body: { error: 'unauthorized_client' } } : undefined);
    const { results } = await service.run();
    const bad = failing(results);
    expect(bad.map((entry) => [entry.subject, entry.scope]).sort()).toEqual(
      [
        [HUB_1, GMAIL],
        [HUB_2, GMAIL],
      ].sort(),
    );
    for (const entry of bad) {
      expect(entry.explanation).toContain('thiếu scope');
      expect(entry.explanation).toContain(GMAIL);
      expect(entry.explanation).toContain('chưa được ủy quyền');
      expect(entry.explanation).toContain('Cách sửa');
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(alertText()).toContain(GMAIL);
    expect(alertText()).toContain(HUB_1);
    // Scope còn lại của hub vẫn đạt: mỗi scope một token riêng, lỗi một scope không kéo scope khác.
    expect(results.filter((entry) => entry.subject === HUB_1 && entry.ok)).toHaveLength(4);
  });

  it('SPEC-2/AC-130 scope Directory được ủy quyền nhưng Admin SDK API chưa bật: kết quả nêu API chưa bật và cách bật, không gộp thành lỗi chung', async () => {
    fake.failNext('users.get', { status: 403, reason: 'accessNotConfigured', message: 'Admin SDK API has not been used in project 123 before or it is disabled.' });
    const { results } = await service.run();
    const bad = failing(results);
    expect(bad.map((entry) => entry.scope).sort()).toEqual([GOOGLE_SCOPES.directory_group, GOOGLE_SCOPES.directory_user, GOOGLE_SCOPES.directory_user_readonly].sort());
    for (const entry of bad) {
      expect(entry.subject).toBe(ADMIN);
      expect(entry.explanation).toContain('API chưa bật');
      expect(entry.explanation).toContain('Admin SDK API');
      expect(entry.explanation).toContain('Cách bật');
      expect(entry.explanation).not.toContain('thiếu scope');
      expect(entry.explanation).not.toContain('chưa phân loại');
    }
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('SPEC-2/AC-131 hộp thư hub-1 bị khóa trên Google: kết quả nêu user hub-1 bị khóa, không gộp thành lỗi chung', async () => {
    behaviour.exchange = ({ sub }) => (sub === HUB_1 ? { status: 400, body: { error: 'invalid_grant', error_description: 'Invalid email or User ID' } } : undefined);
    const { results } = await service.run();
    const bad = failing(results);
    expect(bad).toHaveLength(5);
    for (const entry of bad) {
      expect(entry.subject).toBe(HUB_1);
      expect(entry.explanation).toContain('user thiếu hoặc bị khóa');
      expect(entry.explanation).toContain(HUB_1);
      expect(entry.explanation).toContain('Cách sửa');
      expect(entry.explanation).not.toContain('chưa phân loại');
    }
    expect(results.filter((entry) => entry.subject === HUB_2).every((entry) => entry.ok)).toBe(true);
    expect(alertText()).toContain(HUB_1);
  });

  it('SPEC-2/AC-132 service identity thiếu role ký token: kết quả nêu thiếu role ký token và cách sửa', async () => {
    behaviour.sign = () => ({ status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Permission iam.serviceAccounts.signJwt is required' } } });
    const { results } = await service.run();
    expect(failing(results)).toHaveLength(results.length);
    for (const entry of results) {
      expect(entry.explanation).toContain('thiếu role ký token');
      expect(entry.explanation).toContain('Service Account Token Creator');
      expect(entry.explanation).toContain('Cách sửa');
    }
    // Một thư cho cả lượt, không phải một thư cho mỗi cặp.
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('không ủy quyền được scope nào thì nêu delegation chưa ủy quyền, khác với thiếu một scope', async () => {
    behaviour.exchange = () => ({ status: 400, body: { error: 'unauthorized_client' } });
    const { results } = await service.run();
    expect(failing(results)).toHaveLength(results.length);
    for (const entry of results) {
      expect(entry.explanation).toContain('delegation chưa ủy quyền');
      expect(entry.explanation).not.toContain('thiếu scope');
    }
  });

  it('cùng một sự cố chạy lần hai không gửi lặp; hết lỗi thì đóng sự cố, lỗi lại thì cảnh báo lại', async () => {
    behaviour.exchange = ({ scope }) => (scope === GMAIL ? { status: 400, body: { error: 'unauthorized_client' } } : undefined);
    await service.run();
    await service.run();
    expect(send).toHaveBeenCalledTimes(1);
    const open = await pool.query("SELECT subject_kind, check_name FROM alert_incident WHERE resolved_at IS NULL ORDER BY subject");
    expect(open.rows).toHaveLength(2);
    expect(open.rows.every((row: { subject_kind: string; check_name: string }) => row.subject_kind === 'hub' && row.check_name === GMAIL)).toBe(true);

    behaviour.exchange = undefined;
    await service.run();
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE resolved_at IS NULL')).rowCount).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);

    behaviour.exchange = ({ scope }) => (scope === GMAIL ? { status: 400, body: { error: 'unauthorized_client' } } : undefined);
    await service.run();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('mỗi lời giải thích có đúng một mã lỗi sinh ra nó', () => {
    const token = (step: 'federated_token' | 'sign_jwt' | 'token_exchange', status: number, reason?: string) => new GoogleTokenError('token_request_failed', step, status, reason);
    const kind = (error: unknown, authorizedElsewhere = true): ExplanationKind => explainGoogleFailure(error, { authorizedElsewhere }).kind;
    const cases: { name: string; error: unknown; expected: ExplanationKind }[] = [
      { name: 'missing_token_creator', error: token('sign_jwt', 403, 'PERMISSION_DENIED'), expected: 'missing_token_creator' },
      { name: 'user_missing_or_suspended', error: token('token_exchange', 400, 'invalid_grant'), expected: 'user_missing_or_suspended' },
      { name: 'missing_scope', error: token('token_exchange', 400, 'unauthorized_client'), expected: 'missing_scope' },
      { name: 'api_disabled (Admin SDK)', error: new GoogleForbiddenError({ status: 403, reason: 'accessNotConfigured' }), expected: 'api_disabled' },
      { name: 'api_disabled (IAM Credentials)', error: token('sign_jwt', 403, 'SERVICE_DISABLED'), expected: 'api_disabled' },
    ];
    for (const entry of cases) expect(kind(entry.error), entry.name).toBe(entry.expected);
    // delegation chưa ủy quyền cùng mã lỗi với thiếu scope; chỉ khác ở việc có scope nào được ủy quyền hay không.
    expect(kind(token('token_exchange', 400, 'unauthorized_client'), false)).toBe('delegation_unauthorized');

    // Mã gần giống nhưng ở chỗ khác thì không mang lời giải thích đó.
    const unrecognized: unknown[] = [
      token('sign_jwt', 400, 'invalid_grant'),
      token('sign_jwt', 400, 'unauthorized_client'),
      token('token_exchange', 403, 'PERMISSION_DENIED'),
      token('token_exchange', 400, 'invalid_scope'),
      token('federated_token', 403, 'PERMISSION_DENIED'),
      new GoogleForbiddenError({ status: 403, reason: 'forbidden' }),
      new GoogleApiError({ status: 500, reason: 'accessNotConfigured' }),
      new GoogleNotFoundError({ status: 404, reason: 'notFound' }),
      new ImpersonationDeniedError(GOOGLE_FLOW.hub),
      new Error('boom'),
    ];
    for (const error of unrecognized) expect(kind(error)).toBe('unrecognized');
  });

  it('không rò token: không có token trong kết quả, thư cảnh báo hay sự cố, và không lưu token', async () => {
    behaviour.exchange = ({ scope }) => (scope === GMAIL ? { status: 400, body: { error: 'unauthorized_client' } } : undefined);
    const { results } = await service.run();
    const everything = JSON.stringify(results) + alertText() + JSON.stringify((await pool.query('SELECT * FROM alert_incident')).rows);
    expect(everything).not.toContain('tok-secret');
    expect(everything).not.toContain('federated-secret');
    expect(Object.keys(results[0]!).sort()).toEqual(expect.arrayContaining(['explanation', 'ok', 'scope', 'subject']));
  });

  it('POST /api/admin/health/delegation: admin nhận {results: [{subject, scope, ok, explanation}]} và có một bản ghi audit; alias nhận 403', async () => {
    behaviour.exchange = ({ scope }) => (scope === GMAIL ? { status: 400, body: { error: 'unauthorized_client' } } : undefined);
    const startedAt = new Date(Date.now() - 1000);
    const response = await fetch(`${harness.baseUrl}/api/admin/health/delegation`, { method: 'POST', headers: { cookie } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { results: Record<string, unknown>[] };
    expect(body.results).toHaveLength(14);
    for (const entry of body.results) expect(Object.keys(entry).sort()).toEqual(['explanation', 'ok', 'scope', 'subject']);
    expect(body.results.filter((entry) => entry.ok === false)).toHaveLength(2);
    expect(body.results.filter((entry) => entry.ok === true).every((entry) => entry.explanation === null)).toBe(true);
    const audits = (await pool.query<{ result: string }>("SELECT result FROM audit_entry WHERE action = 'delegation_health_check' AND at >= $1", [startedAt])).rows;
    expect(audits).toHaveLength(1);

    const hubId = (await pool.query<{ id: string }>('SELECT id FROM hub LIMIT 1')).rows[0]!.id;
    const alias = (await seedAccount(pool, { role: 'alias', hubId })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: alias.address, password: PASSWORD }) });
    const aliasCookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    const denied = await fetch(`${harness.baseUrl}/api/admin/health/delegation`, { method: 'POST', headers: { cookie: aliasCookie } });
    expect(denied.status).toBe(403);
  });
});
