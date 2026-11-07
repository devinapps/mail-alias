// Registry lệnh worker (DSN-1/CMP-13): `node dist/worker.js <lệnh> [tham số]`, chạy qua SSM Run Command hoặc Operator
// (API-92 `live-check`, API-93 `scope-check`). Lệnh mới đăng ký bằng cách đưa một WorkerCommand vào `workerCommands`.
import { createDefaultLiveCheckCommand } from './live-check';
import { createDefaultScopeCheckCommand } from './scope-check';

export interface WorkerCommandIo {
  out(line: string): void;
  err(line: string): void;
}

export interface WorkerCommand {
  readonly name: string;
  // Một dòng cú pháp, in trong usage.
  readonly usage: string;
  // Trả exit code: 0 thành công, 1 lỗi khi chạy, 2 dùng sai.
  run(args: string[], io: WorkerCommandIo): Promise<number>;
}

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

export const workerCommands: readonly WorkerCommand[] = [createDefaultLiveCheckCommand(), createDefaultScopeCheckCommand()];

export function findWorkerCommand(commands: readonly WorkerCommand[], name: string): WorkerCommand | undefined {
  return commands.find((candidate) => candidate.name === name);
}

export function printWorkerUsage(commands: readonly WorkerCommand[], io: WorkerCommandIo): void {
  io.err('Usage: worker [lệnh] [tham số]  (không có lệnh: chạy các job theo lịch)');
  for (const command of commands) io.err(`  ${command.usage}`);
}

// Lệnh không biết thì in usage và exit 2, không chạy gì.
// Lệnh ném lỗi, hoặc trả exit code không phải số nguyên từ 0 đến 255, thì exit 1.
// Chi tiết lỗi không được in vì có thể mang bí mật; lệnh tự báo nguyên nhân qua `io`.
export async function runWorkerCommand(
  commands: readonly WorkerCommand[],
  name: string,
  args: string[],
  io: WorkerCommandIo,
): Promise<number> {
  const command = findWorkerCommand(commands, name);
  if (!command) {
    printWorkerUsage(commands, io);
    return EXIT_USAGE;
  }
  try {
    const code = await command.run(args, io);
    return Number.isInteger(code) && code >= 0 && code <= 255 ? code : EXIT_FAILURE;
  } catch {
    io.err(`worker: lệnh ${command.name} lỗi không mong đợi`);
    return EXIT_FAILURE;
  }
}
