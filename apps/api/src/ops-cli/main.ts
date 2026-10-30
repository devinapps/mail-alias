// Điểm vào của mọi lệnh vận hành (DSN-1/CMP-18). Cách gọi cố định, trên bản biên dịch CommonJS:
//   node dist/ops-cli/main.js <lệnh> [tham số]
// Điểm vào chỉ chạy khi tệp này là module chính của tiến trình (require.main === module). Nạp theo cách khác
// (ESM, hay qua `node --import`) thì báo lỗi và exit 1 thay vì thoát 0 im lặng.
import 'reflect-metadata';
import type { DestinationStream, Logger } from 'pino';
import { ConfigError, loadConfig } from '../common/config/config.loader';
import { createLogger } from '../common/logging/logger';
import { createPoolFromEnv } from '../db/pool';
import {
  AlertTestSetupError,
  buildSesAlertSender,
  createAlertTestCommand,
  type AlertSenderSettings,
} from './alert-test.command';
import { createMigrateAccountsCommand } from './migrate-accounts.command';
import { createPipelineAlertCommand } from './pipeline-alert.command';
import { PostgresReleaseLockRepository } from './release/release-lock.repository';
import { PostgresReleaseRepository } from './release/release.repository';
import { createReleaseStateCommand } from './release/release-state.command';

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
    // SPEC-1/R-20, DSN-1/RZ-20: nguồn thật (DynamoDB của app cũ) là PLAN-2/TK-26, cần quyền đọc do owner cấp; chưa có thì lệnh thoát 1 (fail-closed).
    createMigrateAccountsCommand({
      logger,
      source: {
        list: async () => {
          throw new Error('chưa có bộ đọc tài khoản của app cũ (PLAN-2/TK-26)');
        },
      },
      open: () => {
        const pool = createPoolFromEnv(env, { logger });
        return { pool, close: () => pool.end() };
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
