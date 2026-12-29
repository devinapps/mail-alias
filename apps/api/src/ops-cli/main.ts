// Điểm vào của mọi lệnh vận hành (DSN-1/CMP-18). Cách gọi cố định, trên bản biên dịch CommonJS:
//   node dist/ops-cli/main.js <lệnh> [tham số]
// Điểm vào chỉ chạy khi tệp này là module chính của tiến trình (require.main === module). Nạp theo cách khác
// (ESM, hay qua `node --import`) thì báo lỗi và exit 1 thay vì thoát 0 im lặng.
import 'reflect-metadata';
import type { DestinationStream, Logger } from 'pino';
import { ConfigError, loadConfig } from '../common/config/config.loader';
import { createLogger } from '../common/logging/logger';
import { createPoolFromEnv } from '../db/pool';
import { DirectoryClient } from '../google/directory.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { googleOptionsFromConfig } from '../google/google-runtime';
import { ImpersonationGate } from '../google/impersonation-gate';
import { LegacyStateInit } from '../mail-index/legacy-state-init';
import { RelayedSentFix } from '../mail-index/relayed-sent-fix';
import { systemClock } from '../google/read-back';
import { TokenProvider } from '../google/token-provider';
import { AddressLock } from '../provisioning/address-lock';
import { HubLoadReader } from '../provisioning/hub-load.reader';
import { HubRepository } from '../provisioning/hub.repository';
import { ReadyService } from '../provisioning/ready.service';
import { ProvisioningStepRepository } from '../provisioning/provisioning-step.repository';
import { SlotReservationService } from '../provisioning/slot-reservation.service';
import { ProbeInboundStep } from '../provisioning/steps/probe-inbound.step';
import { ProbeOutboundStep } from '../provisioning/steps/probe-outbound.step';
import type { Pool } from 'pg';
import {
  AlertTestSetupError,
  buildSesAlertSender,
  createAlertTestCommand,
  type AlertSenderSettings,
} from './alert-test.command';
import { DynamoAccountSource } from './legacy/dynamodb-account-source';
import { createDynamoScanner } from './legacy/dynamodb-scanner';
import { createHashFormatReportCommand } from './legacy/hash-format-report';
import type { LegacyAccountSource } from './legacy/legacy-account-source';
import { createFixRelayedSentCommand } from './fix-relayed-sent.command';
import { createMigrateAccountsCommand } from './migrate-accounts.command';
import { createMigrateMailStateCommand } from './migrate-mail-state.command';
import { createMigrateCommand } from './migrate/migrate.command';
import type { MigrateGoogle } from './migrate/migrate.service';
import { DynamoOldAppReader, type OldAppReader } from './migrate/old-app.reader';
import { awsCliParameterStore, createInviteProofSwitchCommand } from './invite-proof-switch.command';
import { awsCliSessionIdentity } from './mfa-session';
import { createPipelineAlertCommand } from './pipeline-alert.command';
import { PostgresReleaseLockRepository } from './release/release-lock.repository';
import { PostgresReleaseRepository } from './release/release.repository';
import { createReleaseStateCommand } from './release/release-state.command';
import { awsCliInstanceEndpoint, awsCliRestoreRds, createRestoreBackupCommand } from './restore-backup.command';
import { RestoreService } from './restore/restore.service';
import { AuditService } from '../audit/audit.service';
import { StagedFileCleanerImpl } from '../temp-files/staged-file.cleaner';
import { TempFileStore } from '../temp-files/temp-file-store';

// Mỗi lệnh đăng ký một OpsCommand vào danh sách.
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface OpsCommand {
  readonly name: string;
  // Một dòng cú pháp, in trong usage.
  readonly usage: string;
  // Trả exit code: 0 thành công, 1 lỗi khi chạy, 2 dùng sai.
  run(args: string[], io: CliIo): Promise<number>;
}

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

export function printUsage(commands: readonly OpsCommand[], io: CliIo): void {
  io.err('Usage: ops-cli <lệnh> [tham số]');
  for (const command of commands) io.err(`  ${command.usage}`);
}

