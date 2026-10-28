import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { runWorkerCommand, workerCommands, type WorkerCommandIo } from '../../src/jobs/commands';
import {
  createLiveCheckCommand,
  type LiveCheckDeps,
  type ScopeGate,
} from '../../src/jobs/commands/live-check';
import type { ReleaseStore, ReleaseVersion } from '../../src/ops-cli/release/release.repository';

const RELEASE_ID = '00000000-0000-4000-8000-00000000000a';
const MISSING_RELEASE_ID = '00000000-0000-4000-8000-0000000000ff';
const VERSION = 'c'.repeat(40);
const OTHER_VERSION = 'd'.repeat(40);
const DIGEST = `sha256:${'a'.repeat(64)}`;
const SECRET_DSN = 'postgres://user:s3cret-pw@db.internal/x';
const TIMEOUT_MS = 150;

interface Seen {
  path: string;
  headers: IncomingMessage['headers'];
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

// Máy chủ HTTP giả cục bộ: ghi lại mọi request, trả theo handler của từng đường dẫn.
class FakeServer {
  readonly seen: Seen[] = [];
  readonly routes = new Map<string, Handler>();
  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      this.seen.push({ path: req.url ?? '', headers: req.headers });
      const handler = this.routes.get(req.url ?? '');
      if (handler) handler(req, res);
      else json(res, 404, { error: 'not_found' });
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

  count(path: string): number {
    return this.seen.filter((entry) => entry.path === path).length;
  }
}

class MemoryStore implements Pick<ReleaseStore, 'findDigest'> {
  readonly versions = new Map<string, ReleaseVersion>([[RELEASE_ID, { versionId: VERSION, digest: DIGEST }]]);
  fail = false;
  async findDigest(id: string): Promise<ReleaseVersion | null> {
    if (this.fail) throw new Error(`lỗi kho ${SECRET_DSN}`);
    return this.versions.get(id) ?? null;
  }
}

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      logLines.push(String(chunk));
      done();
    },
  });
  const io: WorkerCommandIo = { out: (line) => out.push(line), err: (line) => err.push(line) };
  return { io, out, err, logger: createLogger({ stream }), log: () => logLines.join('') };
}

let api: FakeServer;
let web: FakeServer;
let store: MemoryStore;
let opened = 0;
let closed = 0;

function healthy(): void {
  api.routes.set('/api/health/live', (_req, res) => json(res, 200, { status: 'ok', version: VERSION }));
  api.routes.set('/api/auth/session', (_req, res) => json(res, 401, { error: 'unauthorized' }));
  web.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl: api.origin }));
}

function setup(overrides: Partial<LiveCheckDeps> = {}) {
  const cap = capture();
  const command = createLiveCheckCommand({
    open: () => {
      opened += 1;
      return {
        store,
        close: async () => {
          closed += 1;
        },
      };
    },
    webOrigin: () => web.origin,
    logger: cap.logger,
    httpTimeoutMs: TIMEOUT_MS,
    gateTimeoutMs: TIMEOUT_MS,
    ...overrides,
  });
  const args = (apiUrl = api.origin, releaseId = RELEASE_ID) => ['production', releaseId, `--api-url=${apiUrl}`];
  return { ...cap, command, run: (argv = args()) => runWorkerCommand([command], 'live-check', argv, cap.io), args };
}

const passingGate: ScopeGate = async () => [
  { hub: 'H1', scope: 'gmail.modify', ok: true },
  { hub: 'H2', scope: 'gmail.modify', ok: true },
];

beforeEach(async () => {
  api = new FakeServer();
  web = new FakeServer();
  await Promise.all([api.start(), web.start()]);
  store = new MemoryStore();
  opened = 0;
  closed = 0;
});

afterEach(async () => {
  await Promise.all([api.stop(), web.stop()]);
});

