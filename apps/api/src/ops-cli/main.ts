import 'reflect-metadata';
import { loadConfig } from '../common/config/config.loader';
import { createLogger } from '../common/logging/logger';
import { buildSesAlertSender, createAlertTestCommand, type AlertSenderSettings } from './alert-test.command';

// DSN-1/CMP-18: một điểm vào cho mọi lệnh vận hành; mỗi lệnh đăng ký một OpsCommand vào danh sách.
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

// Cấu hình môi trường lấy từ tệp CONFIG_FILE (DSN-1/DM-37). `settings` là region và địa chỉ gửi của SES: khóa cấu hình
// cho hai giá trị này chưa được owner chốt (PLAN-1), nên chưa có nguồn thật; thiếu thì lệnh thoát 1 (fail-closed).
export function defaultCommands(
  env: Record<string, string | undefined>,
  settings: AlertSenderSettings | undefined = undefined,
): OpsCommand[] {
  return [
    createAlertTestCommand({
      createSender: () => {
        if (!env.CONFIG_FILE) throw new Error('Thiếu CONFIG_FILE');
        if (!settings) throw new Error('Chưa có nguồn cấu hình region và địa chỉ gửi của SES');
        return buildSesAlertSender(loadConfig(env.CONFIG_FILE), settings, createLogger().child({ component: 'ops-cli' }));
      },
    }),
  ];
}

// Chỉ chạy khi là điểm vào của tiến trình, để test import được runOpsCli mà không kích hoạt CLI.
if (typeof module !== 'undefined' && require.main === module) {
  const io: CliIo = { out: (line) => console.log(line), err: (line) => console.error(line) };
  runOpsCli(process.argv.slice(2), defaultCommands(process.env), io).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      io.err('ops-cli: lỗi không mong đợi');
      process.exitCode = EXIT_FAILURE;
    },
  );
}