// Lệnh không biết hoặc thiếu lệnh: in usage và thoát khác 0, không chạy gì.
export async function runOpsCli(argv: readonly string[], commands: readonly OpsCommand[], io: CliIo): Promise<number> {
  const [name, ...args] = argv;
  const command = commands.find((candidate) => candidate.name === name);
  if (!command) {
    printUsage(commands, io);
    return EXIT_USAGE;
  }
  return command.run(args, io);
}

// Log của CLI ra stderr: stdout dành cho kết quả của lệnh.
export function createCliLogger(stream: DestinationStream = process.stderr): Logger {
  return createLogger({ stream }).child({ component: 'ops-cli' });
}

function loadConfigOrThrow(file: string) {
  try {
    return loadConfig(file);
  } catch (error) {
    // ConfigError chỉ mang tên khóa; lỗi đọc tệp thì không mang gì (đường dẫn và lý do hệ thống không vào log).
    throw new AlertTestSetupError('config_invalid', error instanceof ConfigError ? error.keys : []);
  }
}

// DSN-1/DEC-17: DynamoDB của app cũ, chỉ đọc. LEGACY_AWS_REGION bắt buộc (thiếu thì lệnh thoát 1, fail-closed); thông tin xác thực theo
// chuỗi mặc định của AWS SDK (quyền đọc do owner cấp). LEGACY_DYNAMODB_ENDPOINT chỉ để trỏ vào DynamoDB Local khi thử.
export function legacyAccountSource(env: Record<string, string | undefined>): LegacyAccountSource {
  return {
    list: () => {
      if (!env.LEGACY_AWS_REGION) throw new Error('LEGACY_AWS_REGION missing');
      const credentials = env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } : undefined;
      const scanner = createDynamoScanner({ region: env.LEGACY_AWS_REGION, endpoint: env.LEGACY_DYNAMODB_ENDPOINT || undefined, credentials });
      return new DynamoAccountSource(scanner, env.LEGACY_ALIASES_TABLE || 'alias-mail-aliases').list();
    },
  };
}

// Cùng nguồn và cùng điều kiện với legacyAccountSource (DSN-1/DEC-17).
export function legacyOldAppReader(env: Record<string, string | undefined>): OldAppReader {
  return {
    read: () => {
      if (!env.LEGACY_AWS_REGION) throw new Error('LEGACY_AWS_REGION missing');
      const credentials = env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY } : undefined;
      const scanner = createDynamoScanner({ region: env.LEGACY_AWS_REGION, endpoint: env.LEGACY_DYNAMODB_ENDPOINT || undefined, credentials });
      return new DynamoOldAppReader(scanner, env.LEGACY_ALIASES_TABLE || 'alias-mail-aliases').read();
    },
  };
}

// PLAN-3/TK-53, DSN-1/DEC-11: Google cho `migrate --apply`, dựng từ cấu hình môi trường (CONFIG_FILE) và pool của lệnh, cùng cách của GoogleModule.registerFromConfig
// (WIF của role IAM, hub đọc từ bảng hub). Không dùng NestJS: lệnh chỉ cần cổng giữ chỗ, khóa địa chỉ và kiểm ready.
export function migrateGoogle(env: Record<string, string | undefined>, pool: Pool, logger: Logger): MigrateGoogle {
  const { config, options, auth } = googleAuth(env, pool, logger);
  const directory = new DirectoryClient(auth, { directoryAdmin: options.directoryAdmin });
  const mail = new GmailMailClient(auth);
  const probeMailbox = config.google.probe_mailboxes[0]!;
  return {
    lock: new AddressLock(pool),
    slots: new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directory)),
    ready: new ReadyService(pool, new ProvisioningStepRepository(pool), new ProbeInboundStep(mail, probeMailbox), new ProbeOutboundStep(mail, probeMailbox)),
    clock: systemClock,
  };
}

