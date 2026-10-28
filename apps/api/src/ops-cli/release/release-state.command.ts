import type { Logger } from 'pino';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from '../main';
import { LOCK_KINDS, type BeginLockRejection, type LockKind, type ReleaseLockStore } from './release-lock.repository';
import type { BuiltReleaseInput, ReleaseStore, ReleaseVersion } from './release.repository';
import {
  ReleaseStateMachine,
  ReleaseTransitionError,
  type ReleaseTransitionResult,
} from './release-state.machine';

// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi khi chạy hay event bị lưới từ chối, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

// Giá trị từ pipeline được kiểm chặt (định dạng và độ dài) trước khi chạm vào kho.
// run_id: id số của GitHub run (tối đa 20 chữ số). release_id: uuid chữ thường (cột `release.id`).
// version_id: git SHA đầy đủ (tag ECR = git SHA, DSN-1/DM-36). digest: image digest của ECR.
const RUN_ID = /^\d{1,20}$/;
const RELEASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
// env của khóa (DSN-1/DM-45 `release_lock.env`): tên môi trường dạng `production`, `staging`.
const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;

const USAGE = [
  'Usage: ops-cli release-state <run_id> built --version-id=<git sha> --digest=sha256:<64 hex>',
  '       ops-cli release-state <run_id> <release_id> run_staging --staging-ok=<true|false>',
  '       ops-cli release-state <run_id> <release_id> deploy_production --deploy-ok=<true|false> [--live-check-ok=<true|false>]',
  '       ops-cli release-state <run_id> <release_id> rerun_live_check --live-check-ok=<true|false>',
  '       ops-cli release-state <run_id> <release_id> rollback',
  '       ops-cli release-state <run_id> begin --env=<env> --kind=<release|rollback|rerun_live_check>',
  '       ops-cli release-state <run_id> heartbeat --env=<env>',
  '       ops-cli release-state <run_id> end --env=<env>',
  '       ops-cli release-state abandon <env> <holder_run_id>',
];

const SETUP_FAILED = 'release-state: không dựng được kết nối tới kho bản ghi, kiểm tra DATABASE_URL';
const STORE_FAILED = 'release-state: kho bản ghi lỗi';
const NOT_HOLDER = 'release-state: run này không còn giữ khóa phát hành';
const LOST_HOLDER = 'release-state: run này không còn giữ khóa phát hành, bản vừa ghi đã bị đánh failed';
const NO_SUCH_LOCK = 'release-state: không có khóa của môi trường này với holder_run_id đã nêu';
const STALE_AFTER_MISSING = 'release-state: thiếu hoặc sai khóa cấu hình release.lock_stale_after (CONFIG_FILE), không lấy khóa';
const BEGIN_REJECTIONS: Record<BeginLockRejection, string> = {
  lock_held: 'release-state: khóa phát hành đang được giữ và chưa quá hạn (release.lock_stale_after), lần này bị từ chối',
  holder_passed_staging: 'release-state: khóa quá hạn nhưng bản của holder cũ ở passed_staging, Operator chạy abandon trước',
  unfinished_release: 'release-state: còn bản phát hành ở built, passed_staging hoặc live_check_failed, lần phát hành mới bị từ chối',
};

// `store` được mở sau khi đầu vào đã hợp lệ và đóng sau mỗi lần chạy.
export interface ReleaseStoreHandle {
  store: ReleaseStore;
  // Khóa phát hành bền (DSN-1/RZ-78): mọi lệnh có run_id kiểm holder qua đây.
  locks: ReleaseLockStore;
  close(): Promise<void>;
}

export interface ReleaseStateDeps {
  open(): ReleaseStoreHandle;
  // release.lock_stale_after theo giây, đọc từ cấu hình (DSN-1/DM-45: không có mặc định). Thiếu nguồn, hoặc nguồn ném lỗi,
  // hoặc không trả số hữu hạn dương thì `begin` exit 1 và không lấy khóa.
  lockStaleAfterSeconds?: () => number;
  // Logger của CLI (stderr).
  logger: Logger;
}

type ParsedInvocation = { runId: string } & (
  | { kind: 'built'; input: BuiltReleaseInput }
  | { kind: 'event'; releaseId: string; event: Record<string, unknown> }
  | { kind: 'rollback'; targetReleaseId: string }
  | { kind: 'begin'; env: string; lockKind: LockKind }
  | { kind: 'heartbeat'; env: string }
  | { kind: 'end'; env: string }
  | { kind: 'abandon'; env: string }
);

