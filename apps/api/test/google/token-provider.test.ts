import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleModule } from '../../src/google/google.module';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { GoogleTokenError, TokenProvider } from '../../src/google/token-provider';

const FEDERATED_TOKEN = 'federated-secret-value-0001';
const GMAIL = GOOGLE_SCOPES.gmail_modify;
const CALENDAR = GOOGLE_SCOPES.calendar_readonly;
// Ghép lúc chạy: mã không phải test không có literal địa chỉ; test cũng giữ cùng thói quen cho địa chỉ dịch vụ.
const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const HUB_1 = 'hub-1@inapps.net';
const HUB_2 = 'hub-2@inapps.net';

interface Recorded {
  path: string;
  authorization: string | undefined;
  body: string;
}

// Máy chủ Google giả cục bộ: IAM Credentials signJwt và điểm cuối đổi JWT lấy access token.
class FakeGoogle {
  readonly requests: Recorded[] = [];
  signCalls = 0;
  exchangeCalls = 0;
  // Ghi đè phản hồi của từng bước; trả true khi đã tự xử lý.
  override: ((step: 'sign' | 'exchange', req: IncomingMessage, res: ServerResponse) => boolean) | undefined;
  expiresIn = 3600;
  private server!: Server;
  // Mỗi bước trả lời chậm chừng này (ms) trước khi xử lý.
  delayMs = 0;
  private issued = 0;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        this.requests.push({ path: req.url ?? '', authorization: req.headers.authorization, body });
        if (this.delayMs > 0) setTimeout(() => this.handle(req, res, body), this.delayMs);
        else this.handle(req, res, body);
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  get origin(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private handle(req: IncomingMessage, res: ServerResponse, body: string): void {
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.method === 'POST' && req.url?.endsWith(':signJwt')) {
      this.signCalls += 1;
      if (this.override?.('sign', req, res)) return;
      if (req.headers.authorization !== `Bearer ${FEDERATED_TOKEN}`) return json(401, { error: { status: 'UNAUTHENTICATED' } });
      const payload = (JSON.parse(body) as { payload: string }).payload;
      return json(200, { keyId: 'k1', signedJwt: `hdr.${Buffer.from(payload).toString('base64url')}.sig` });
    }
    if (req.method === 'POST' && req.url === '/token') {
      this.exchangeCalls += 1;
      if (this.override?.('exchange', req, res)) return;
      this.issued += 1;
      return json(200, { access_token: `at-${this.issued}`, expires_in: this.expiresIn, token_type: 'Bearer' });
    }
    return json(404, {});
  }

  claimsOfExchange(index: number): Record<string, unknown> {
    const exchanges = this.requests.filter((r) => r.path === '/token');
    const assertion = new URLSearchParams(exchanges[index].body).get('assertion') as string;
    return JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  }
}

function capture() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  return { stream, raw: () => chunks.join('') };
}

let google: FakeGoogle;
let clock: number;

beforeEach(async () => {
  google = new FakeGoogle();
  await google.start();
  clock = Date.parse('2026-10-28T10:00:00Z');
});

afterEach(async () => {
  await google.stop();
});

function newProvider(overrides: Partial<ConstructorParameters<typeof TokenProvider>[0]> = {}) {
  const out = capture();
  const provider = new TokenProvider({
    serviceAccount: SERVICE_ACCOUNT,
    federatedToken: async () => FEDERATED_TOKEN,
    logger: createLogger({ stream: out.stream }),
    iamCredentialsUrl: google.origin,
    tokenUrl: `${google.origin}/token`,
    now: () => clock,
    ...overrides,
  });
  return { provider, out };
}

function newService(overrides: Partial<ConstructorParameters<typeof TokenProvider>[0]> = {}) {
  const { provider, out } = newProvider(overrides);
  const gate = new ImpersonationGate({
    logger: createLogger({ stream: out.stream }),
    hubAddresses: () => [HUB_1, HUB_2],
    directoryAdmin: 'dir.admin@inapps.net',
    probeMailboxes: [],
    linkedMailboxes: [],
  });
  return { service: new GoogleAuthService(gate, provider), out };
}

