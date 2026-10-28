import type { Logger } from 'pino';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from '../main';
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

const USAGE = [
  'Usage: ops-cli release-state <run_id> built --version-id=<git sha> --digest=sha256:<64 hex>',
  '       ops-cli release-state <run_id> <release_id> run_staging --staging-ok=<true|false>',
  '       ops-cli release-state <run_id> <release_id> deploy_production --deploy-ok=<true|false> [--live-check-ok=<true|false>]',
  '       ops-cli release-state <run_id> <release_id> rerun_live_check --live-check-ok=<true|false>',
  '       ops-cli release-state <run_id> <release_id> rollback',
];

const SETUP_FAILED = 'release-state: không dựng được kết nối tới kho bản ghi, kiểm tra DATABASE_URL';
const STORE_FAILED = 'release-state: kho bản ghi lỗi';

// `store` được mở sau khi đầu vào đã hợp lệ và đóng sau mỗi lần chạy.
export interface ReleaseStoreHandle {
  store: ReleaseStore;
  close(): Promise<void>;
}

export interface ReleaseStateDeps {
  open(): ReleaseStoreHandle;
  // Logger của CLI (stderr).
  logger: Logger;
}

type ParsedInvocation =
  | { kind: 'built'; input: BuiltReleaseInput }
  | { kind: 'event'; releaseId: string; event: Record<string, unknown> }
  | { kind: 'rollback'; targetReleaseId: string };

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
function parseInvocation(args: readonly string[]): ParsedInvocation | null {
  const [runId, second, ...rest] = args;
  if (runId === undefined || second === undefined || !RUN_ID.test(runId)) return null;

  if (second === 'built') {
    const flags = parseFlags(rest, ['version-id', 'digest']);
    const versionId = flags?.get('version-id');
    const digest = flags?.get('digest');
    if (versionId === undefined || digest === undefined || !VERSION_ID.test(versionId) || !DIGEST.test(digest)) return null;
    return { kind: 'built', input: { runId, versionId, digest } };
  }

  const [name, ...tokens] = rest;
  if (!RELEASE_ID.test(second) || name === undefined) return null;
  switch (name) {
    case 'run_staging': {
      const stagingOk = parseBoolean(parseFlags(tokens, ['staging-ok'])?.get('staging-ok'));
      return stagingOk === undefined ? null : { kind: 'event', releaseId: second, event: { event: name, staging_ok: stagingOk } };
    }
    case 'deploy_production': {
      const flags = parseFlags(tokens, ['deploy-ok', 'live-check-ok']);
      const deployOk = parseBoolean(flags?.get('deploy-ok'));
      const liveCheckOk = parseBoolean(flags?.get('live-check-ok'));
      if (deployOk === undefined || (flags?.has('live-check-ok') && liveCheckOk === undefined)) return null;
      if (deployOk && liveCheckOk === undefined) return null;
      const event = liveCheckOk === undefined ? { event: name, deploy_ok: deployOk } : { event: name, deploy_ok: deployOk, live_check_ok: liveCheckOk };
      return { kind: 'event', releaseId: second, event };
    }
    case 'rerun_live_check': {
      const liveCheckOk = parseBoolean(parseFlags(tokens, ['live-check-ok'])?.get('live-check-ok'));
      return liveCheckOk === undefined ? null : { kind: 'event', releaseId: second, event: { event: name, live_check_ok: liveCheckOk } };
    }
    case 'rollback':
      // `release_id` của rollback là bản đích (DSN-1/API-99 "release_id đích"); bản đang phục vụ do lệnh tự tìm.
      return tokens.length === 0 ? { kind: 'rollback', targetReleaseId: second } : null;
    default:
      return null;
  }
}

// DSN-1/API-97 (SPEC-4/R-02, SPEC-4/R-03): pipeline đổi trạng thái một bản phát hành theo lưới của SPEC-4 mục 4.
// Event bị lưới từ chối thì exit 1 và không đổi trạng thái (máy chỉ ghi qua `apply`, so-sánh-rồi-ghi trong một giao dịch).
// Thông báo ra màn hình là câu cố định; digest, run_id, chuỗi kết nối và chi tiết lỗi của kho không vào màn hình hay log của
// lệnh (kho tự ghi log nguyên nhân gốc đã che). `begin`, `heartbeat`, `end`, `abandon` của khóa phát hành thuộc TK-34.
export function createReleaseStateCommand({ open, logger }: ReleaseStateDeps): OpsCommand {
  return {
    name: 'release-state',
    usage:
      'release-state <run_id> built --version-id=<sha> --digest=sha256:<hex> | <run_id> <release_id> run_staging --staging-ok=<true|false> | deploy_production --deploy-ok=<true|false> [--live-check-ok=<true|false>] | rerun_live_check --live-check-ok=<true|false> | rollback',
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
        return await execute(handle.store, invocation, io, logger);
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

async function execute(store: ReleaseStore, invocation: ParsedInvocation, io: CliIo, logger: Logger): Promise<number> {
  try {
    if (invocation.kind === 'built') {
      io.out(`release_id=${await store.createBuilt(invocation.input)}`);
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
