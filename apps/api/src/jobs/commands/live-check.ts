// Lệnh worker `live-check` (DSN-1/API-92, SPEC-4/T-06): kiểm live sau khi triển khai production.
//   node dist/worker.js live-check <env> <release_id>
// Địa chỉ API của môi trường là `web.origin` trong CONFIG_FILE của máy đang chạy lệnh: Caddy phục vụ web và proxy `/api` cùng
// một origin (DSN-1/RZ-77, infra/caddy/Caddyfile). Không nhận địa chỉ qua tham số nên không có cách truyền nhầm địa chỉ của
// môi trường khác; workflow phải chạy lệnh trên đúng máy của môi trường (CONFIG_FILE quyết định, `env` không chọn nguồn).
// Ba kiểm của SPEC-4/T-06, rồi cổng kiểm scope Gmail (SPEC-4/R-06); mỗi kiểm in một dòng, exit 1 khi bất kỳ kiểm lỗi.
// Cảnh báo hộp thư vận hành và việc đặt "live, kiểm lỗi" là việc của workflow (PLAN-1/TK-43) từ exit code của lệnh này.
import type { Logger } from 'pino';
import { loadConfig } from '../../common/config/config.loader';
import { createLogger } from '../../common/logging/logger';
import { createPoolFromEnv } from '../../db/pool';
import { PostgresReleaseRepository, type ReleaseStore } from '../../ops-cli/release/release.repository';
// Chỉ import kiểu từ index (index import tệp này) để tránh vòng phụ thuộc lúc chạy, nên hằng exit code đặt lại ở đây.
import type { WorkerCommand, WorkerCommandIo } from './index';
import { createDefaultGmailScopeGate } from './scope-gate';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

// Giá trị do kỹ sư chọn, không lấy từ spec: hạn cho mỗi lần gọi HTTP (bao gồm cả đọc thân) và cho cổng scope. Lệnh chạy một
// lần sau mỗi lần phát hành nên 10 giây cho một gọi là đủ rộng mà không để pipeline treo.
export const DEFAULT_HTTP_TIMEOUT_MS = 10_000;
export const DEFAULT_GATE_TIMEOUT_MS = 60_000;
// Thân của API-90 và config.json chỉ vài chục byte; quá 64 KiB là sai hình dạng.
const MAX_BODY_BYTES = 64 * 1024;

// Khóa của `config.json` mang địa chỉ API: DSN-1/RZ-13 chỉ nêu `config.json` do CMP-16 sinh (hiện chỉ nói tới địa chỉ liên hệ),
// chưa có tên khóa cho địa chỉ backend. Tên này do người làm đặt; web-static (PLAN-1/TK-37) phải sinh đúng khóa này.
export const CONFIG_JSON_API_KEY = 'apiUrl';

const RELEASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;
// Định danh hub, scope, lý do do cổng trả: chỉ in khi đúng dạng định danh ngắn (không địa chỉ email, không xuống dòng).
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.-]{1,64}$/;

const USAGE = 'Usage: live-check <env> <release_id>';

// Một dòng kết quả của cổng kiểm scope (scope-gate.ts trên DSN-1/API-93).
export interface ScopeResult {
  // `hub.id` hoặc nhãn không phải địa chỉ email: định danh in ra phải khớp ^[A-Za-z0-9_.-]{1,64}$, không thì lệnh in `?`.
  hub: string;
  scope: string;
  // Chỉ `true` thật mới là đạt.
  ok: boolean;
  // Mặc định true. `false` cùng `ok: false`: lệnh in "cảnh báo" nhưng không tính lỗi, không làm exit 1
  // (SPEC-4/AC-123: Calendar và Drive lỗi thì v2 vẫn ở live).
  blocking?: boolean;
  // Mã lý do ngắn khớp cùng regex định danh; không thì lệnh in `unspecified`.
  reason?: string;
}

