import type { Logger } from 'pino';
import type { RelayedSentResult } from '../mail-index/relayed-sent-fix';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const USAGE = 'Usage: ops-cli fix-relayed-sent [--apply]';

export interface FixRelayedSentDeps {
  logger: Logger;
  open(): { fix: { run(options: { apply: boolean }): Promise<RelayedSentResult> }; close(): Promise<void> };
}

// SPEC-3/R-01: chuyển thư Google Groups bị ghi nhầm là alias đã gửi về thư đến. Mặc định chạy thử, chỉ --apply mới ghi.
export function createFixRelayedSentCommand(deps: FixRelayedSentDeps): OpsCommand {
  return {
    name: 'fix-relayed-sent',
    usage: USAGE.replace('Usage: ops-cli ', ''),
    async run(args, io: CliIo): Promise<number> {
      const apply = args.length === 1 && args[0] === '--apply';
      if (args.length !== 0 && !apply) {
        io.err(USAGE);
        return EXIT_USAGE;
      }
      let handle: ReturnType<FixRelayedSentDeps['open']> | undefined;
      try {
        handle = deps.open();
        const { checked, moved, skipped } = await handle.fix.run({ apply });
        const mode = apply ? 'đã ghi' : 'chạy thử, chưa ghi gì';
        io.out(`fix-relayed-sent (${mode}): đọc lại ${checked} thư, ${moved} dòng chuyển về thư đến, ${skipped} dòng giữ nguyên vì alias không phải người nhận`);
        return EXIT_OK;
      } catch (error) {
        deps.logger.error({ err: error }, 'fix-relayed-sent thất bại');
        io.err('fix-relayed-sent: thất bại');
        return EXIT_FAILURE;
      } finally {
        await handle?.close();
      }
    },
  };
}