// Cờ dạng `--tên=giá trị`, mỗi cờ tối đa một lần, chỉ các tên cho phép; sai thì null.
function parseFlags(tokens: readonly string[], allowed: readonly string[]): Map<string, string> | null {
  const flags = new Map<string, string>();
  for (const token of tokens) {
    const match = /^--([a-z-]+)=(.*)$/s.exec(token);
    if (!match || !allowed.includes(match[1] as string) || flags.has(match[1] as string)) return null;
    flags.set(match[1] as string, match[2] as string);
  }
  return flags;
}

function parseBoolean(value: string | undefined): boolean | undefined {
  return value === 'true' ? true : value === 'false' ? false : undefined;
}

// Sự kiện `newer_release_live` là sự kiện nội bộ của máy (do `apply` phát ra khi bản mới qua kiểm live), nên lệnh không nhận.
// `runId` của lệnh abandon là holder_run_id (run đang giữ khóa), không phải run của người gọi.
function parseInvocation(args: readonly string[]): ParsedInvocation | null {
  if (args[0] === 'abandon') {
    const [, env, holderRunId, ...extra] = args;
    if (env === undefined || holderRunId === undefined || extra.length > 0) return null;
    if (!ENV_NAME.test(env) || !RUN_ID.test(holderRunId)) return null;
    return { kind: 'abandon', runId: holderRunId, env };
  }
  return parseRunInvocation(args);
}

function parseRunInvocation(args: readonly string[]): ParsedInvocation | null {
  const [runId, second, ...rest] = args;
  if (runId === undefined || second === undefined || !RUN_ID.test(runId)) return null;

  if (second === 'begin' || second === 'heartbeat' || second === 'end') {
    const flags = parseFlags(rest, second === 'begin' ? ['env', 'kind'] : ['env']);
    const env = flags?.get('env');
    if (flags === null || env === undefined || !ENV_NAME.test(env)) return null;
    if (second !== 'begin') return { kind: second, runId, env };
    const lockKind = flags.get('kind');
    if (lockKind === undefined || !(LOCK_KINDS as readonly string[]).includes(lockKind)) return null;
    return { kind: 'begin', runId, env, lockKind: lockKind as LockKind };
  }

  if (second === 'built') {
    const flags = parseFlags(rest, ['version-id', 'digest']);
    const versionId = flags?.get('version-id');
    const digest = flags?.get('digest');
    if (versionId === undefined || digest === undefined || !VERSION_ID.test(versionId) || !DIGEST.test(digest)) return null;
    return { kind: 'built', runId, input: { runId, versionId, digest } };
  }

  const [name, ...tokens] = rest;
  if (!RELEASE_ID.test(second) || name === undefined) return null;
  switch (name) {
    case 'run_staging': {
      const stagingOk = parseBoolean(parseFlags(tokens, ['staging-ok'])?.get('staging-ok'));
      return stagingOk === undefined ? null : { kind: 'event', runId, releaseId: second, event: { event: name, staging_ok: stagingOk } };
    }
    case 'deploy_production': {
      const flags = parseFlags(tokens, ['deploy-ok', 'live-check-ok']);
      const deployOk = parseBoolean(flags?.get('deploy-ok'));
      const liveCheckOk = parseBoolean(flags?.get('live-check-ok'));
      if (deployOk === undefined || (flags?.has('live-check-ok') && liveCheckOk === undefined)) return null;
      if (deployOk && liveCheckOk === undefined) return null;
      const event = liveCheckOk === undefined ? { event: name, deploy_ok: deployOk } : { event: name, deploy_ok: deployOk, live_check_ok: liveCheckOk };
      return { kind: 'event', runId, releaseId: second, event };
    }
    case 'rerun_live_check': {
      const liveCheckOk = parseBoolean(parseFlags(tokens, ['live-check-ok'])?.get('live-check-ok'));
      return liveCheckOk === undefined ? null : { kind: 'event', runId, releaseId: second, event: { event: name, live_check_ok: liveCheckOk } };
    }
    case 'rollback':
      // `release_id` của rollback là bản đích (DSN-1/API-99 "release_id đích"); bản đang phục vụ do lệnh tự tìm.
      return tokens.length === 0 ? { kind: 'rollback', runId, targetReleaseId: second } : null;
    default:
      return null;
  }
}