// Hợp đồng của cổng kiểm scope (SPEC-4/R-06, SPEC-4/AC-92):
// - Chỉ xét hub enabled không mang dấu "không truy cập được" (SPEC-4/R-12); luôn lấy token mới (SPEC-4/AC-124).
// - Mảng rỗng HỢP LỆ nghĩa là "không hub nào cần kiểm" và được coi là đạt: nếu rỗng bị coi là lỗi thì lần phát hành production
//   đầu tiên (chưa có hub) hay ca mọi hub đang mang dấu sẽ kẹt mãi ở live_check_failed.
// - Scope Gmail lỗi là `ok: false` (chặn); Calendar và Drive lỗi là `ok: false, blocking: false` (SPEC-4/AC-123).
// - `signal` bị abort khi quá hạn: cổng phải dừng việc đang làm (hủy HTTP, nhả kết nối).
// - Ném lỗi, quá hạn hay trả sai hình dạng đều là lỗi.
export type ScopeGate = (context: { env: string; signal: AbortSignal }) => Promise<readonly ScopeResult[]>;

export interface LiveCheckStoreHandle {
  store: Pick<ReleaseStore, 'findDigest'>;
  close(): Promise<void>;
}

export interface LiveCheckDeps {
  open(): LiveCheckStoreHandle;
  // Origin của web và cũng là địa chỉ API của môi trường (`web.origin` trong cấu hình, DSN-1/DM-37). Ném lỗi hay không phải
  // origin trần http(s) thì cả ba kiểm HTTP lỗi `config_unavailable`.
  webOrigin(): string;
  // Chưa nối (mặc định) thì kiểm scope Gmail lỗi `gate_not_wired`: chưa kiểm không bao giờ là đạt.
  gmailScopeGate?: ScopeGate;
  fetch?: typeof fetch;
  httpTimeoutMs?: number;
  gateTimeoutMs?: number;
  logger: Logger;
}

interface CheckResult {
  name: string;
  ok: boolean;
  reason?: string;
  // Lỗi không chặn: in "cảnh báo", không tính vào exit code.
  warning?: boolean;
  // Thay cho "ok" ở dòng đạt.
  message?: string;
}

const pass = (name: string, message?: string): CheckResult => ({ name, ok: true, ...(message ? { message } : {}) });
const fail = (name: string, reason: string): CheckResult => ({ name, ok: false, reason });
const warn = (name: string, reason: string): CheckResult => ({ name, ok: false, warning: true, reason });

type Fetched = { ok: true; status: number; body: string | null } | { ok: false; reason: 'timeout' | 'unreachable' };

class HttpProbe {
  constructor(
    private readonly fetchImpl: typeof fetch,
    private readonly timeoutMs: number,
  ) {}

  // GET không cookie, không Authorization, không theo redirect (3xx là status như mọi status khác); lỗi mạng hay quá hạn
  // (gồm cả lúc đọc thân) thành lý do cố định, không mang thông điệp lỗi.
  async get(url: string, readBody: boolean): Promise<Fetched> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        headers: { accept: 'application/json' },
        signal,
      });
      if (!readBody) {
        await response.body?.cancel().catch(() => undefined);
        return { ok: true, status: response.status, body: null };
      }
      return { ok: true, status: response.status, body: await readCapped(response) };
    } catch {
      return { ok: false, reason: signal.aborted ? 'timeout' : 'unreachable' };
    }
  }

  // 200 và thân là một object JSON; ngoài ra là lý do cố định.
  async getJsonObject(url: string): Promise<{ value: Record<string, unknown> } | { reason: string }> {
    const fetched = await this.get(url, true);
    if (!fetched.ok) return { reason: fetched.reason };
    if (fetched.status !== 200) return { reason: 'unexpected_status' };
    if (fetched.body === null) return { reason: 'bad_body' };
    try {
      const parsed: unknown = JSON.parse(fetched.body);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return { value: parsed as Record<string, unknown> };
      }
    } catch {
      // không phải JSON
    }
    return { reason: 'bad_body' };
  }
}

// Đọc thân tới MAX_BODY_BYTES; quá thì hủy và trả null.
async function readCapped(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

interface Invocation {
  env: string;
  releaseId: string;
}

function isBareOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
}

function parseInvocation(args: readonly string[]): Invocation | null {
  if (args.length !== 2) return null;
  const [env, releaseId] = args as [string, string];
  if (!ENV_NAME.test(env) || !RELEASE_ID.test(releaseId)) return null;
  return { env, releaseId };
}

