import 'reflect-metadata';
import { type KeyObject, createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { Body, Controller, HttpCode, Module, Post, UseGuards } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  JwtOidcVerifier,
  OIDC_VERIFIER,
  PUBSUB_OIDC_OPTIONS,
  type PubsubOidcOptions,
  PubsubOidcGuard,
} from '../../src/auth/pubsub-oidc.guard';
import { parseConfig } from '../../src/common/config/config.loader';
import { HttpExceptionFilter } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { testAddress } from '../support/accounts';
import { BASE_CONFIG, BASE_CONFIG_VALUES, withoutConfigLine } from '../support/base-config';

const AUDIENCE = 'https://api.example.invalid/internal/gmail/push';
const SERVICE_ACCOUNT = testAddress('pubsub-push');
const ISSUER = 'https://accounts.google.com';
const NOW = new Date('2026-03-10T08:00:00.000Z');
const NOW_SECONDS = NOW.getTime() / 1000;
const KID = 'kid-1';

const keyPair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const trusted = keyPair();
const stranger = keyPair();
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pss = generateKeyPairSync('rsa-pss', { modulusLength: 2048 });

// Khóa mà nguồn khóa trả cho từng kid: chỉ KID là khóa công khai RSA đúng loại.
const KEYS: Record<string, KeyObject> = { [KID]: trusted.publicKey, 'kid-ec': ec.publicKey, 'kid-pss': pss.publicKey, 'kid-private': trusted.privateKey };

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

interface TokenOptions {
  key?: KeyObject;
  header?: Record<string, unknown>;
  claims?: Record<string, unknown>;
}