// DSN-1/API-97 (SPEC-4/R-02, SPEC-4/R-03): pipeline đổi trạng thái một bản phát hành theo lưới của SPEC-4 mục 4.
// Event bị lưới từ chối thì exit 1 và không đổi trạng thái (máy chỉ ghi qua `apply`, so-sánh-rồi-ghi trong một giao dịch).
// Thông báo ra màn hình là câu cố định; digest, run_id, chuỗi kết nối và chi tiết lỗi của kho không vào màn hình hay log của
// lệnh (kho tự ghi log nguyên nhân gốc đã che).
// DSN-1/RZ-78: `begin`, `heartbeat`, `end`, `abandon` lấy, giữ và nhả dòng `release_lock`; mọi lệnh khác có run_id kiểm run đó
// còn là holder (và cập nhật heartbeat) trước khi chạm vào bản phát hành, nên run đã mất khóa không đổi được trạng thái nào.
export function createReleaseStateCommand({ open, logger, lockStaleAfterSeconds }: ReleaseStateDeps): OpsCommand {
  return {
    name: 'release-state',
    usage:
      'release-state <run_id> built --version-id=<sha> --digest=sha256:<hex> | <run_id> <release_id> run_staging --staging-ok=<true|false> | deploy_production --deploy-ok=<true|false> [--live-check-ok=<true|false>] | rerun_live_check --live-check-ok=<true|false> | rollback | <run_id> begin --env=<env> --kind=<release|rollback|rerun_live_check> | <run_id> heartbeat --env=<env> | <run_id> end --env=<env> | abandon <env> <holder_run_id>',
    async run(args: string[], io: CliIo): Promise<number> {
      const invocation = parseInvocation(args);
      if (invocation === null) {
        for (const line of USAGE) io.err(line);
        return EXIT_USAGE;
      }

      let handle: ReleaseStoreHandle;
      try {
        handle = open();
      } catch (error) {
        logger.error({ errName: error instanceof Error ? error.name : typeof error }, 'release-state: không dựng được kho bản ghi');
        io.err(SETUP_FAILED);
        return EXIT_FAILURE;
      }
      try {
        return await execute(handle, invocation, io, logger, lockStaleAfterSeconds);
      } finally {
        try {
          await handle.close();
        } catch {
          // đóng kết nối lỗi không đổi kết quả của lệnh
        }
      }
    },
  };
}

// Kết quả của một lệnh khóa: mã thoát và câu cố định trên màn hình (không mang run_id hay chi tiết kho).
function refuse(io: CliIo, logger: Logger, code: string, message: string): number {
  logger.warn({ code }, 'release-state: lệnh khóa bị từ chối');
  io.err(message);
  return EXIT_FAILURE;
}

