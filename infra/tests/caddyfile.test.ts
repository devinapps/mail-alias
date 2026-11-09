import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { resolve } from 'node:path';
import { GenericContainer, Network, Wait, type StartedNetwork, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CADDY_IMAGE = 'caddy:2.10.2-alpine';
const CADDYFILE = resolve(__dirname, '../caddy/Caddyfile');
const STARTUP_TIMEOUT_MS = 120_000;
const MAX_BODY_BYTES = 1024;
const INDEX_HTML = '<!doctype html><title>web-tinh</title>';
// Upstream giả cho api: chỉ trả lại đường dẫn nó nhận được.
const FAKE_API_CADDYFILE =
  ':3000 {\n\t@xff path /api/xff\n\trespond @xff "xff:{http.request.header.X-Forwarded-For}"\n\trespond "api-nhan:{http.request.uri.path}"\n}\n';

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function send(
  scheme: 'http' | 'https',
  container: StartedTestContainer,
  path: string,
  options: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const port = container.getMappedPort(scheme === 'http' ? 80 : 443);
  const open = scheme === 'http' ? httpRequest : httpsRequest;
  return new Promise((resolveReply, reject) => {
    const req = open(
      {
        host: container.getHost(),
        port,
        path,
        method: options.method ?? 'GET',
        headers: { host: 'localhost', ...options.headers },
        // Caddy cấp chứng chỉ từ CA nội bộ cho `localhost`, nên test không kiểm chuỗi tin cậy.
        ...(scheme === 'https' ? { servername: 'localhost', rejectUnauthorized: false } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolveReply({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });
}

// Chứng chỉ được cấp bất đồng bộ sau khi Caddy khởi động: thử lại tới khi bắt tay TLS xong.
async function sendHttpsWhenReady(container: StartedTestContainer, path: string, options = {}): Promise<Reply> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      return await send('https', container, path, options);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

function caddyContainer(env: Record<string, string>): GenericContainer {
  return new GenericContainer(CADDY_IMAGE)
    .withEnvironment(env)
    .withCopyFilesToContainer([{ source: CADDYFILE, target: '/etc/caddy/Caddyfile' }]);
}

describe('Caddyfile', () => {
  let network: StartedNetwork;
  let api: StartedTestContainer;
  let caddy: StartedTestContainer;

  const env = {
    SITE_ADDRESS: 'localhost',
    API_UPSTREAM: 'api:3000',
    WEB_ROOT: '/srv/web',
    MAX_BODY_BYTES: String(MAX_BODY_BYTES),
  };

  beforeAll(async () => {
    network = await new Network().start();
    api = await new GenericContainer(CADDY_IMAGE)
      .withNetwork(network)
      .withNetworkAliases('api')
      .withCopyContentToContainer([{ content: FAKE_API_CADDYFILE, target: '/etc/caddy/Caddyfile' }])
      .withWaitStrategy(Wait.forLogMessage(/serving initial configuration/))
      .start();
    caddy = await caddyContainer(env)
      .withNetwork(network)
      .withExposedPorts(80, 443)
      .withCopyContentToContainer([{ content: INDEX_HTML, target: '/srv/web/index.html' }])
      .withWaitStrategy(Wait.forLogMessage(/serving initial configuration/))
      .start();
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await caddy?.stop();
    await api?.stop();
    await network?.stop();
  }, STARTUP_TIMEOUT_MS);

  it('SPEC-4/AC-39: request HTTP được chuyển sang HTTPS', async () => {
    await sendHttpsWhenReady(caddy, '/'); // chờ site đã có chứng chỉ
    const reply = await send('http', caddy, '/duong-dan?x=1');
    expect([301, 302, 307, 308]).toContain(reply.status);
    expect(String(reply.headers.location)).toMatch(/^https:\/\/localhost(:\d+)?\/duong-dan\?x=1$/);
  });

  it('SPEC-4/AC-39: phản hồi HTTPS có header Strict-Transport-Security', async () => {
    const reply = await sendHttpsWhenReady(caddy, '/');
    expect(reply.status).toBe(200);
    expect(String(reply.headers['strict-transport-security'])).toMatch(/max-age=\d+/);
  });

  it('SPEC-4/AC-39: header HSTS có cả ở phản hồi từ api', async () => {
    const reply = await sendHttpsWhenReady(caddy, '/api/ping');
    expect(String(reply.headers['strict-transport-security'])).toMatch(/max-age=\d+/);
  });

  it('PLAN-1/TK-36: file tĩnh của web được phục vụ, đường dẫn của SPA rơi về index.html', async () => {
    const root = await sendHttpsWhenReady(caddy, '/');
    expect(root.body).toBe(INDEX_HTML);
    const route = await sendHttpsWhenReady(caddy, '/inbox/abc');
    expect(route.status).toBe(200);
    expect(route.body).toBe(INDEX_HTML);
  });

  it('PLAN-1/TK-36: /api được proxy tới api, nguyên đường dẫn', async () => {
    const reply = await sendHttpsWhenReady(caddy, '/api/auth/login');
    expect(reply.status).toBe(200);
    expect(reply.body).toBe('api-nhan:/api/auth/login');
  });

  it('PLAN-1/TK-36: /api không kèm đường dẫn con cũng được proxy tới api', async () => {
    const reply = await sendHttpsWhenReady(caddy, '/api');
    expect(reply.status).toBe(200);
    expect(reply.body).toBe('api-nhan:/api');
  });

  it('Báo cáo kiểm thử A1: api nhận đúng một IP của client từ X-Forwarded-For do proxy phía trước đặt; mục đầu do client tự gửi bị bỏ', async () => {
    const honest = await sendHttpsWhenReady(caddy, '/api/xff', { headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(honest.body).toBe('xff:203.0.113.7');
    // Proxy phía trước nối IP thật vào cuối: client gửi kèm "198.51.100.1" thì chuỗi là "198.51.100.1, 203.0.113.7".
    const forged = await sendHttpsWhenReady(caddy, '/api/xff', { headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' } });
    expect(forged.body).toBe('xff:203.0.113.7');
  });

  it('SPEC-4/R-08: body lớn hơn giới hạn từ biến môi trường bị từ chối 413, bằng giới hạn thì qua', async () => {
    const over = await sendHttpsWhenReady(caddy, '/api/mail/send', {
      method: 'POST',
      body: 'x'.repeat(MAX_BODY_BYTES + 1),
    });
    expect(over.status).toBe(413);
    const equal = await sendHttpsWhenReady(caddy, '/api/mail/send', {
      method: 'POST',
      body: 'x'.repeat(MAX_BODY_BYTES),
    });
    expect(equal.status).toBe(200);
  });

  it('PLAN-1/TK-36: caddy validate đạt khi đủ bốn biến, và thất bại khi thiếu hoặc rỗng bất kỳ biến nào', async () => {
    const sleeper = await caddyContainer(env).withEntrypoint(['sleep', 'infinity']).start();
    const validate = (envArgs: string[]) =>
      sleeper.exec(['env', ...envArgs, 'caddy', 'validate', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile']);
    try {
      expect((await validate([])).exitCode).toBe(0);
      for (const name of Object.keys(env)) {
        expect((await validate(['-u', name])).exitCode, `thiếu ${name}`).not.toBe(0);
        if (name !== 'SITE_ADDRESS') {
          expect((await validate([`${name}=`])).exitCode, `${name} rỗng`).not.toBe(0);
        }
      }
    } finally {
      await sleeper.stop();
    }
    // Chín lần `docker exec` nối tiếp: mặc định 5 giây không đủ khi máy bận (đã gặp ở nhiều lần chạy toàn bộ).
  }, 60_000);
});
