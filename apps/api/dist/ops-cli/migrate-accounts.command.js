"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareMigration = prepareMigration;
exports.createMigrateAccountsCommand = createMigrateAccountsCommand;
const account_repository_1 = require("../accounts/account.repository");
const transaction_1 = require("../db/transaction");
// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi hay danh sách xử lý khác rỗng, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const USAGE = 'Usage: ops-cli migrate-accounts <--prepare|--apply>';
// SPEC-1/R-20: tên hiển thị rỗng hay dài hơn 100 ký tự (cùng phép đo với ràng buộc account_display_name_length_check).
const MAX_DISPLAY_NAME = 100;
// SPEC-1/R-20, DSN-1/RZ-20: danh sách cho admin xử lý trước khi chuyển. Mỗi bản ghi xuất hiện một lần cho mỗi lý do; bản ghi trùng thì liệt kê cả hai.
function prepareMigration(accounts, knownHubs, existing) {
    const counts = new Map();
    for (const account of accounts)
        counts.set((0, account_repository_1.normalizeAddress)(account.address), (counts.get((0, account_repository_1.normalizeAddress)(account.address)) ?? 0) + 1);
    const problems = [];
    for (const account of accounts) {
        const key = (0, account_repository_1.normalizeAddress)(account.address);
        const name = account.displayName.trim();
        if ((counts.get(key) ?? 0) > 1)
            problems.push({ address: account.address, reason: 'duplicate_after_normalize' });
        if (name === '')
            problems.push({ address: account.address, reason: 'display_name_empty' });
        else if ([...name].length > MAX_DISPLAY_NAME)
            problems.push({ address: account.address, reason: 'display_name_too_long' });
        if (account.role === 'alias' && account.hubAddress === null)
            problems.push({ address: account.address, reason: 'alias_without_hub' });
        if (account.hubAddress !== null && !knownHubs.has((0, account_repository_1.normalizeAddress)(account.hubAddress)))
            problems.push({ address: account.address, reason: 'hub_missing' });
        if (existing.has(key))
            problems.push({ address: account.address, reason: 'already_exists' });
    }
    return problems;
}
// SPEC-1/R-20, DSN-1/RZ-20: `--prepare` chỉ liệt kê; `--apply` chạy bước chuẩn bị, dừng nếu danh sách khác rỗng, rồi chép trong một giao dịch:
// băm, trạng thái và cờ đổi mật khẩu nguyên trạng, hub theo địa chỉ hub đã có; không chép phiên, security_history để trống.
function createMigrateAccountsCommand(deps) {
    return {
        name: 'migrate-accounts',
        usage: USAGE.replace('Usage: ops-cli ', ''),
        async run(args, io) {
            const mode = args.length === 1 ? args[0] : undefined;
            if (mode !== '--prepare' && mode !== '--apply') {
                io.err(USAGE);
                return EXIT_USAGE;
            }
            let handle;
            try {
                const accounts = await deps.source.list();
                handle = deps.open();
                const pool = handle.pool;
                const hubs = new Map((await pool.query('SELECT id, address FROM hub')).rows.map((hub) => [(0, account_repository_1.normalizeAddress)(hub.address), hub.id]));
                const existing = new Set((await pool.query('SELECT address FROM account')).rows.map((account) => account.address));
                const problems = prepareMigration(accounts, new Set(hubs.keys()), existing);
                if (problems.length > 0) {
                    io.out(`migrate-accounts: ${problems.length} mục cần admin xử lý trước khi chuyển`);
                    for (const problem of problems)
                        io.out(`${problem.reason}\t${problem.address}`);
                    return EXIT_FAILURE;
                }
                if (mode === '--prepare') {
                    io.out(`migrate-accounts: ${accounts.length} tài khoản sẵn sàng để chuyển`);
                    return EXIT_OK;
                }
                await (0, transaction_1.withTransaction)(pool, async (tx) => {
                    for (const account of accounts) {
                        await tx.query(`INSERT INTO account (address, display_name, role, state, password_hash, password_version, must_change_password, hub_id)
               VALUES ($1, $2, $3, $4, $5, 1, $6, $7)`, [
                            (0, account_repository_1.normalizeAddress)(account.address),
                            account.displayName,
                            account.role,
                            account.state,
                            account.passwordHash,
                            account.mustChangePassword,
                            account.hubAddress === null ? null : hubs.get((0, account_repository_1.normalizeAddress)(account.hubAddress)),
                        ]);
                    }
                });
                io.out(`migrate-accounts: đã chuyển ${accounts.length} tài khoản`);
                return EXIT_OK;
            }
            catch (error) {
                // Không chép lỗi ra màn hình: có thể mang giá trị từ kho (địa chỉ, băm); chi tiết ở log.
                deps.logger.error({ err: error }, 'migrate-accounts lỗi');
                io.err('migrate-accounts: không chuyển được, chưa có tài khoản nào được chép; xem log');
                return EXIT_FAILURE;
            }
            finally {
                await handle?.close();
            }
        },
    };
}
