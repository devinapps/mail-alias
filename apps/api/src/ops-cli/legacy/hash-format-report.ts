import type { CliIo, OpsCommand } from '../main';
import type { LegacyAccount, LegacyAccountSource } from './legacy-account-source';

export interface HashFormatCount {
  format: string;
  count: number;
}

// Tiền tố và cost của băm bcrypt (`$2a$`, `$2b$`, `$2y$`), hay Argon2id; không in chính chuỗi băm.
function formatOf(hash: string): string {
  if (hash === '') return 'thiếu';
  const bcrypt = /^\$(2[aby])\$(\d{2})\$/.exec(hash);
  if (bcrypt) return `bcrypt $${bcrypt[1]}$ cost ${Number(bcrypt[2])}`;
  if (hash.startsWith('$argon2id$')) return 'argon2id';
  return 'không nhận ra';
}

// SPEC-1/ASM-01: thống kê định dạng băm thật trước khi chuyển, để kiểm mọi băm xác minh được trong app mới. Thứ tự theo lần gặp đầu tiên.
export function hashFormatReport(accounts: readonly LegacyAccount[]): HashFormatCount[] {
  const counts = new Map<string, number>();
  for (const account of accounts) {
    const format = formatOf(account.passwordHash);
    counts.set(format, (counts.get(format) ?? 0) + 1);
  }
  return [...counts].map(([format, count]) => ({ format, count }));
}

export function createHashFormatReportCommand(deps: { source: LegacyAccountSource }): OpsCommand {
  return {
    name: 'hash-format-report',
    usage: 'hash-format-report',
    async run(args, io: CliIo): Promise<number> {
      if (args.length > 0) {
        io.err('Usage: ops-cli hash-format-report');
        return 2;
      }
      for (const { format, count } of hashFormatReport(await deps.source.list())) io.out(`${format}: ${count}`);
      return 0;
    },
  };
}
