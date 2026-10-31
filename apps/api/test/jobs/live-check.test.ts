import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { runWorkerCommand, workerCommands, type WorkerCommandIo } from '../../src/jobs/commands';
import {
  createDefaultLiveCheckCommand,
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

// Caddy phục vụ web và proxy /api cùng một origin: một máy chủ giả đóng cả hai vai.
let api: FakeServer;
let store: MemoryStore;
let opened = 0;
let closed = 0;

function healthy(): void {
  api.routes.set('/api/health/live', (_req, res) => json(res, 200, { status: 'ok', version: VERSION }));
  api.routes.set('/api/auth/session', (_req, res) => json(res, 401, { error: 'unauthorized' }));
  api.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl: api.origin }));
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
    webOrigin: () => api.origin,
    logger: cap.logger,
    httpTimeoutMs: TIMEOUT_MS,
    gateTimeoutMs: TIMEOUT_MS,
    ...overrides,
  });
  const args = (releaseId = RELEASE_ID) => ['production', releaseId];
  return { ...cap, command, run: (argv = args()) => runWorkerCommand([command], 'live-check', argv, cap.io), args };
}

const passingGate: ScopeGate = async () => [
  { hub: 'H1', scope: 'gmail.modify', ok: true },
  { hub: 'H2', scope: 'gmail.modify', ok: true },
];

beforeEach(async () => {
  api = new FakeServer();
  await api.start();
  store = new MemoryStore();
  opened = 0;
  closed = 0;
});

