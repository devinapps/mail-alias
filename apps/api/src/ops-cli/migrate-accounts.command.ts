import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { normalizeAddress } from '../accounts/account.repository';
import { withTransaction } from '../db/transaction';
import type { LegacyAccount, LegacyAccountSource } from './legacy/legacy-account-source';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';

// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi hay danh sách xử lý khác rỗng, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const USAGE = 'Usage: ops-cli migrate-accounts <--prepare|--apply> [--skip-existing]';
// SPEC-1/R-20: tên hiển thị rỗng hay dài hơn 100 ký tự (cùng phép đo với ràng buộc account_display_name_length_check).
const MAX_DISPLAY_NAME = 100;

export type ProblemReason = 'duplicate_after_normalize' | 'display_name_empty' | 'display_name_too_long' | 'hub_missing' | 'alias_without_hub' | 'already_exists';
export interface MigrationProblem {
  address: string;
  reason: ProblemReason;
}

// SPEC-1/R-20, DSN-1/RZ-20: danh sách cho admin xử lý trước khi chuyển. Mỗi bản ghi xuất hiện một lần cho mỗi lý do; bản ghi trùng thì liệt kê cả hai.
export function prepareMigration(accounts: readonly LegacyAccount[], knownHubs: ReadonlySet<string>, existing: ReadonlySet<string>): MigrationProblem[] {
  const counts = new Map<string, number>();
  for (const account of accounts) counts.set(normalizeAddress(account.address), (counts.get(normalizeAddress(account.address)) ?? 0) + 1);
  const problems: MigrationProblem[] = [];
  for (const account of accounts) {
    const key = normalizeAddress(account.address);
    const name = account.displayName.trim();
    if ((counts.get(key) ?? 0) > 1) problems.push({ address: account.address, reason: 'duplicate_after_normalize' });
    if (name === '') problems.push({ address: account.address, reason: 'display_name_empty' });
    else if ([...name].length > MAX_DISPLAY_NAME) problems.push({ address: account.address, reason: 'display_name_too_long' });
    if (account.role === 'alias' && account.hubAddress === null) problems.push({ address: account.address, reason: 'alias_without_hub' });
    if (account.hubAddress !== null && !knownHubs.has(normalizeAddress(account.hubAddress))) problems.push({ address: account.address, reason: 'hub_missing' });
    if (existing.has(key)) problems.push({ address: account.address, reason: 'already_exists' });
  }
  return problems;
}

export interface MigrateAccountsDeps {
  logger: Logger;
  source: LegacyAccountSource;
  open(): { pool: Pool; close(): Promise<void> };
}

// SPEC-1/R-20, DSN-1/RZ-20: `--prepare` chỉ liệt kê; `--apply` chạy bước chuẩn bị, dừng nếu danh sách khác rỗng, rồi chép trong một giao dịch:
// băm, trạng thái và cờ đổi mật khẩu nguyên trạng, hub theo địa chỉ hub đã có; không chép phiên, security_history để trống.
export function createMigrateAccountsCommand(deps: MigrateAccountsDeps): OpsCommand {
  return {
    name: 'migrate-accounts',
    usage: USAGE.replace('Usage: ops-cli ', ''),
    async run(args, io: CliIo): Promise<number> {
      // SPEC-1/AC-44, SRC-133: `--skip-existing` bỏ qua tài khoản đã có (ví dụ alias do `migrate` chuyển trước) thay vì báo already_exists.
      const rest = args.filter((arg) => arg !== '--skip-existing');
      const skipExisting = rest.length < args.length;
      const mode = rest.length === 1 && args.length - rest.length <= 1 ? rest[0] : undefined;
      if (mode !== '--prepare' && mode !== '--apply') {
        io.err(USAGE);
        return EXIT_USAGE;
      }
      let handle: ReturnType<MigrateAccountsDeps['open']> | undefined;
      try {
        const accounts = await deps.source.list();
        handle = deps.open();
        const pool = handle.pool;
        const hubs = new Map((await pool.query<{ id: string; address: string }>('SELECT id, address FROM hub')).rows.map((hub) => [normalizeAddress(hub.address), hub.id]));
        const existing = new Set((await pool.query<{ address: string }>('SELECT address FROM account')).rows.map((account) => account.address));
        const pending = skipExisting ? accounts.filter((account) => !existing.has(normalizeAddress(account.address))) : accounts;
        const problems = prepareMigration(pending, new Set(hubs.keys()), existing);
        if (problems.length > 0) {
          io.out(`migrate-accounts: ${problems.length} mục cần admin xử lý trước khi chuyển`);
          for (const problem of problems) io.out(`${problem.reason}\t${problem.address}`);
          return EXIT_FAILURE;
        }
        if (mode === '--prepare') {
          io.out(`migrate-accounts: ${pending.length} tài khoản sẵn sàng để chuyển`);
          return EXIT_OK;
        }
        await withTransaction(pool, async (tx) => {
          for (const account of pending) {
            await tx.query(
              `INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
               VALUES ($1, $2, $3, $4, $5, 1, $6, $7)`,
              [
                normalizeAddress(account.address),
                account.displayName,
                account.role,
                account.state,
                account.passwordHash,
                account.mustChangePassword,
                account.hubAddress === null ? null : hubs.get(normalizeAddress(account.hubAddress)),
              ],
            );
          }
        });
        io.out(`migrate-accounts: đã chuyển ${pending.length} tài khoản`);
        return EXIT_OK;
      } catch (error) {
        // Không chép lỗi ra màn hình: có thể mang giá trị từ kho (địa chỉ, băm); chi tiết ở log.
        deps.logger.error({ err: error }, 'migrate-accounts lỗi');
        io.err('migrate-accounts: không chuyển được, chưa có tài khoản nào được chép; xem log');
        return EXIT_FAILURE;
      } finally {
        await handle?.close();
      }
    },
  };
}
