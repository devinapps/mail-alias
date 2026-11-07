import type { Logger } from 'pino';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const USAGE = 'Usage: ops-cli migrate-mail-state';

export interface MigrateMailStateDeps {
  logger: Logger;
  open(): { init: { run(now: Date): Promise<number> }; close(): Promise<void> };
}

// SPEC-3/R-31, DSN-1/RZ-75: chạy một lần lúc chuyển từ app cũ, trước khi đồng bộ mail bật. Chạy lại an toàn: dòng đã có giữ nguyên.
export function createMigrateMailStateCommand(deps: MigrateMailStateDeps): OpsCommand {
  return {
    name: 'migrate-mail-state',
    usage: USAGE.replace('Usage: ops-cli ', ''),
    async run(args, io: CliIo): Promise<number> {
      if (args.length !== 0) {
        io.err(USAGE);
        return EXIT_USAGE;
      }
      let handle: ReturnType<MigrateMailStateDeps['open']> | undefined;
      try {
        handle = deps.open();
        const created = await handle.init.run(new Date());
        io.out(`migrate-mail-state: ${created} dòng trạng thái đã tạo`);
        return EXIT_OK;
      } catch (error) {
        deps.logger.error({ err: error }, 'migrate-mail-state thất bại');
        io.err('migrate-mail-state: thất bại');
        return EXIT_FAILURE;
      } finally {
        await handle?.close();
      }
    },
  };
}
