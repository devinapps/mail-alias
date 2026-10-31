import 'reflect-metadata';
import { type KeyObject, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { JwtOidcVerifier, OIDC_VERIFIER, PUBSUB_OIDC_OPTIONS, PubsubOidcGuard } from '../../src/auth/pubsub-oidc.guard';
import { HttpExceptionFilter } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { JobRegistry } from '../../src/jobs/job-registry';
import { MailIndexModule } from '../../src/mail-index/mail-index.module';
import { GmailPushController } from '../../src/mail-index/gmail-push.controller';
import { googleKeyResolver } from '../../src/mail-index/push-auth';
import { SyncService } from '../../src/mail-index/sync.service';
import { testAddress } from '../support/accounts';

// PLAN-4/TK-08, DSN-1/API-81: POST /internal/gmail/push. Guard OIDC của PLAN-2 (PubsubOidcGuard) dùng lại; ở đây kiểm controller và nguồn khóa Google.
const AUDIENCE = 'https://api.example.invalid/internal/gmail/push';
const SERVICE_ACCOUNT = testAddress('pubsub-push');
const HUB = testAddress('hub');
const ISSUER = 'https://accounts.google.com';
const NOW = new Date('2026-03-10T08:00:00.000Z');
const NOW_SECONDS = NOW.getTime() / 1000;
const KID = 'kid-1';

const trusted = generateKeyPairSync('rsa', { modulusLength: 2048 });

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(claims: Record<string, unknown> = {}, kid: string = KID, key: KeyObject = trusted.privateKey): string {
  const head = b64({ alg: 'RS256', typ: 'JWT', kid });
  const body = b64({
    iss: ISSUER,
    aud: AUDIENCE,
    email: SERVICE_ACCOUNT,
    email_verified: true,
    iat: NOW_SECONDS - 10,
    exp: NOW_SECONDS + 3600,
    ...claims,
  });
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

// Thông điệp Pub/Sub push của Gmail: data là base64 của JSON { emailAddress, historyId }.
const envelope = (data: unknown): unknown => ({
  message: { data: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64'), messageId: '1' },
  subscription: 'projects/p/subscriptions/s',
});

describe('POST /internal/gmail/push (PLAN-4/TK-08)', () => {
  const handlePush = vi.fn<(emailAddress: string, historyId: string) => void>();
  let app: NestExpressApplication;
  let url: string;

  beforeAll(async () => {
    @Module({
      controllers: [GmailPushController],
      providers: [
        PubsubOidcGuard,
        { provide: SyncService, useValue: { handlePush } },
        { provide: PUBSUB_OIDC_OPTIONS, useValue: { audience: AUDIENCE, serviceAccount: SERVICE_ACCOUNT } },
        {
          provide: OIDC_VERIFIER,
          useValue: new JwtOidcVerifier({ keys: async (kid) => (kid === KID ? trusted.publicKey : undefined), clock: { now: () => NOW } }),
        },
      ],
    })
    class ProbeModule {}
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
    app.useGlobalFilters(new HttpExceptionFilter(createLogger()));
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/internal/gmail/push`;
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    handlePush.mockReset();
  });

  const post = (body: unknown, bearer: string | null = token()) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('DSN-1/API-81: audience sai trả 401 và không xử lý thông điệp', async () => {
    const response = await post(envelope({ emailAddress: HUB, historyId: 1234 }), token({ aud: `${AUDIENCE}/khac` }));

    expect(response.status).toBe(401);
    expect(handlePush).not.toHaveBeenCalled();
  });

  it('DSN-1/API-81: service account sai, token hết hạn hoặc thiếu token đều trả 401', async () => {
    const body = envelope({ emailAddress: HUB, historyId: 1234 });

    expect((await post(body, token({ email: testAddress('ke-la') }))).status).toBe(401);
    expect((await post(body, token({ exp: NOW_SECONDS }))).status).toBe(401);
    expect((await post(body, null)).status).toBe(401);
    expect(handlePush).not.toHaveBeenCalled();
  });

  it('DSN-1/API-81: thông điệp hỏng trả 400 và không xử lý', async () => {
    const broken: [string, unknown][] = [
      ['thân không phải JSON', 'không phải json'],
      ['thiếu message', {}],
      ['message.data không phải chuỗi', { message: { data: 5 } }],
      ['data không phải base64 của JSON', envelope('không phải json')],
      ['data là mảng', envelope([])],
      ['thiếu emailAddress', envelope({ historyId: 1234 })],
      ['emailAddress rỗng', envelope({ emailAddress: '', historyId: 1234 })],
      ['emailAddress không phải chuỗi', envelope({ emailAddress: 7, historyId: 1234 })],
      ['thiếu historyId', envelope({ emailAddress: HUB })],
      ['historyId không phải số', envelope({ emailAddress: HUB, historyId: 'abc' })],
      ['historyId âm', envelope({ emailAddress: HUB, historyId: -1 })],
      ['historyId thập phân', envelope({ emailAddress: HUB, historyId: 1.5 })],
    ];
    for (const [name, body] of broken) {
      const response = await post(body);
      expect(response.status, name).toBe(400);
    }
    expect(handlePush).not.toHaveBeenCalled();
  });

  it('DSN-1/API-81: thông điệp đúng trả 204 và giao hub cùng historyId cho đồng bộ nền', async () => {
    const asNumber = await post(envelope({ emailAddress: HUB, historyId: 1234 }));
    const asString = await post(envelope({ emailAddress: HUB, historyId: '98765432101' }));

    expect(asNumber.status).toBe(204);
    expect(asString.status).toBe(204);
    expect(handlePush.mock.calls).toEqual([
      [HUB, '1234'],
      [HUB, '98765432101'],
    ]);
  });
});

describe('nguồn khóa công khai của Google (DSN-1/API-81)', () => {
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwks = (...entries: [string, KeyObject][]) => ({ keys: entries.map(([kid, key]) => ({ ...key.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' })) });

  function setup(initial: ReturnType<typeof jwks>) {
    let now = NOW.getTime();
    let current = initial;
    const doFetch = vi.fn(async () => new Response(JSON.stringify(current), { status: 200 }));
    const resolver = googleKeyResolver({ fetch: doFetch as unknown as typeof fetch, clock: { now: () => new Date(now) }, minRefreshMs: 60_000 });
    return { resolver, doFetch, advance: (ms: number) => (now += ms), publish: (next: ReturnType<typeof jwks>) => (current = next) };
  }

  it('DSN-1/API-81: khóa lấy từ Google xác minh được token và được nhớ theo kid', async () => {
    const { resolver, doFetch } = setup(jwks([KID, trusted.publicKey]));
    const verifier = new JwtOidcVerifier({ keys: resolver, clock: { now: () => NOW } });

    const claims = await verifier.verify(token(), AUDIENCE);
    await verifier.verify(token(), AUDIENCE);

    expect(claims.email).toBe(SERVICE_ACCOUNT);
    expect(doFetch).toHaveBeenCalledTimes(1);
    // Chữ ký của khóa khác bị từ chối dù kid trùng.
    await expect(verifier.verify(token({}, KID, other.privateKey), AUDIENCE)).rejects.toThrow();
  });

  it('DSN-1/API-81: kid lạ không khuếch đại thành gọi mạng: tối đa một lần làm mới mỗi khoảng giới hạn', async () => {
    const { resolver, doFetch, advance, publish } = setup(jwks([KID, trusted.publicKey]));
    expect(await resolver(KID)).toBeDefined();
    expect(doFetch).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 20; i += 1) expect(await resolver(`la-${i}`)).toBeUndefined();
    expect(doFetch).toHaveBeenCalledTimes(1);

    // Hết khoảng giới hạn thì một kid lạ được làm mới đúng một lần, và khóa mới xuất bản được nhận ra.
    advance(60_000);
    publish(jwks([KID, trusted.publicKey], ['kid-2', other.publicKey]));
    expect(await resolver('kid-2')).toBeDefined();
    expect(await resolver('la-khac')).toBeUndefined();
    expect(doFetch).toHaveBeenCalledTimes(2);
    expect(await resolver(undefined)).toBeUndefined();
  });

  it('DSN-1/API-81: không lấy được khóa thì ném lỗi (guard trả 401), lỗi cũng tính vào khoảng giới hạn', async () => {
    const doFetch = vi.fn(async () => new Response('hỏng', { status: 503 }));
    const resolver = googleKeyResolver({ fetch: doFetch as unknown as typeof fetch, clock: { now: () => NOW }, minRefreshMs: 60_000 });

    await expect(resolver(KID)).rejects.toThrow();
    expect(await resolver(KID)).toBeUndefined();
    expect(doFetch).toHaveBeenCalledTimes(1);
  });
});

// Cấu hình tối thiểu để ConfigModule dựng được; chuỗi kết nối giả vì pool của pg chỉ nối khi có truy vấn đầu tiên.
const CONFIG = `ops:
  mailbox: ${testAddress('ops')}
release:
  lock_stale_after: 15m
web:
  origin: https://app.example.test
http:
  body_limit_bytes: 1048576
gmail_push:
  oidc_audience: ${AUDIENCE}
  oidc_service_account: ${SERVICE_ACCOUNT}
mail:
  signing_key_param: /test/secrets/mail-signing-key
  temp_dir: /tmp/mail-alias
`;

describe('MailIndexModule mang Gmail push và job đồng bộ (DSN-1/API-81)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mail-index-module-'));
    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('DSN-1/API-81: route push có guard OIDC từ cấu hình (không token thì 401) và job mail-sync được đăng ký', async () => {
    @Module({
      providers: [
        { provide: GmailMailClient, useValue: {} },
        { provide: GoogleAuthService, useValue: {} },
      ],
      exports: [GmailMailClient, GoogleAuthService],
    })
    class GoogleStub {}
    @Module({ imports: [MailIndexModule.register(GoogleStub, { topicName: 'projects/p/topics/t' })] })
    class Root {}

    const wired = await NestFactory.create<NestExpressApplication>(Root, { logger: false });
    wired.useGlobalFilters(new HttpExceptionFilter(createLogger()));
    await wired.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await wired.getUrl()}/internal/gmail/push`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(envelope({ emailAddress: HUB, historyId: 1 })),
      });
      expect(response.status).toBe(401);
      expect(wired.get(JobRegistry, { strict: false }).list().map((job) => job.name)).toEqual(['mail-sync']);
    } finally {
      await wired.close();
    }
  });
});