// `lockStaleAfterSeconds` thiếu, ném lỗi hay không phải số hữu hạn dương: fail-closed, không lấy khóa.
function readStaleAfter(source: (() => number) | undefined): number | null {
  if (source === undefined) return null;
  try {
    const seconds = source();
    return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch {
    return null;
  }
}

async function executeLockCommand(
  locks: ReleaseLockStore,
  invocation: Extract<ParsedInvocation, { kind: 'begin' | 'heartbeat' | 'end' | 'abandon' }>,
  io: CliIo,
  logger: Logger,
  lockStaleAfterSeconds: (() => number) | undefined,
): Promise<number> {
  switch (invocation.kind) {
    case 'begin': {
      const staleAfterSeconds = readStaleAfter(lockStaleAfterSeconds);
      if (staleAfterSeconds === null) return refuse(io, logger, 'lock_stale_after_missing', STALE_AFTER_MISSING);
      const result = await locks.begin({ env: invocation.env, runId: invocation.runId, kind: invocation.lockKind, staleAfterSeconds });
      if (!result.acquired) return refuse(io, logger, result.reason, BEGIN_REJECTIONS[result.reason]);
      logger.info({ lockKind: invocation.lockKind, takenOver: result.takenOver }, 'release-state: đã lấy khóa phát hành');
      io.out(`lock_kind=${invocation.lockKind}`);
      io.out(`lock_taken_over=${result.takenOver}`);
      io.out(`failed_releases=${result.failedReleases}`);
      return EXIT_OK;
    }
    case 'heartbeat':
      if ((await locks.heartbeat(invocation.env, invocation.runId)) !== true) return refuse(io, logger, 'not_holder', NOT_HOLDER);
      return EXIT_OK;
    case 'end':
    case 'abandon': {
      const result =
        invocation.kind === 'end'
          ? await locks.end(invocation.env, invocation.runId)
          : await locks.abandon(invocation.env, invocation.runId);
      if (result.released !== true) {
        return refuse(io, logger, 'not_holder', invocation.kind === 'end' ? NOT_HOLDER : NO_SUCH_LOCK);
      }
      logger.info({ failedReleases: result.failedReleases }, `release-state: đã nhả khóa phát hành (${invocation.kind})`);
      io.out(`failed_releases=${result.failedReleases}`);
      return EXIT_OK;
    }
  }
}

async function execute(
  { store, locks }: ReleaseStoreHandle,
  invocation: ParsedInvocation,
  io: CliIo,
  logger: Logger,
  lockStaleAfterSeconds: (() => number) | undefined,
): Promise<number> {
  try {
    if (
      invocation.kind === 'begin' ||
      invocation.kind === 'heartbeat' ||
      invocation.kind === 'end' ||
      invocation.kind === 'abandon'
    ) {
      return await executeLockCommand(locks, invocation, io, logger, lockStaleAfterSeconds);
    }
    // DSN-1/RZ-78: run chỉ đổi được trạng thái khi còn là holder_run_id; kiểm trước mọi đọc hay ghi bản phát hành.
    if ((await locks.touchHolder(invocation.runId)) !== true) return refuse(io, logger, 'not_holder', NOT_HOLDER);
    // Hai bước (kiểm rồi ghi) không nằm trong một giao dịch (kho TK-33 và máy trạng thái không nhận khóa), nên giữa hai bước
    // `end` hay `abandon` của run có thể chen vào. Sau mỗi lần ghi thành công kiểm holder LẦN HAI (`stillHolder`); không còn
    // là holder thì bù trừ: đánh failed mọi dòng built và passed_staging của run rồi exit 1. Hai chiều đều được phủ:
    // Nếu `end` chạy SAU lần ghi thì chính `end` đánh failed bản built vừa ghi (kho khóa, một giao dịch). Nếu `end` chạy TRƯỚC
    // lần ghi (lệnh đến muộn, ví dụ qua SSM sau khi workflow bị hủy) thì lần kiểm thứ hai thấy khóa đã mất.
    // Không có bù trừ thì dòng built mồ côi chặn mọi `begin` kind release (SPEC-4/AC-105) và `abandon` không gỡ được vì cần dòng khóa.
    // Lần kiểm này cũng cập nhật heartbeat của khóa còn giữ.
    const stillHolder = async (): Promise<boolean> => {
      if ((await locks.touchHolder(invocation.runId)) === true) return true;
      await locks.failUnfinished(invocation.runId);
      return false;
    };
    if (invocation.kind === 'built') {
      const releaseId = await store.createBuilt(invocation.input);
      if (!(await stillHolder())) return refuse(io, logger, 'lost_holder', LOST_HOLDER);
      io.out(`release_id=${releaseId}`);
      return EXIT_OK;
    }
    const machine = new ReleaseStateMachine(store);
    let result: ReleaseTransitionResult;
    let restored: ReleaseVersion | null = null;
    if (invocation.kind === 'rollback') {
      // TK-32: máy nhận bản BỊ rollback (bản đang phục vụ production: live_check_failed nếu có, không thì live).
      const serving = (await store.findLiveCheckFailed()) ?? (await store.findLive());
      if (serving === null) throw new ReleaseTransitionError('release_not_found');
      // version_id và digest của bản đích đọc TRƯỚC khi ghi: đọc lỗi thì chưa đổi gì, thay vì đã rollback mà không có gì để
      // TK-44 triển khai lại. Máy chỉ chấp nhận đích là bản trước, nên đây cũng là bản được khôi phục.
      restored = await store.findDigest(invocation.targetReleaseId);
      if (restored === null) throw new ReleaseTransitionError('release_not_found');
      result = await machine.apply(serving.id, { event: 'rollback', target_release_id: invocation.targetReleaseId });
    } else {
      result = await machine.apply(invocation.releaseId, invocation.event);
    }
    if (!(await stillHolder())) return refuse(io, logger, 'lost_holder', LOST_HOLDER);
    logger.info({ releaseId: result.releaseId, from: result.from, to: result.to }, 'release-state: đã áp dụng sự kiện');
    // Dòng key=value để pipeline chuyển thẳng vào $GITHUB_OUTPUT. Digest và version_id không phải bí mật nhưng không vào log.
    io.out(`from_state=${result.from}`);
    io.out(`to_state=${result.to}`);
    if (result.restoredReleaseId !== undefined && restored !== null) {
      io.out(`restored_release_id=${result.restoredReleaseId}`);
      io.out(`restored_version_id=${restored.versionId}`);
      io.out(`restored_digest=${restored.digest}`);
    }
    return EXIT_OK;
  } catch (error) {
    if (error instanceof ReleaseTransitionError) {
      logger.warn({ code: error.code }, 'release-state: sự kiện bị từ chối');
      io.err(error.message);
    } else {
      // Kho đã tự ghi log nguyên nhân gốc đã che; ở đây chỉ còn câu cố định.
      logger.error({ errName: error instanceof Error ? error.name : typeof error }, 'release-state: kho bản ghi lỗi');
      io.err(STORE_FAILED);
    }
    return EXIT_FAILURE;
  }
}