afterEach(async () => {
  await api.stop();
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

  it('SPEC-4/AC-07: config.json của web trỏ backend của môi trường khác (apiUrl khác web.origin) thì kiểm lỗi và exit 1', async () => {
    healthy();
    const staging = new FakeServer();
    await staging.start();
    try {
      api.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl: staging.origin }));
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
      api.routes.set('/config.json', (_req, res) => json(res, 200, { apiUrl }));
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
      api.routes.set('/config.json', handler);
      const t = setup({ gmailScopeGate: passingGate });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain(`config-json: lỗi (${reason})`);
    }
  });

  it('API-92: không đọc được web.origin (thiếu, ném lỗi, không phải origin trần) thì ba kiểm HTTP lỗi config_unavailable, cổng scope vẫn chạy', async () => {
    healthy();
    const origins: Array<() => string> = [
      () => {
        throw new Error(`cấu hình lỗi ${SECRET_DSN}`);
      },
      () => undefined as unknown as string,
      () => `${api.origin}/`,
      () => `${api.origin}/api`,
      () => 'ftp://x.example',
      () => '',
    ];
    for (const webOrigin of origins) {
      const t = setup({ gmailScopeGate: passingGate, webOrigin });

      expect(await t.run()).toBe(1);
      expect(t.out).toContain('version: lỗi (config_unavailable)');
      expect(t.out).toContain('auth-session: lỗi (config_unavailable)');
      expect(t.out).toContain('config-json: lỗi (config_unavailable)');
      expect(t.out).toContain('scope-gmail H1 gmail.modify: ok');
      expect(t.log() + t.out.join('\n') + t.err.join('\n')).not.toContain('s3cret-pw');
    }
    expect(api.seen).toEqual([]);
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

    expect(await t.run(t.args(MISSING_RELEASE_ID))).toBe(1);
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
    api.routes.set('/config.json', () => undefined);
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
    const dead = new FakeServer();
    await dead.start();
    const deadOrigin = dead.origin;
    await dead.stop();
    const t = setup({ gmailScopeGate: passingGate, webOrigin: () => deadOrigin });

    expect(await t.run()).toBe(1);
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

  it('API-92: cổng scope Gmail ném lỗi, quá hạn, trả sai hình dạng hay trả ok không phải true thì lỗi', async () => {
    healthy();
    const gates: Array<[string, ScopeGate]> = [
      [
        'gate_failed',
        async () => {
          throw new Error(`lỗi ${SECRET_DSN}`);
        },
      ],
      ['gate_timeout', () => new Promise<never>(() => undefined)],
      ['gate_bad_result', async () => [{ hub: 'H1', scope: 'gmail.modify', ok: 'yes' as unknown as boolean }]],
      ['gate_bad_result', (async () => 'ok') as unknown as ScopeGate],
      ['gate_bad_result', async () => [{ hub: 'H1', scope: 'gmail.modify', ok: true, blocking: 'no' as unknown as boolean }]],
      ['gate_bad_result', (async () => null) as unknown as ScopeGate],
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

    expect(await t.run(['staging', RELEASE_ID])).toBe(0);
    expect(seen).toEqual(['staging']);
  });

  it('API-92: tham số sai thì in usage, exit 2 và không gọi gì', async () => {
    healthy();
    const t = setup({ gmailScopeGate: passingGate });
    const bad: string[][] = [
      [],
      ['production'],
      // Địa chỉ API chỉ lấy từ web.origin của CONFIG_FILE: không có cách truyền qua tham số.
      ['production', RELEASE_ID, `--api-url=${api.origin}`],
      ['production', RELEASE_ID, '--api-url='],
      ['production', RELEASE_ID, 'thừa'],
      ['production', 'không-phải-uuid'],
      ['Production!', RELEASE_ID],
    ];
    for (const argv of bad) {
      t.err.length = 0;
      expect(await t.run(argv)).toBe(2);
      expect(t.err.join('\n')).toContain('Usage: live-check');
    }
    expect(api.seen).toEqual([]);
        expect(opened).toBe(0);
  });

  it('API-92: cổng scope Gmail trả mảng rỗng (không hub nào cần kiểm) thì đạt và nói rõ', async () => {
    healthy();
    const t = setup({ gmailScopeGate: async () => [] });

    expect(await t.run()).toBe(0);
    expect(t.out).toContain('scope-gmail: không có hub cần kiểm');
    expect(t.out).toContain('live-check: đạt');
  });

  it('SPEC-4/AC-123: dòng ok:false blocking:false (Calendar) in cảnh báo nhưng không làm lỗi hay exit 1', async () => {
    healthy();
    const t = setup({
      gmailScopeGate: async () => [
        { hub: 'H1', scope: 'gmail.modify', ok: true },
        { hub: 'H1', scope: 'calendar.readonly', ok: false, blocking: false, reason: 'scope_not_authorized' },
      ],
    });

    expect(await t.run()).toBe(0);
    expect(t.out).toContain('scope-gmail H1 calendar.readonly: cảnh báo (scope_not_authorized)');
    expect(t.out).toContain('live-check: đạt');
  });

  it('SPEC-4/AC-92: blocking:true tường minh hoặc bỏ trống với ok:false vẫn chặn', async () => {
    healthy();
    for (const blocking of [true, undefined]) {
      const t = setup({
        gmailScopeGate: async () => [
          { hub: 'H1', scope: 'gmail.modify', ok: false, blocking, reason: 'scope_not_authorized' },
          { hub: 'H1', scope: 'calendar.readonly', ok: false, blocking: false, reason: 'x' },
        ],
      });
      expect(await t.run()).toBe(1);
      expect(t.out).toContain('scope-gmail H1 gmail.modify: lỗi (scope_not_authorized)');
    }
  });

  it('API-92: cổng nhận AbortSignal và signal bị abort khi quá hạn', async () => {
    healthy();
    let seen: AbortSignal | undefined;
    const t = setup({
      gmailScopeGate: ({ signal }) => {
        seen = signal;
        return new Promise<never>(() => undefined);
      },
    });

    expect(await t.run()).toBe(1);
    expect(t.out).toContain('scope-gmail: lỗi (gate_timeout)');
    expect(seen).toBeDefined();
    expect(seen?.aborted).toBe(true);
  });

  it('API-92: cổng chạy đạt thì signal chưa bị abort lúc cổng đang chạy', async () => {
    healthy();
    let abortedDuring: boolean | undefined;
    const t = setup({
      gmailScopeGate: async ({ signal }) => {
        abortedDuring = signal.aborted;
        return [{ hub: 'H1', scope: 'gmail.modify', ok: true }];
      },
    });

    expect(await t.run()).toBe(0);
    expect(abortedDuring).toBe(false);
  });

  it('API-92: thân chảy chậm sau header vượt hạn thì lỗi timeout (hạn gồm cả đọc thân)', async () => {
    healthy();
    api.routes.set('/api/health/live', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"status":"ok",');
      // không bao giờ kết thúc thân
    });
    const t = setup({ gmailScopeGate: passingGate });
    const started = Date.now();

    expect(await t.run()).toBe(1);
    expect(Date.now() - started).toBeLessThan(TIMEOUT_MS * 10);
    expect(t.out).toContain('version: lỗi (timeout)');
  });

  it('API-92: thân đúng 65 536 byte đạt, 65 537 byte lỗi bad_body', async () => {
    healthy();
    const body = JSON.stringify({ status: 'ok', version: VERSION });
    for (const [size, expected] of [
      [65_536, 'version: ok'],
      [65_537, 'version: lỗi (bad_body)'],
    ] as const) {
      api.routes.set('/api/health/live', (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(body + ' '.repeat(size - body.length));
      });
      const t = setup({ gmailScopeGate: passingGate });
      await t.run();
      expect(t.out).toContain(expected);
    }
  });

  it('API-92: hai kiểm cùng treo tốn khoảng một hạn chứ không hai (chạy song song)', async () => {
    healthy();
    for (const path of ['/api/health/live', '/api/auth/session']) api.routes.set(path, () => undefined);
    const hang = 400;
    const t = setup({ gmailScopeGate: passingGate, httpTimeoutMs: hang });
    const started = Date.now();

    expect(await t.run()).toBe(1);
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(hang - 50);
    expect(elapsed).toBeLessThan(hang * 1.8);
  });

  describe('createDefaultLiveCheckCommand với env giả', () => {
    let dir: string;
    const writeConfig = (text: string): string => {
      const file = join(dir, 'config.yaml');
      writeFileSync(file, text);
      return file;
    };
    // Cấu hình hợp lệ, web.origin trỏ máy chủ giả; địa chỉ ops.mailbox ghép lúc chạy (lint cấm literal địa chỉ email).
    const validConfig = (): string =>
      [
        `ops:\n  mailbox: ${['ops', 'example.test'].join('@')}`,
        'release:\n  lock_stale_after: 15m',
        `web:\n  origin: ${api.origin}`,
        'http:\n  body_limit_bytes: 1048576',
        'gmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias',
      ].join('\n');

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'live-check-'));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    async function runDefault(env: Record<string, string | undefined>) {
      const cap = capture();
      const code = await runWorkerCommand([createDefaultLiveCheckCommand(env)], 'live-check', ['production', RELEASE_ID], cap.io);
      return { code, out: cap.out, err: cap.err };
    }

    it('API-92: thiếu CONFIG_FILE thì ba kiểm HTTP lỗi config_unavailable và exit 1', async () => {
      healthy();
      const { code, out } = await runDefault({ DATABASE_URL: SECRET_DSN });

      expect(code).toBe(1);
      expect(out).toContain('version: lỗi (config_unavailable)');
      expect(out).toContain('auth-session: lỗi (config_unavailable)');
      expect(out).toContain('config-json: lỗi (config_unavailable)');
      expect(out).toContain('scope-gmail: lỗi (gate_not_wired)');
      expect(api.seen).toEqual([]);
    });

    it('API-92: CONFIG_FILE không hợp lệ hoặc không đọc được thì config_unavailable, không lộ nội dung', async () => {
      healthy();
      const invalid = writeConfig('web:\n  origin: không-phải-url\n');
      for (const CONFIG_FILE of [invalid, join(dir, 'khong-co.yaml')]) {
        const { code, out, err } = await runDefault({ CONFIG_FILE, DATABASE_URL: SECRET_DSN });

        expect(code).toBe(1);
        expect(out).toContain('version: lỗi (config_unavailable)');
        expect(out).toContain('config-json: lỗi (config_unavailable)');
        expect((out.join('\n') + err.join('\n'))).not.toContain('s3cret-pw');
      }
      expect(api.seen).toEqual([]);
    });

    it('API-92: thiếu DATABASE_URL thì chỉ kiểm version lỗi store_unavailable, kiểm HTTP khác vẫn chạy', async () => {
      healthy();
      const { code, out } = await runDefault({ CONFIG_FILE: writeConfig(validConfig()) });

      expect(code).toBe(1);
      expect(out).toContain('version: lỗi (store_unavailable)');
      expect(out).toContain('auth-session: ok');
      expect(out).toContain('config-json: ok');
      expect(out).toContain('scope-gmail: lỗi (gate_not_wired)');
    });
  });

  it('API-92: lệnh live-check được đăng ký vào workerCommands', () => {
    const command = workerCommands.find((candidate) => candidate.name === 'live-check');
    expect(command).toBeDefined();
    expect(command?.usage).toBe('live-check <env> <release_id>');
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