describe('lệnh worker live-check', () => {
  it('API-92: ba kiểm và cổng scope Gmail đạt thì in từng kiểm rồi exit 0', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });

    const code = await t.run();

    expect(code).toBe(0);
    expect(t.out).toEqual([
      'version: ok',
      'auth-session: ok',
      'config-json: ok',
      'scope-gmail H1 gmail.modify: ok',
      'scope-gmail H2 gmail.modify: ok',
      'live-check: đạt',
    ]);
    expect(opened).toBe(1);
    expect(closed).toBe(1);
  });

  it('SPEC-4/AC-06: route được bảo vệ trả 200 khi gọi không đăng nhập thì kiểm lỗi và exit 1', async () => {
    healthy();
    api.routes.set('/api/auth/session', (_req, res) =>
      json(res, 200, { address: 'x', displayName: 'x', role: 'admin', mustChangePassword: false, resetNotices: [] }),
    );
    const t = setup({ gmailScopeGate: passingGate });

    const code = await t.run();

    expect(code).toBe(1);
    expect(t.out).toContain('auth-session: lỗi (unexpected_status)');
    expect(t.out).toContain('version: ok');
    expect(t.out).not.toContain('live-check: đạt');
    expect(t.err.join('\n')).toContain('auth-session');
  });

  it('SPEC-4/AC-06: chỉ đúng 401 mới đạt, các mã 403, 404, 500, 503 đều lỗi', async () => {
    for (const status of [403, 404, 500, 503, 204]) {
      healthy();
      api.routes.set('/api/auth/session', (_req, res) => json(res, status, {}));
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain('auth-session: lỗi (unexpected_status)');
    }
  });

  it('SPEC-4/AC-06: gọi API-03 không kèm cookie hay Authorization', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });

    await t.run();

    const calls = api.seen.filter((entry) => entry.path === '/api/auth/session');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.cookie).toBeUndefined();
    expect(calls[0]?.headers.authorization).toBeUndefined();
  });

  it('SPEC-4/AC-06: redirect không được theo (302 về trang đăng nhập là lỗi, không đi theo)', async () => {
    healthy();
    api.routes.set('/api/auth/session', (_req, res) => {
      res.writeHead(302, { location: '/login' });
      res.end();
    });
    api.routes.set('/login', (_req, res) => json(res, 401, {}));
    const t = setup({ gmailScopeGate: passingGate });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('auth-session: lỗi (unexpected_status)');
    expect(api.count('/login')).toBe(0);
  });

  it('SPEC-4/AC-07: config.json của web trỏ backend của môi trường khác thì kiểm lỗi và exit 1', async () => {
    healthy();
    const staging = new FakeServer();
    await staging.start();
    try {
      web.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl: staging.origin }));
      const t = setup({ gmailScopeGate: passingGate });

      const code = await t.run();

      expect(code).toBe(1);
      expect(t.out).toContain('config-json: lỗi (api_url_mismatch)');
      expect(t.out).toContain('version: ok');
      expect(t.out).toContain('auth-session: ok');
      expect(t.out.join('\n')).not.toContain(staging.origin);
    } finally {
      await staging.stop();
    }
  });

  it('SPEC-4/AC-07: so khớp chính xác, dấu / cuối, hoa thường, đường dẫn, kiểu khác chuỗi đều lỗi', async () => {
    for (const apiUrl of [`${api.origin}/`, `${api.origin}/api`, api.origin.toUpperCase(), '/api', '', null, 5, [api.origin]]) {
      healthy();
      web.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl }));
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out.some((line) => line.startsWith('config-json: lỗi'))).toBe(true);
    }
  });

  it('API-92: config.json thiếu khóa apiUrl, không phải JSON, không phải object, 404 hoặc redirect đều lỗi', async () => {
    const cases: Array<[string, Handler]> = [
      ['api_url_missing', (_req, res) => json(res, 200, { other: api.origin })],
      ['bad_body', (_req, res) => res.writeHead(200).end('<html>')],
      ['bad_body', (_req, res) => json(res, 200, [api.origin])],
      ['unexpected_status', (_req, res) => json(res, 404, {})],
      [
        'unexpected_status',
        (_req, res) => {
          res.writeHead(301, { location: `${api.origin}/config.json` });
          res.end();
        },
      ],
    ];
    for (const [reason, handler] of cases) {
      healthy();
      web.routes.set('/config.json', handler);
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain(`config-json: lỗi (${reason})`);
    }
  });

  it('API-92: không đọc được origin web từ cấu hình thì chỉ kiểm config-json lỗi, các kiểm khác vẫn chạy', async () => {
    healthy();
    const t = setup({
      gmailScopeGate: passingGate,
      webOrigin: () => {
        throw new Error(`cấu hình lỗi ${SECRET_DSN}`);
      },
    });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('config-json: lỗi (config_unavailable)');
    expect(t.out).toContain('version: ok');
    expect(t.log() + t.out.join('\n') + t.err.join('\n')).not.toContain('s3cret-pw');
  });

  it('API-92: version của API-90 khác version_id của bản trong bảng release thì lỗi', async () => {
    healthy();
    api.routes.set('/api/health/live', (_req, res) => json(res, 200, { status: 'ok', version: OTHER_VERSION }));
    const t = setup({ gmailScopeGate: passingGate });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('version: lỗi (version_mismatch)');
    expect(t.out).toContain('auth-session: ok');
  });

  it('API-92: so khớp version chính xác (khoảng trắng, hoa thường, tiền tố đều lỗi)', async () => {
    for (const version of [` ${VERSION}`, `${VERSION}\n`, VERSION.toUpperCase(), VERSION.slice(0, 7), '']) {
      healthy();
      api.routes.set('/api/health/live', (_req, res) => json(res, 200, { status: 'ok', version }));
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain('version: lỗi (version_mismatch)');
    }
  });

  it('API-92: thân của API-90 sai hình dạng hoặc không phải 200 thì lỗi', async () => {
    const cases: Array<[string, Handler]> = [
      ['unexpected_status', (_req, res) => json(res, 503, { status: 'unavailable' })],
      ['bad_body', (_req, res) => json(res, 200, { status: 'ok' })],
      ['bad_body', (_req, res) => json(res, 200, { status: 'unavailable', version: VERSION })],
      ['bad_body', (_req, res) => json(res, 200, { status: 'ok', version: VERSION, extra: 1 })],
      ['bad_body', (_req, res) => json(res, 200, { status: 'ok', version: 7 })],
      ['bad_body', (_req, res) => res.writeHead(200).end('ok')],
      [
        'unexpected_status',
        (_req, res) => {
          res.writeHead(307, { location: '/api/health/live' });
          res.end();
        },
      ],
    ];
    for (const [reason, handler] of cases) {
      healthy();
      api.routes.set('/api/health/live', handler);
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain(`version: lỗi (${reason})`);
    }
  });

  it('API-92: thân phản hồi quá lớn bị từ chối thay vì đọc hết', async () => {
    healthy();
    api.routes.set('/api/health/live', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      // Hình dạng đúng, chỉ thừa khoảng trắng: chỉ trần độ dài mới chặn được.
      res.end(`${JSON.stringify({ status: 'ok', version: VERSION })}${' '.repeat(200_000)}`);
    });
    const t = setup({ gmailScopeGate: passingGate });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('version: lỗi (bad_body)');
  });

  it('API-92: release_id không có trong bảng release thì kiểm version lỗi', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });

    expect(await t.run(t.args(api.origin, MISSING_RELEASE_ID))).toBe(1);
    expect(t.out).toContain('version: lỗi (release_not_found)');
  });

  it('API-92: kho release lỗi hay không mở được thì kiểm version lỗi, không lộ chuỗi kết nối', async () => {
    healthy();
    store.fail = true;
    const failing = setup({ gmailScopeGate: passingGate });
    expect(await failing.run()).toBe(1);
    expect(failing.out).toContain('version: lỗi (store_unavailable)');

    const unopened = setup({
      gmailScopeGate: passingGate,
      open: () => {
        throw new Error(`thiếu ${SECRET_DSN}`);
      },
    });
    expect(await unopened.run()).toBe(1);
    expect(unopened.out).toContain('version: lỗi (store_unavailable)');
    expect(unopened.out).toContain('auth-session: ok');

    for (const t of [failing, unopened]) {
      expect(t.log() + t.out.join('\n') + t.err.join('\n')).not.toContain('s3cret-pw');
    }
  });

  it('API-92: máy chủ không trả lời trong hạn thì lỗi timeout và lệnh không treo', async () => {
    healthy();
    for (const path of ['/api/health/live', '/api/auth/session']) api.routes.set(path, () => undefined);
    web.routes.set('/config.json', () => undefined);
    const t = setup({ gmailScopeGate: passingGate });
    const started = Date.now();

    const code = await t.run();

    expect(code).toBe(1);
    expect(Date.now() - started).toBeLessThan(TIMEOUT_MS * 10);
    expect(t.out).toContain('version: lỗi (timeout)');
    expect(t.out).toContain('auth-session: lỗi (timeout)');
    expect(t.out).toContain('config-json: lỗi (timeout)');
  });

  it('API-92: không kết nối được tới máy chủ thì lỗi unreachable', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });
    const dead = new FakeServer();
    await dead.start();
    const deadOrigin = dead.origin;
    await dead.stop();

    expect(await t.run(t.args(deadOrigin))).toBe(1);
    expect(t.out).toContain('version: lỗi (unreachable)');
    expect(t.out).toContain('auth-session: lỗi (unreachable)');
  });

  it('API-92: cổng scope Gmail báo lỗi thì in hub và scope lỗi và exit 1', async () => {
    healthy();
    const gate: ScopeGate = async () => [
      { hub: 'H1', scope: 'gmail.modify', ok: false, reason: 'scope_not_authorized' },
      { hub: 'H2', scope: 'gmail.modify', ok: true },
    ];
    const t = setup({ gmailScopeGate: gate });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('scope-gmail H1 gmail.modify: lỗi (scope_not_authorized)');
    expect(t.out).toContain('scope-gmail H2 gmail.modify: ok');
    expect(t.out).toContain('version: ok');
    expect(t.out).not.toContain('live-check: đạt');
  });

  it('API-92: cổng scope Gmail chưa nối thì "chưa kiểm" và exit 1 (không báo đạt giả)', async () => {
    healthy();
    const t = setup();

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('scope-gmail: lỗi (gate_not_wired)');
    expect(t.out).toContain('version: ok');
    expect(t.out).not.toContain('live-check: đạt');
    expect(t.err.join('\n')).toContain('chưa kiểm');
  });

  it('API-92: cổng scope Gmail ném lỗi, quá hạn, trả rỗng hay trả ok không phải true thì lỗi', async () => {
    healthy();
    const gates: Array<[string, ScopeGate]> = [
      [
        'gate_failed',
        async () => {
          throw new Error(`lỗi ${SECRET_DSN}`);
        },
      ],
      ['gate_timeout', () => new Promise<never>(() => undefined)],
      ['gate_no_results', async () => []],
      ['gate_bad_result', async () => [{ hub: 'H1', scope: 'gmail.modify', ok: 'yes' as unknown as boolean }]],
      ['gate_bad_result', (async () => 'ok') as unknown as ScopeGate],
    ];
    for (const [reason, gate] of gates) {
      const t = setup({ gmailScopeGate: gate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain(`scope-gmail: lỗi (${reason})`);
      expect(t.log() + t.out.join('\n') + t.err.join('\n')).not.toContain('s3cret-pw');
    }
  });

  it('API-92: hub, scope và lý do do cổng trả không đúng dạng định danh thì không được in nguyên văn', async () => {
    healthy();
    const injected = ['hub', 'x'].join('@') + '.example';
    const gate: ScopeGate = async () => [{ hub: injected, scope: 'gmail.modify\nlive-check: đạt', ok: false, reason: 'Bearer abc' }];
    const t = setup({ gmailScopeGate: gate });

    expect(await t.run()).toBe(1);
    expect(t.out.join('\n')).not.toContain(injected);
    expect(t.out.join('\n')).not.toContain('Bearer');
    expect(t.out).not.toContain('live-check: đạt');
    expect(t.out).toContain('scope-gmail ? ?: lỗi (unspecified)');
  });

  it('API-92: cổng nhận env của lệnh', async () => {
    healthy();
    const seen: string[] = [];
    const t = setup({
      gmailScopeGate: async ({ env }) => {
        seen.push(env);
        return [{ hub: 'H1', scope: 'gmail.modify', ok: true }];
      },
    });

    expect(await t.run(['staging', RELEASE_ID, `--api-url=${api.origin}`])).toBe(0);
    expect(seen).toEqual(['staging']);
  });

  it('API-92: tham số sai thì in usage, exit 2 và không gọi gì', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });
    const bad: string[][] = [
      [],
      ['production'],
      ['production', RELEASE_ID],
      ['production', RELEASE_ID, `--api-url=${api.origin}/`],
      ['production', RELEASE_ID, `--api-url=${api.origin}/api`],
      ['production', RELEASE_ID, '--api-url=ftp://x.example'],
      ['production', RELEASE_ID, '--api-url='],
      ['production', RELEASE_ID, `--api-url=${api.origin}`, '--api-url=http://127.0.0.1:1'],
      ['production', RELEASE_ID, `--api-url=${api.origin}`, 'thừa'],
      ['production', 'không-phải-uuid', `--api-url=${api.origin}`],
      ['Production!', RELEASE_ID, `--api-url=${api.origin}`],
    ];
    for (const argv of bad) {
      t.err.length = 0;
      expect(await t.run(argv)).toBe(2);
      expect(t.err.join('\n')).toContain('Usage: live-check');
    }
    expect(api.seen).toEqual([]);
    expect(web.seen).toEqual([]);
    expect(opened).toBe(0);
  });

  it('API-92: lệnh live-check được đăng ký vào workerCommands', () => {
    const command = workerCommands.find((candidate) => candidate.name === 'live-check');
    expect(command).toBeDefined();
    expect(command?.usage).toContain('live-check');
  });

  it('API-92: log không chứa chuỗi nhạy cảm và không có cookie hay token', async () => {
    healthy();
    store.fail = true;
    const t = setup({
      gmailScopeGate: async () => {
        throw new Error(`token=abc123 ${SECRET_DSN}`);
      },
    });

    await t.run();

    const everything = t.log() + t.out.join('\n') + t.err.join('\n');
    expect(everything).not.toContain('abc123');
    expect(everything).not.toContain('s3cret-pw');
    expect(everything).not.toContain(SECRET_DSN);
  });
});