export function createLiveCheckCommand(deps: LiveCheckDeps): WorkerCommand {
  const { logger } = deps;
  const probe = new HttpProbe(deps.fetch ?? fetch, deps.httpTimeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS);
  const gateTimeoutMs = deps.gateTimeoutMs ?? DEFAULT_GATE_TIMEOUT_MS;

  // Địa chỉ API của môi trường = web.origin; null khi không đọc được hay không phải origin trần.
  function apiOrigin(): string | null {
    try {
      const origin = deps.webOrigin();
      return typeof origin === 'string' && isBareOrigin(origin) ? origin : null;
    } catch {
      return null;
    }
  }

  // (1) DSN-1/API-92: `version` của API-90 bằng `version_id` của bản `release_id` trong bảng `release` (DSN-1/DM-36).
  // Bản cần kiểm là bản pipeline truyền vào qua release_id, không suy ra từ trạng thái: lúc kiểm live chạy, bản vừa deploy còn
  // ở passed_staging (event deploy_production đi kèm kết quả kiểm) hoặc ở live_check_failed (chạy lại kiểm live).
  async function checkVersion(invocation: Invocation): Promise<CheckResult> {
    const origin = apiOrigin();
    if (origin === null) return fail('version', 'config_unavailable');
    let versionId: string | undefined;
    try {
      const handle = deps.open();
      try {
        versionId = (await handle.store.findDigest(invocation.releaseId))?.versionId;
      } finally {
        await handle.close().catch(() => undefined);
      }
    } catch {
      return fail('version', 'store_unavailable');
    }
    if (typeof versionId !== 'string' || versionId === '') return fail('version', 'release_not_found');

    const fetched = await probe.getJsonObject(`${origin}/api/health/live`);
    if ('reason' in fetched) return fail('version', fetched.reason);
    const keys = Object.keys(fetched.value).sort();
    const { status, version } = fetched.value;
    if (keys.length !== 2 || keys[0] !== 'status' || keys[1] !== 'version' || status !== 'ok' || typeof version !== 'string') {
      return fail('version', 'bad_body');
    }
    return version === versionId ? pass('version') : fail('version', 'version_mismatch');
  }

  // (2) DSN-1/API-92: API-03 không kèm cookie phiên phải trả 401; 200 (hay bất kỳ mã nào khác) là lỗi.
  // SPEC-4/AC-06: route được bảo vệ trả 200 khi chưa đăng nhập.
  async function checkAuthSession(): Promise<CheckResult> {
    const origin = apiOrigin();
    if (origin === null) return fail('auth-session', 'config_unavailable');
    const fetched = await probe.get(`${origin}/api/auth/session`, false);
    if (!fetched.ok) return fail('auth-session', fetched.reason);
    return fetched.status === 401 ? pass('auth-session') : fail('auth-session', 'unexpected_status');
  }

  // (3) DSN-1/API-92: `config.json` lấy từ origin web của môi trường phải có địa chỉ API đúng bằng địa chỉ backend của chính
  // môi trường, tức chính `web.origin` (so khớp chuỗi chính xác). SPEC-4/AC-07: web production gọi backend của staging.
  async function checkConfigJson(): Promise<CheckResult> {
    const origin = apiOrigin();
    if (origin === null) return fail('config-json', 'config_unavailable');
    const fetched = await probe.getJsonObject(`${origin}/config.json`);
    if ('reason' in fetched) return fail('config-json', fetched.reason);
    const apiUrl = fetched.value[CONFIG_JSON_API_KEY];
    if (apiUrl === undefined) return fail('config-json', 'api_url_missing');
    return apiUrl === origin ? pass('config-json') : fail('config-json', 'api_url_mismatch');
  }

  // Kiểm scope (SPEC-4/R-06, SPEC-4/AC-92): chưa nối cổng, cổng lỗi, quá hạn hay trả sai hình dạng đều là lỗi (fail-closed).
  // Mảng rỗng là "không hub nào cần kiểm" và đạt (xem hợp đồng của ScopeGate). Dòng ok:false blocking:false chỉ là cảnh báo.
  async function checkGmailScopes(invocation: Invocation): Promise<CheckResult[]> {
    const name = 'scope-gmail';
    if (!deps.gmailScopeGate) return [fail(name, 'gate_not_wired')];
    let timer: NodeJS.Timeout | undefined;
    const controller = new AbortController();
    let results: unknown;
    try {
      results = await Promise.race([
        deps.gmailScopeGate({ env: invocation.env, signal: controller.signal }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new GateTimeout());
          }, gateTimeoutMs);
        }),
      ]);
    } catch (error) {
      return [fail(name, error instanceof GateTimeout ? 'gate_timeout' : 'gate_failed')];
    } finally {
      clearTimeout(timer);
    }
    if (!Array.isArray(results) || !results.every(isScopeResult)) return [fail(name, 'gate_bad_result')];
    if (results.length === 0) return [pass(name, 'không có hub cần kiểm')];
    return results.map((result) => {
      const label = `${name} ${identifier(result.hub)} ${identifier(result.scope)}`;
      if (result.ok === true) return pass(label);
      const reason = typeof result.reason === 'string' && SAFE_IDENTIFIER.test(result.reason) ? result.reason : 'unspecified';
      return result.blocking === false ? warn(label, reason) : fail(label, reason);
    });
  }

  return {
    name: 'live-check',
    usage: 'live-check <env> <release_id>',
    async run(args: string[], io: WorkerCommandIo): Promise<number> {
      const invocation = parseInvocation(args);
      if (invocation === null) {
        io.err(USAGE);
        return EXIT_USAGE;
      }

      // Ba kiểm HTTP độc lập nên chạy song song; cổng scope chạy cùng lúc vì nó cũng có hạn riêng.
      const [version, authSession, configJson, scopes] = await Promise.all([
        checkVersion(invocation),
        checkAuthSession(),
        checkConfigJson(),
        checkGmailScopes(invocation),
      ]);
      const results = [version, authSession, configJson, ...scopes];

      for (const result of results) {
        if (result.ok) io.out(`${result.name}: ${result.message ?? 'ok'}`);
        else if (result.warning) io.out(`${result.name}: cảnh báo (${result.reason})`);
        else io.out(`${result.name}: lỗi (${result.reason})`);
        if (!result.ok) logger.warn({ check: result.name, reason: result.reason }, 'live-check: một kiểm lỗi hay cảnh báo');
      }
      const failed = results.filter((result) => !result.ok && !result.warning);
      if (failed.length === 0) {
        io.out('live-check: đạt');
        return EXIT_OK;
      }
      if (failed.some((result) => result.reason === 'gate_not_wired')) {
        io.err('live-check: kiểm scope Gmail chưa kiểm vì cổng chưa nối (DSN-1/API-93), không coi là đạt');
      }
      io.err(`live-check: lỗi ở ${failed.length} kiểm: ${failed.map((result) => result.name).join(', ')}`);
      return EXIT_FAILURE;
    },
  };
}