// JWT RS256 ký bằng khóa sinh tại chỗ (không gọi mạng): mặc định là token hợp lệ của Pub/Sub.
function token({ key = trusted.privateKey, header = {}, claims = {} }: TokenOptions = {}): string {
  const head = b64({ alg: 'RS256', typ: 'JWT', kid: KID, ...header });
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

const handled: unknown[] = [];

@Controller('internal/gmail')
class PushProbeController {
  @UseGuards(PubsubOidcGuard)
  @Post('push')
  @HttpCode(204)
  push(@Body() body: unknown): void {
    handled.push(body);
  }
}

describe('guard token OIDC của Gmail push (DSN-1/RZ-06, DSN-1/API-81)', () => {
  const open: NestExpressApplication[] = [];
  let url: string;

  async function start(options: Partial<PubsubOidcOptions> | null = { audience: AUDIENCE, serviceAccount: SERVICE_ACCOUNT }) {
    @Module({
      controllers: [PushProbeController],
      providers: [
        PubsubOidcGuard,
        { provide: PUBSUB_OIDC_OPTIONS, useValue: options ?? {} },
        {
          provide: OIDC_VERIFIER,
          useValue: new JwtOidcVerifier({
            keys: async (kid) => (kid === undefined ? undefined : KEYS[kid]),
            clock: { now: () => NOW },
          }),
        },
      ],
    })
    class ProbeModule {}
    const app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
    app.useGlobalFilters(new HttpExceptionFilter(createLogger()));
    await app.listen(0, '127.0.0.1');
    open.push(app);
    url = `${await app.getUrl()}/internal/gmail/push`;
  }

  const push = (bearer?: string, authorization?: string) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization ? { authorization } : bearer === undefined ? {} : { authorization: `Bearer ${bearer}` }),
      },
      body: JSON.stringify({ message: { data: 'eyJ9' } }),
    });

  beforeAll(async () => {
    await start();
  });

  afterAll(async () => {
    await Promise.all(open.splice(0).map((app) => app.close()));
  });

  afterEach(() => {
    handled.length = 0;
  });

  it('SPEC-1/AC-111 token OIDC hợp lệ của Pub/Sub được nhận và nội dung được xử lý', async () => {
    const response = await push(token());
    expect(response.status).toBe(204);
    expect(handled).toEqual([{ message: { data: 'eyJ9' } }]);
  });

  it('SPEC-1/AC-111 chữ ký sai (ký bằng khóa khác), hoặc audience không khớp, đều trả 401 và không xử lý nội dung', async () => {
    for (const [name, bad] of [
      ['chữ ký sai', token({ key: stranger.privateKey })],
      ['audience khác', token({ claims: { aud: `${AUDIENCE}/khac` } })],
      ['audience là mảng không chứa audience của endpoint', token({ claims: { aud: ['https://khac.example.invalid'] } })],
    ] as const) {
      expect((await push(bad)).status, name).toBe(401);
    }
    expect(handled).toEqual([]);
  });

  it('SPEC-1/AC-111 không kèm token (không header, sai scheme, token rỗng) trả 401 và không xử lý nội dung', async () => {
    expect((await push()).status).toBe(401);
    expect((await push(undefined, `Basic ${Buffer.from('a:b').toString('base64')}`)).status).toBe(401);
    expect((await push(undefined, 'Bearer')).status).toBe(401);
    expect((await push(undefined, 'Bearer ')).status).toBe(401);
    expect(handled).toEqual([]);
  });

  it('DSN-1/API-81 service account khác, email chưa xác minh, hay thiếu email: 401', async () => {
    for (const claims of [{ email: testAddress('khac') }, { email_verified: false }, { email: undefined }]) {
      expect((await push(token({ claims }))).status).toBe(401);
    }
    expect(handled).toEqual([]);
  });

  it('DSN-1/API-81 token hết hạn trả 401: exp bằng đúng lúc nhận là hết hạn, hơn một giây thì còn hạn', async () => {
    expect((await push(token({ claims: { exp: NOW_SECONDS - 1 } }))).status).toBe(401);
    expect((await push(token({ claims: { exp: NOW_SECONDS } }))).status).toBe(401);
    expect((await push(token({ claims: { exp: NOW_SECONDS + 1 } }))).status).toBe(204);
    expect((await push(token({ claims: { exp: undefined } }))).status).toBe(401);
  });

  it('DSN-1/API-81 issuer lạ, kid không có khóa, alg không phải RS256 (none, HS256 ký bằng khóa công khai) đều 401', async () => {
    const publicPem = trusted.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const head = b64({ alg: 'HS256', typ: 'JWT', kid: KID });
    const body = b64({ iss: ISSUER, aud: AUDIENCE, email: SERVICE_ACCOUNT, email_verified: true, exp: NOW_SECONDS + 3600 });
    const hs256 = `${head}.${body}.${createHmac('sha256', publicPem).update(`${head}.${body}`).digest('base64url')}`;
    const noneHead = b64({ alg: 'none', typ: 'JWT', kid: KID });
    const none = `${noneHead}.${body}.`;

    for (const [name, bad] of [
      ['issuer lạ', token({ claims: { iss: 'https://evil.example.invalid' } })],
      ['kid không có khóa', token({ header: { kid: 'kid-khong-co' } })],
      ['alg none', none],
      ['HS256 ký bằng khóa công khai', hs256],
      ['không phải JWT', 'khong-phai-jwt'],
      ['ba phần rỗng', '..'],
    ] as const) {
      expect((await push(bad)).status, name).toBe(401);
    }
    expect(handled).toEqual([]);
  });

  it('DSN-1/API-81 khóa không phải khóa công khai RSA (EC, RSA-PSS, khóa riêng), kid không phải chuỗi, payload sửa sau khi ký: 401', async () => {
    const signed = token();
    const [head, , signature] = signed.split('.') as [string, string, string];
    const tampered = `${head}.${b64({ iss: ISSUER, aud: AUDIENCE, email: testAddress('ke-gia-mao'), email_verified: true, exp: NOW_SECONDS + 3600 })}.${signature}`;
    for (const [name, bad] of [
      ['khóa EC', token({ key: ec.privateKey, header: { kid: 'kid-ec' } })],
      ['khóa RSA-PSS', token({ key: pss.privateKey, header: { kid: 'kid-pss' } })],
      ['khóa riêng thay cho khóa công khai', token({ header: { kid: 'kid-private' } })],
      ['kid là số', token({ header: { kid: 1 } })],
      ['thiếu kid', token({ header: { kid: undefined } })],
      ['payload bị sửa sau khi ký', tampered],
    ] as const) {
      expect((await push(bad)).status, name).toBe(401);
    }
    expect(handled).toEqual([]);
  });

  it('DSN-1/API-81 mọi lý do từ chối cùng một thân phản hồi, không lộ lý do', async () => {
    const bodies = new Set<string>();
    for (const bad of [undefined, token({ key: stranger.privateKey }), token({ claims: { aud: 'x' } }), token({ claims: { exp: 1 } })]) {
      const response = await push(bad);
      expect(response.status).toBe(401);
      // Thân lỗi chuẩn { code, message, referenceId }: reference ID khác nhau mỗi lần (cả trong message), phần còn lại phải giống hệt.
      const text = JSON.stringify({ ...((await response.json()) as object), referenceId: undefined });
      bodies.add(text.replace(/Mã tham chiếu: [^"]+/, 'Mã tham chiếu: <id>'));
    }
    expect(bodies.size).toBe(1);
  });

  it('DSN-1/RZ-06 thiếu cấu hình audience hoặc service account thì từ chối mọi token (không mở khi chưa cấu hình)', async () => {
    for (const options of [null, { audience: AUDIENCE }, { serviceAccount: SERVICE_ACCOUNT }, { audience: '', serviceAccount: '' }]) {
      await start(options);
      expect((await push(token())).status).toBe(401);
    }
    expect(handled).toEqual([]);
  });

  it('DSN-1/RZ-06 khóa cấu hình gmail_push.oidc_audience và oidc_service_account đọc được, bắt buộc (thiếu thì lỗi nêu tên khóa, DSN-1/IC-07), và khóa lạ vẫn bị từ chối', () => {
    const base = [
      'gmail_push:',
      `oidc_audience: ${BASE_CONFIG_VALUES.pushAudience}`,
      `oidc_service_account: ${BASE_CONFIG_VALUES.pushServiceAccount}`,
      `topic: ${BASE_CONFIG_VALUES.pushTopic}`,
    ].reduce(withoutConfigLine, BASE_CONFIG);
    expect(() => parseConfig(base)).toThrow(/gmail_push\.oidc_audience/);
    expect(() => parseConfig(`${base}gmail_push:\n  oidc_service_account: ${SERVICE_ACCOUNT}\n`)).toThrow(/gmail_push\.oidc_audience/);
    expect(() => parseConfig(`${base}gmail_push:\n  oidc_audience: ${AUDIENCE}\n`)).toThrow(/gmail_push\.oidc_service_account/);
    const set = parseConfig(`${base}gmail_push:\n  oidc_audience: ${AUDIENCE}\n  oidc_service_account: ${SERVICE_ACCOUNT}\n  topic: ${BASE_CONFIG_VALUES.pushTopic}\n`);
    expect(set.gmail_push).toEqual({ oidc_audience: AUDIENCE, oidc_service_account: SERVICE_ACCOUNT, topic: BASE_CONFIG_VALUES.pushTopic });
    expect(() => parseConfig(`${base}gmail_push:\n  oidc_audiance: ${AUDIENCE}\n`)).toThrow(/oidc_audiance/);
  });
});
