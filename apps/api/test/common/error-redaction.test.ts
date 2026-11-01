import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { join } from 'node:path';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { REFERENCE_ID_PATTERN } from '../../src/common/errors/reference-id';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import { GoogleBadRequestError, GoogleForbiddenError, GoogleRateLimitError, GoogleUnavailableError } from '../../src/google/google-errors';
import { GoogleTokenError } from '../../src/google/token-provider';
import { SearchService } from '../../src/mail/search.service';
import { SendService } from '../../src/mail/send.service';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-5/TK-24, SPEC-4/R-17, DSN-1/RZ-93: lỗi của Google không bao giờ vào thân phản hồi hay log, chỉ có thông báo chuẩn và reference ID.
const SENSITIVE = 'insufficientPermissions';
const SECRET_MARKS = [SENSITIVE, 'ya29.SECRET-TOKEN', 'Request had insufficient authentication scopes', 'ZZ-GOOGLE-BODY'];
const STANDARD = /^Đã xảy ra lỗi\. Mã tham chiếu: [0-9A-F]{16}$/;

const googleDetail = 'Request had insufficient authentication scopes ZZ-GOOGLE-BODY';
const throwers: Record<string, () => unknown> = {
  'google-forbidden': () => new GoogleForbiddenError({ status: 403, reason: SENSITIVE, detail: googleDetail }),
  'google-rate': () => new GoogleRateLimitError({ status: 429, reason: 'rateLimitExceeded', retryAfterSeconds: 3 }),
  'google-bad': () => new GoogleBadRequestError({ status: 400, reason: SENSITIVE }),
  'google-down': () => new GoogleUnavailableError({ status: 0, reason: 'network_error' }),
  'gmail-api': () => new GmailApiError(403, SENSITIVE),
  token: () => new GoogleTokenError('token_request_failed', 'token_exchange', 403, SENSITIVE),
  // Lỗi thô kiểu thư viện: message mang thân phản hồi Google và token; không phải lớp lỗi của ta nên vẫn là 500.
  raw: () => Object.assign(new Error(`403 ${SENSITIVE} ZZ-GOOGLE-BODY ya29.SECRET-TOKEN`), { status: 403, response: { data: { error: SENSITIVE } } }),
  unexpected: () => new Error('unexpected failure ZZ-GOOGLE-BODY'),
};

@Controller('probe')
class ProbeRoutes {
  @Get('google-forbidden') forbidden(): never { throw throwers['google-forbidden']!(); }
  @Get('google-rate') rate(): never { throw throwers['google-rate']!(); }
  @Get('google-bad') bad(): never { throw throwers['google-bad']!(); }
  @Get('google-down') down(): never { throw throwers['google-down']!(); }
  @Get('gmail-api') gmail(): never { throw throwers['gmail-api']!(); }
  @Get('token') token(): never { throw throwers.token!(); }
  @Get('raw') raw(): never { throw throwers.raw!(); }
  // Route mở thư thử: lỗi bất ngờ.
  @Get('mail-open') mailOpen(): never { throw throwers.unexpected!(); }
}
@Module({ controllers: [ProbeRoutes] })
class ProbeModule {}