describe('TokenProvider', () => {
  it('SPEC-4/AC-27: hai request liên tiếp cho hub H1 còn hạn thì chỉ một lần lấy token mới từ Google', async () => {
    const { service } = newService();

    const first = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 60_000;
    const second = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect(first).toBe('at-1');
    expect(second).toBe('at-1');
    expect(google.signCalls).toBe(1);
    expect(google.exchangeCalls).toBe(1);
  });

  it('SPEC-4/AC-27: hai request song song cho H1 cũng chỉ một lần lấy token', async () => {
    const { service } = newService();

    const results = await Promise.all([
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL }),
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL }),
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL }),
    ]);

    expect(results).toEqual(['at-1', 'at-1', 'at-1']);
    expect(google.exchangeCalls).toBe(1);
  });

  it('SPEC-4/AC-27: token cache theo hub và scope, hub khác hoặc scope khác lấy token riêng', async () => {
    const { service } = newService();

    const a = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    const b = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: CALENDAR });
    const c = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_2, scope: GMAIL });

    expect(new Set([a, b, c]).size).toBe(3);
    expect(google.exchangeCalls).toBe(3);
    expect(google.claimsOfExchange(0)).toMatchObject({ sub: HUB_1, scope: GMAIL });
    expect(google.claimsOfExchange(1)).toMatchObject({ sub: HUB_1, scope: CALENDAR });
    expect(google.claimsOfExchange(2)).toMatchObject({ sub: HUB_2, scope: GMAIL });
  });

  it('SPEC-4/AC-27: token hết hạn thì lần xin sau lấy token mới', async () => {
    const { service } = newService();

    const first = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 3600_000;
    const second = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect(first).toBe('at-1');
    expect(second).toBe('at-2');
    expect(google.exchangeCalls).toBe(2);
  });

  it('SPEC-4/AC-27: token sắp hết hạn (trong 60 giây cuối) không được dùng lại', async () => {
    const { service } = newService();

    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 3600_000 - 59_000;
    const second = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect(second).toBe('at-2');
  });

  it('SPEC-4/AC-27: tùy chọn bỏ cache luôn lấy token mới và không dùng, không ghi đè token trong cache', async () => {
    const { service } = newService();

    const cached = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    const fresh = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL, fresh: true });
    const fresh2 = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL, fresh: true });
    const again = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect([cached, fresh, fresh2]).toEqual(['at-1', 'at-2', 'at-3']);
    expect(again).toBe('at-1');
    expect(google.exchangeCalls).toBe(3);
  });

  it('SPEC-4/AC-27: lần lấy token lỗi không bị cache, lần sau thử lại', async () => {
    const { service } = newService();
    let fail = true;
    google.override = (step, _req, res) => {
      if (step !== 'exchange' || !fail) return false;
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized_client', error_description: 'Client is unauthorized' }));
      return true;
    };

    await expect(service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })).rejects.toBeInstanceOf(
      GoogleTokenError,
    );
    fail = false;
    const token = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect(token).toBe('at-1');
  });

  it('DEC-11: ký JWT bằng IAM Credentials signJwt với danh tính WIF, rồi đổi JWT đã ký lấy access token', async () => {
    const { service } = newService();

    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect(google.requests).toHaveLength(2);
    const [sign, exchange] = google.requests;
    expect(sign.path).toBe(`/v1/projects/-/serviceAccounts/${encodeURIComponent(SERVICE_ACCOUNT)}:signJwt`);
    expect(sign.authorization).toBe(`Bearer ${FEDERATED_TOKEN}`);
    const claims = JSON.parse((JSON.parse(sign.body) as { payload: string }).payload) as Record<string, unknown>;
    expect(claims).toMatchObject({
      iss: SERVICE_ACCOUNT,
      sub: HUB_1,
      scope: GMAIL,
      aud: 'https://oauth2.googleapis.com/token',
      iat: clock / 1000,
      exp: clock / 1000 + 300,
    });
    expect(exchange.path).toBe('/token');
    expect(exchange.authorization).toBeUndefined();
    const form = new URLSearchParams(exchange.body);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    expect(form.get('assertion')).toMatch(/^hdr\..+\.sig$/);
  });

  it('DEC-11: không dùng key service account, chỉ nhận danh tính WIF qua nguồn token liên kết', async () => {
    let calls = 0;
    const { service } = newService({
      federatedToken: async () => {
        calls += 1;
        return FEDERATED_TOKEN;
      },
    });

    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    // Danh tính WIF chỉ được hỏi khi thật sự lấy token mới.
    expect(calls).toBe(1);
  });

  it('DSN-1/RZ-82: cổng mạo danh chạy trước khi lấy token, hộp thư ngoài danh sách không phát sinh request nào tới Google', async () => {
    const { service, out } = newService();
    let federatedCalls = 0;
    const guarded = newService({
      federatedToken: async () => {
        federatedCalls += 1;
        return FEDERATED_TOKEN;
      },
    });

    await expect(
      guarded.service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: 'nv@inapps.net', scope: GMAIL }),
    ).rejects.toBeInstanceOf(ImpersonationDeniedError);
    await expect(
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: 'nv@inapps.net', scope: GMAIL, fresh: true }),
    ).rejects.toBeInstanceOf(ImpersonationDeniedError);

    expect(google.requests).toHaveLength(0);
    expect(federatedCalls).toBe(0);
    expect(out.raw()).toContain('Impersonation request refused');
  });

  it('DSN-1/RZ-82: token đã cache của hub vừa bị gỡ khỏi danh sách không còn dùng được', async () => {
    const hubs = [HUB_1];
    const { provider, out } = newProvider();
    const gate = new ImpersonationGate({
      logger: createLogger({ stream: out.stream }),
      hubAddresses: () => hubs,
      directoryAdmin: 'dir.admin@inapps.net',
      probeMailboxes: [],
      linkedMailboxes: [],
    });
    const service = new GoogleAuthService(gate, provider);
    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    hubs.length = 0;

    await expect(service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })).rejects.toBeInstanceOf(
      ImpersonationDeniedError,
    );
    expect(google.exchangeCalls).toBe(1);
  });

  it('DSN-1/RZ-82: scope khai báo ở một hằng duy nhất, scope ngoài hằng bị từ chối trước khi gọi Google', async () => {
    const { provider } = newProvider();

    await expect(
      provider.getToken({ subject: HUB_1, scope: 'https://www.googleapis.com/auth/cloud-platform' as never }),
    ).rejects.toMatchObject({ name: 'GoogleTokenError', code: 'invalid_scope' });

    expect(google.requests).toHaveLength(0);
    expect(Object.isFrozen(GOOGLE_SCOPES)).toBe(true);
    for (const scope of Object.values(GOOGLE_SCOPES)) expect(scope).toMatch(/^https:\/\/(www\.googleapis\.com\/auth\/|mail\.google\.com\/)/);
  });

  it('DSN-1/IC-03: token và JWT chỉ nằm trong bộ nhớ, không có trong log hay thông báo lỗi khi lấy token thất bại', async () => {
    const { service, out } = newService();
    google.override = (step, _req, res) => {
      if (step !== 'exchange') return false;
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_grant', error_description: `leak ${FEDERATED_TOKEN} hdr.abc.sig ${HUB_1}` }));
      return true;
    };

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toBeInstanceOf(GoogleTokenError);
    expect(error).toMatchObject({ step: 'token_exchange', status: 400, reason: 'invalid_grant' });
    const everything = `${(error as Error).message}${(error as Error).stack}${JSON.stringify(error)}${out.raw()}`;
    expect(everything).not.toContain(FEDERATED_TOKEN);
    expect(everything).not.toContain('hdr.');
    expect(everything).not.toContain('leak');
    expect(everything).not.toContain(HUB_1);
    expect(everything).not.toContain(SERVICE_ACCOUNT);
  });

  it('DSN-1/IC-03: lỗi của nguồn danh tính WIF không mang chi tiết ra ngoài', async () => {
    const { service, out } = newService({
      federatedToken: async () => {
        throw new Error(`metadata credentials ${FEDERATED_TOKEN}`);
      },
    });

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ name: 'GoogleTokenError', code: 'token_request_failed', step: 'federated_token' });
    expect((error as Error).cause).toBeUndefined();
    expect(`${(error as Error).message}${out.raw()}`).not.toContain(FEDERATED_TOKEN);
    expect(google.requests).toHaveLength(0);
  });

  it('DSN-1/IC-03: lỗi signJwt (thiếu quyền Token Creator) giữ mã trạng thái an toàn của Google để phân loại nguyên nhân', async () => {
    const { service } = newService();
    google.override = (step, _req, res) => {
      if (step !== 'sign') return false;
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: `no ${FEDERATED_TOKEN}` } }));
      return true;
    };

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ step: 'sign_jwt', status: 403, reason: 'PERMISSION_DENIED' });
    expect(`${(error as Error).message}${JSON.stringify(error)}`).not.toContain(FEDERATED_TOKEN);
    expect(google.exchangeCalls).toBe(0);
  });

  it('DSN-1/IC-03: giá trị lạ trong thân lỗi của Google không được lấy làm lý do', async () => {
    const { service } = newService();
    google.override = (step, _req, res) => {
      if (step !== 'exchange') return false;
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: `bad value with spaces ${FEDERATED_TOKEN}` }));
      return true;
    };

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ step: 'token_exchange', status: 400 });
    expect((error as GoogleTokenError).reason).toBeUndefined();
  });

  it('DSN-1/IC-03: phản hồi thành công thiếu access_token hoặc expires_in không hợp lệ bị từ chối và không được cache', async () => {
    const { service } = newService();
    let body: unknown = { token_type: 'Bearer', expires_in: 3600 };
    google.override = (step, _req, res) => {
      if (step !== 'exchange') return false;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
      return true;
    };
    const ask = () => service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    await expect(ask()).rejects.toMatchObject({ code: 'invalid_response', step: 'token_exchange' });
    body = { access_token: 'x', expires_in: 'never' };
    await expect(ask()).rejects.toMatchObject({ code: 'invalid_response' });
    body = { access_token: 'x', expires_in: -5 };
    await expect(ask()).rejects.toMatchObject({ code: 'invalid_response' });
    body = { access_token: '', expires_in: 3600 };
    await expect(ask()).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('DSN-1/IC-03: gọi ra Google có timeout, máy chủ treo thì lỗi timeout thay vì treo mãi', async () => {
    const { service } = newService({ timeoutMs: 150 });
    google.override = (step) => step === 'sign';

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ name: 'GoogleTokenError', code: 'timeout', step: 'sign_jwt' });
  });

  it('DSN-1/IC-03: nguồn danh tính WIF treo cũng bị cắt bởi timeout', async () => {
    const { service } = newService({ timeoutMs: 150, federatedToken: () => new Promise<string>(() => undefined) });

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ code: 'timeout', step: 'federated_token' });
  });

  it('DSN-1/IC-03: thân phản hồi rất lớn bị từ chối ngay khi vượt giới hạn, không đọc hết (không chờ tới timeout)', async () => {
    const { service } = newService({ timeoutMs: 3000 });
    let bytesWritten = 0;
    let stopped = false;
    google.override = (step, req, res) => {
      if (step !== 'exchange') return false;
      res.writeHead(200, { 'content-type': 'application/json' });
      // Luồng không bao giờ kết thúc; chỉ dừng khi phía client đóng kết nối.
      const chunk = Buffer.alloc(16_384, 'a');
      const pump = () => {
        while (!stopped && res.write(chunk)) bytesWritten += chunk.length;
        if (!stopped) res.once('drain', pump);
      };
      req.socket.on('close', () => (stopped = true));
      pump();
      return true;
    };

    const started = Date.now();
    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ code: 'invalid_response', step: 'token_exchange', status: 200 });
    expect(Date.now() - started).toBeLessThan(2500);
    // Giới hạn 64 KiB: máy chủ chỉ ghi được lượng bị đệm của TCP chứ không phải vô hạn.
    expect(bytesWritten).toBeLessThan(16 * 1024 * 1024);
  });

  it('DSN-1/IC-03: thân lỗi rất lớn từ Google bị từ chối nhưng vẫn giữ mã trạng thái, không có reason', async () => {
    const { service } = newService();
    google.override = (step, _req, res) => {
      if (step !== 'exchange') return false;
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_grant', pad: 'x'.repeat(200_000) }));
      return true;
    };

    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ code: 'token_request_failed', step: 'token_exchange', status: 500 });
    expect((error as GoogleTokenError).reason).toBeUndefined();
  });

  it('SPEC-4/AC-27: expires_in lớn hơn trần 3600 giây bị cắt xuống trần, token không sống lâu hơn một giờ trong cache', async () => {
    const { service } = newService();
    google.expiresIn = 30 * 24 * 3600;

    const first = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 3600_000;
    const second = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect([first, second]).toEqual(['at-1', 'at-2']);
  });

  it('SPEC-4/AC-27: expires_in nhỏ hơn trần được giữ nguyên (hai request trong hạn vẫn một lần lấy)', async () => {
    const { service } = newService();
    google.expiresIn = 600;

    await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 300_000;
    const second = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });
    clock += 300_000;
    const third = await service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL });

    expect([second, third]).toEqual(['at-1', 'at-2']);
  });

  it('DSN-1/IC-03: timeout là hạn tổng cho cả chuỗi lấy token, ba bước chậm cộng lại vượt hạn thì lỗi timeout', async () => {
    // Mỗi bước (nguồn WIF, signJwt, đổi token) chậm 200 ms, dưới hạn 450 ms nhưng tổng 600 ms vượt hạn.
    const { service } = newService({
      timeoutMs: 450,
      federatedToken: () => new Promise((resolve) => setTimeout(() => resolve(FEDERATED_TOKEN), 200)),
    });
    google.delayMs = 200;

    const started = Date.now();
    const error = await service
      .getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })
      .catch((e: unknown) => e as GoogleTokenError);

    expect(error).toMatchObject({ name: 'GoogleTokenError', code: 'timeout' });
    expect(Date.now() - started).toBeLessThan(580);
    expect(google.exchangeCalls).toBe(0);
  });

  it('DSN-1/IC-03: request dùng chung một lần lấy token không chờ lâu hơn hạn tổng', async () => {
    const { service } = newService({ timeoutMs: 450, federatedToken: () => new Promise<string>(() => undefined) });

    const started = Date.now();
    const results = await Promise.allSettled([
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL }),
      service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL }),
    ]);

    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(Date.now() - started).toBeLessThan(700);
  });

  it('DSN-1/IC-03: chuỗi lấy token chậm nhưng trong hạn tổng vẫn thành công', async () => {
    const { service } = newService({ timeoutMs: 2000 });
    google.delayMs = 100;

    await expect(service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })).resolves.toBe('at-1');
  });

  it('DSN-1/IC-03: không theo chuyển hướng (không gửi Authorization sang địa chỉ khác)', async () => {
    const { service } = newService();
    google.override = (step, _req, res) => {
      if (step !== 'sign') return false;
      res.writeHead(302, { location: `${google.origin}/steal` });
      res.end();
      return true;
    };

    await expect(service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: HUB_1, scope: GMAIL })).rejects.toBeInstanceOf(
      GoogleTokenError,
    );

    expect(google.requests.map((r) => r.path)).not.toContain('/steal');
  });

  it('DSN-1/IC-03: không dựng được nhà cung cấp với cấu hình thiếu hoặc sai (fail-closed)', () => {
    const base = {
      serviceAccount: SERVICE_ACCOUNT,
      federatedToken: async () => FEDERATED_TOKEN,
      logger: createLogger({ stream: capture().stream }),
    };

    expect(() => new TokenProvider({ ...base, serviceAccount: '  ' })).toThrow('serviceAccount');
    expect(() => new TokenProvider({ ...base, serviceAccount: 'not-an-address' })).toThrow('serviceAccount');
    expect(() => new TokenProvider({ ...base, timeoutMs: 0 })).toThrow('timeoutMs');
    expect(() => new TokenProvider({ ...base, timeoutMs: Number.NaN })).toThrow('timeoutMs');
  });
});