class GateTimeout extends Error {}

function isScopeResult(value: unknown): value is ScopeResult {
  if (typeof value !== 'object' || value === null) return false;
  const { hub, scope, ok, blocking } = value as Record<string, unknown>;
  return (
    typeof hub === 'string' &&
    typeof scope === 'string' &&
    typeof ok === 'boolean' &&
    (blocking === undefined || typeof blocking === 'boolean')
  );
}

function identifier(value: string): string {
  return SAFE_IDENTIFIER.test(value) ? value : '?';
}

// Dựng lệnh với phụ thuộc thật: DATABASE_URL từ môi trường (thiếu thì kiểm version lỗi, fail-closed), `web.origin` từ
// CONFIG_FILE. Cổng scope Gmail thật (scope-gate.ts, SPEC-4/R-06) chỉ nối khi có cả CONFIG_FILE và DATABASE_URL (ngữ cảnh Nest của nó cần cả hai);
// thiếu một trong hai thì kiểm scope lỗi `gate_not_wired`, không bao giờ đạt.
export function createDefaultLiveCheckCommand(env: Record<string, string | undefined> = process.env): WorkerCommand {
  // stdout dành cho kết quả của lệnh nên log ra stderr.
  const logger = createLogger({ stream: process.stderr }).child({ component: 'worker' });
  return createLiveCheckCommand({
    logger,
    open: () => {
      const pool = createPoolFromEnv(env, { logger });
      return { store: new PostgresReleaseRepository(pool, logger), close: () => pool.end() };
    },
    webOrigin: () => {
      if (!env.CONFIG_FILE) throw new Error('CONFIG_FILE missing');
      return loadConfig(env.CONFIG_FILE).web.origin;
    },
    ...(env.CONFIG_FILE && env.DATABASE_URL ? { gmailScopeGate: createDefaultGmailScopeGate() } : {}),
  });
}