describe('lỗi Google qua route thử (PLAN-5/TK-24)', () => {
  const open: NestExpressApplication[] = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((app) => app.close()));
  });

  async function start() {
    const lines: string[] = [];
    const stream = new Writable({ write: (chunk, _e, done) => (lines.push(String(chunk)), done()) });
    const app = await NestFactory.create<NestExpressApplication>(ProbeModule, { bodyParser: false, logger: false });
    configureHttp(app, { bodyLimitBytes: 1_048_576, logger: createLogger({ stream }) });
    await app.listen(0, '127.0.0.1');
    open.push(app);
    return { base: await app.getUrl(), lines };
  }

  it('SPEC-4/AC-84 lỗi Google (403 insufficientPermissions, 429, 400, mạng, Gmail, token) không ai bắt thì thoát thành 503 chuẩn có reference ID; lỗi thô vẫn 500; không chuỗi nhạy cảm trong thân hay log', async () => {
    const { base, lines } = await start();
    const kinds = ['google-forbidden', 'google-rate', 'google-bad', 'google-down', 'gmail-api', 'token', 'raw'];
    for (const kind of kinds) {
      const response = await fetch(`${base}/probe/${kind}`);
      const text = await response.text();
      const body = JSON.parse(text) as { message: string; referenceId: string };
      const raw = kind === 'raw';
      expect(response.status, kind).toBe(raw ? 500 : 503);
      expect(body, kind).toEqual({
        code: raw ? 'INTERNAL_ERROR' : 'SERVICE_UNAVAILABLE',
        message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
        referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
      });
      expect(body.message, kind).toMatch(STANDARD);
      for (const mark of SECRET_MARKS) expect(text, `${kind} body`).not.toContain(mark);
    }
    const log = lines.join('');
    for (const mark of SECRET_MARKS) expect(log).not.toContain(mark);
    expect(lines).toHaveLength(kinds.length);
  });

  it('SPEC-4/AC-84 dòng log của lỗi Google mang route, kết quả, thời gian, reference ID và nguồn Google, không mang reason hay message', async () => {
    const { base, lines } = await start();
    const body = (await (await fetch(`${base}/probe/google-forbidden`)).json()) as { referenceId: string };
    const entry = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(entry).toMatchObject({ route: 'GET /probe/google-forbidden', result: 'error', referenceId: body.referenceId, status: 503, code: 'SERVICE_UNAVAILABLE', upstream: 'google' });
    expect(typeof entry.durationMs).toBe('number');
  });

  it('SPEC-4/AC-49 lỗi bất ngờ ở route mở thư thử: reference ID trong thông báo khớp đúng một dòng log có tên route', async () => {
    const { base, lines } = await start();
    const response = await fetch(`${base}/probe/mail-open`);
    const body = (await response.json()) as { message: string; referenceId: string };
    expect(response.status).toBe(500);
    expect(body.message).toContain(body.referenceId);
    const matching = lines.filter((line) => line.includes(body.referenceId)).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({ route: 'GET /probe/mail-open', result: 'error', referenceId: body.referenceId });
    expect(typeof matching[0]!.durationMs).toBe('number');
    expect(lines.join('')).not.toContain('ZZ-GOOGLE-BODY');
  });
});

describe('lỗi Google qua các route mail thật (PLAN-5/TK-24)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let cookie: string;
  let written: string[];
  let restore: () => void;
  const PASSWORD = 'Aa1!aaaa';
  const peer = testAddress('nguoi-nhan');

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'ya29.SECRET-TOKEN' }, { baseUrl: fake.baseUrl });
    for (const service of [ThreadDetailService, SendService, SearchService, ThreadActionsService]) (harness.app.get(service) as unknown as { client: GmailMailClient }).client = client;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    written = [];
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`red${Date.now()}`), password: PASSWORD });
    hub.mailbox.setSendAs([{ sendAsEmail: account.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
    deliverMail(hub.mailbox, { id: 'm1', threadId: 't1', internalDate: 1_800_000_000_000, from: peer, to: [hub.address], subject: 'Tieu de', body: 'Noi dung' });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, 'm1', 't1', 1_800_000_000_000]);
    await pool.query(`INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, 'm1', true, false, 'active', now())`, [account.id]);
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      written.push(chunk.toString());
      return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    restore = () => {
      process.stdout.write = original;
    };
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(login.status).toBe(200);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  });
  afterEach(() => restore());

  const api = (path: string, init: RequestInit = {}) => fetch(`${harness.baseUrl}/api/mail${path}`, { ...init, headers: { cookie, 'content-type': 'application/json' } });
  const routes: Array<[string, () => Promise<Response>]> = [
    ['mở thư', () => api('/threads/t1?view=inbox')],
    ['mở nội dung thư', () => api('/messages/m1/body')],
    ['gửi', () => api('/send', { method: 'POST', body: JSON.stringify({ idempotencyKey: 'k-red', to: [peer], subject: 'Tieu de', bodyText: 'Noi dung' }) })],
    ['tìm', () => api('/search?q=Tieu')],
    ['xóa', () => api('/threads/t1/trash', { method: 'POST', body: JSON.stringify({ view: 'inbox' }) })],
  ];

  it.each(routes)('SPEC-4/AC-84 route %s: Google giả trả 403 insufficientPermissions thì thông báo chuẩn có reference ID, thân và log không chứa chuỗi đó, thân Google hay token', async (name, call) => {
    fake.failNext('*', ...Array.from({ length: 10 }, () => ({ status: 403, reason: SENSITIVE, message: googleDetail })));
    const response = await call();
    const text = await response.text();
    expect(fake.callCount(), name).toBeGreaterThan(0);
    expect(response.status, name).toBeGreaterThanOrEqual(500);
    const body = JSON.parse(text) as { message: string; referenceId: string };
    expect(body.message, name).toMatch(STANDARD);
    expect(body.message, name).toContain(body.referenceId);
    for (const mark of SECRET_MARKS) expect(text, `${name} body`).not.toContain(mark);
    const log = written.join('');
    expect(log.length).toBeGreaterThan(0);
    for (const mark of SECRET_MARKS) expect(log, `${name} log`).not.toContain(mark);
  });
});