// Xác thực Google từ CONFIG_FILE, chung cho `migrate --apply` và `migrate-mail-state`; thiếu CONFIG_FILE thì ném (fail-closed).
function googleAuth(env: Record<string, string | undefined>, pool: Pool, logger: Logger) {
  if (!env.CONFIG_FILE) throw new Error('CONFIG_FILE missing');
  const config = loadConfig(env.CONFIG_FILE);
  const options = googleOptionsFromConfig(config, pool);
  const auth = new GoogleAuthService(
    new ImpersonationGate({
      logger,
      hubAddresses: options.hubAddresses,
      directoryAdmin: options.directoryAdmin,
      probeMailboxes: options.probeMailboxes,
      linkedMailboxes: options.linkedMailboxes,
    }),
    new TokenProvider({ serviceAccount: options.serviceAccount, federatedToken: options.federatedToken, logger }),
  );
  return { config, options, auth };
}

// Cấu hình môi trường lấy từ tệp CONFIG_FILE (DSN-1/DM-37). `settings` là region và địa chỉ gửi của SES: khóa cấu hình
// cho hai giá trị này chưa được owner chốt (PLAN-1), nên chưa có nguồn thật; thiếu thì lệnh thoát 1 (fail-closed).
export function defaultCommands(
  env: Record<string, string | undefined>,
  settings: AlertSenderSettings | undefined = undefined,
  logger: Logger = createCliLogger(),
): OpsCommand[] {
  // Chung cho alert-test và pipeline-alert: cùng nguồn cấu hình và cùng mã lý do khi không dựng được bộ gửi.
  const createSender = () => {
    if (!env.CONFIG_FILE) throw new AlertTestSetupError('config_file_missing');
    const config = loadConfigOrThrow(env.CONFIG_FILE);
    if (!settings) throw new AlertTestSetupError('sender_settings_missing');
    return buildSesAlertSender(config, settings, logger);
  };
  // Pool do `open()` của lệnh migrate tạo; `google()` chạy sau `open()` nên dùng lại đúng pool đó.
  let migratePool: Pool | undefined;
  return [
    createAlertTestCommand({ logger, createSender }),
    // DSN-1/API-98: job `alert` của workflow release gọi qua ssm-run.sh; dựng bộ gửi chỉ sau khi cú pháp hợp lệ.
    createPipelineAlertCommand({ logger, createSender }),
    // DSN-1/API-97: DATABASE_URL (chuỗi kết nối) đọc từ môi trường; thiếu thì lệnh thoát 1 (fail-closed).
    createReleaseStateCommand({
      logger,
      open: () => {
        const pool = createPoolFromEnv(env, { logger });
        return {
          store: new PostgresReleaseRepository(pool, logger),
          locks: new PostgresReleaseLockRepository(pool, logger),
          close: () => pool.end(),
        };
      },
      // DSN-1/DM-45: release.lock_stale_after không có mặc định; thiếu CONFIG_FILE hay khóa thì ném, lệnh `begin` exit 1.
      lockStaleAfterSeconds: () => {
        if (!env.CONFIG_FILE) throw new Error('CONFIG_FILE missing');
        return loadConfig(env.CONFIG_FILE).release.lock_stale_after;
      },
    }),
    // SPEC-1/ASM-01: thống kê định dạng băm thật trước khi chuyển.
    createHashFormatReportCommand({ source: legacyAccountSource(env) }),
    // SPEC-1/R-20, DSN-1/RZ-20: nguồn là DynamoDB của app cũ (PLAN-2/TK-26); thiếu LEGACY_AWS_REGION thì lệnh thoát 1 (fail-closed).
    createMigrateAccountsCommand({
      logger,
      source: legacyAccountSource(env),
      open: () => {
        const pool = createPoolFromEnv(env, { logger });
        return { pool, close: () => pool.end() };
      },
    }),
    // SPEC-2/R-22, DSN-1/RZ-43: hub và alias của app cũ. `--preview` chỉ cần DynamoDB và PostgreSQL; `--apply` còn dựng Google từ CONFIG_FILE
    // (migrateGoogle); thiếu CONFIG_FILE hay khóa cấu hình thì ném và lệnh exit 1 (fail-closed).
    createMigrateCommand({
      logger,
      reader: legacyOldAppReader(env),
      open: () => {
        migratePool = createPoolFromEnv(env, { logger });
        const pool = migratePool;
        return { pool, close: () => pool.end() };
      },
      google: () => migrateGoogle(env, migratePool!, logger),
    }),
    // SPEC-3/R-31, DSN-1/RZ-75: trạng thái mail từ label chung của app cũ; cần DATABASE_URL và CONFIG_FILE (Gmail của hub), thiếu thì exit 1.
    createMigrateMailStateCommand({
      logger,
      open: () => {
        const pool = createPoolFromEnv(env, { logger });
        try {
          return { init: new LegacyStateInit(pool, new GmailMailClient(googleAuth(env, pool, logger).auth)), close: () => pool.end() };
        } catch (error) {
          void pool.end();
          throw error;
        }
      },
    }),
    // SPEC-3/R-01: sửa thư Groups đã lập chỉ mục nhầm là alias gửi; cùng nguồn cấu hình với migrate-mail-state.
    createFixRelayedSentCommand({
      logger,
      open: () => {
        const pool = createPoolFromEnv(env, { logger });
        try {
          return { fix: new RelayedSentFix(pool, new GmailMailClient(googleAuth(env, pool, logger).auth)), close: () => pool.end() };
        } catch (error) {
          void pool.end();
          throw error;
        }
      },
    }),
    // DSN-1/API-96, DSN-1/RZ-99: công tắc bằng chứng mời mail, chạy trên máy Operator bằng phiên Identity Center có MFA.
    createInviteProofSwitchCommand({ session: awsCliSessionIdentity, ssm: awsCliParameterStore() }),
    // DSN-1/API-95, DSN-1/RZ-83: khôi phục theo thời điểm ra instance mới rồi áp lên DB đang chạy (DATABASE_URL). Instance nguồn
    // của môi trường lấy từ RESTORE_SOURCE_DB_INSTANCE; instance mới dùng cùng thông tin đăng nhập, khác host. Thiếu thì exit 1.
    createRestoreBackupCommand({
      session: awsCliSessionIdentity,
      now: () => new Date(),
      rds: awsCliRestoreRds(() => {
        if (!env.RESTORE_SOURCE_DB_INSTANCE) throw new Error('RESTORE_SOURCE_DB_INSTANCE missing');
        return env.RESTORE_SOURCE_DB_INSTANCE;
      }),
      apply: async (instance, input) => {
        if (!env.DATABASE_URL) throw new Error('DATABASE_URL missing');
        const sourceUrl = new URL(env.DATABASE_URL);
        sourceUrl.hostname = await awsCliInstanceEndpoint(instance);
        const live = createPoolFromEnv(env, { logger });
        const source = createPoolFromEnv({ DATABASE_URL: sourceUrl.toString() }, { logger });
        try {
          await new RestoreService(live, new AuditService(live), new StagedFileCleanerImpl(new TempFileStore(''))).apply(source, input);
        } finally {
          await Promise.all([live.end(), source.end()]);
        }
      },
    }),
  ];
}

const io: CliIo = { out: (line) => console.log(line), err: (line) => console.error(line) };

if (typeof module !== 'undefined' && require.main === module) {
  runOpsCli(process.argv.slice(2), defaultCommands(process.env), io).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      io.err('ops-cli: lỗi không mong đợi');
      process.exitCode = EXIT_FAILURE;
    },
  );
} else if (/[\\/]ops-cli[\\/]main\.[cm]?[jt]s$/.test(process.argv[1] ?? '')) {
  // Được chạy trực tiếp nhưng không ở dạng CommonJS (ví dụ ESM): không có require.main nên không chạy được lệnh.
  io.err('ops-cli: phải chạy bằng CommonJS: node dist/ops-cli/main.js <lệnh> [tham số]');
  process.exitCode = EXIT_FAILURE;
}