describe('GoogleModule', () => {
  it('DSN-1/RZ-82: module dựng GoogleAuthService với cổng mạo danh, hộp thư ngoài danh sách bị từ chối trước mọi cuộc gọi mạng', async () => {
    const app = await NestFactory.createApplicationContext(
      GoogleModule.register({
        serviceAccount: SERVICE_ACCOUNT,
        federatedToken: async () => {
          throw new Error('không được gọi');
        },
        hubAddresses: () => [HUB_1],
        directoryAdmin: 'dir.admin@inapps.net',
        probeMailboxes: [],
        linkedMailboxes: [],
      }),
      { logger: false },
    );
    try {
      const service = app.get(GoogleAuthService);
      await expect(
        service.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: 'nv@inapps.net', scope: GMAIL }),
      ).rejects.toBeInstanceOf(ImpersonationDeniedError);
      expect(app.get(ImpersonationGate)).toBeInstanceOf(ImpersonationGate);
    } finally {
      await app.close();
    }
  });

  it('DSN-1/RZ-82: module từ chối cấu hình thiếu serviceAccount ngay lúc dựng', () => {
    expect(() =>
      GoogleModule.register({
        serviceAccount: '',
        federatedToken: async () => FEDERATED_TOKEN,
        hubAddresses: () => [],
        directoryAdmin: 'dir.admin@inapps.net',
        probeMailboxes: [],
        linkedMailboxes: [],
      }),
    ).toThrow('serviceAccount');
  });
});
