"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runMigrateCli = runMigrateCli;
const migrate_1 = require("./migrate");
const pool_1 = require("./pool");
// Chạy mọi migration chưa áp dụng trên DATABASE_URL; trả mã thoát của tiến trình.
async function runMigrateCli(env, { dir = migrate_1.MIGRATIONS_DIR, log = console.log } = {}) {
    try {
        const pool = (0, pool_1.createPoolFromEnv)(env);
        try {
            const applied = await (0, migrate_1.runMigrations)(pool, { dir });
            for (const id of applied)
                log(`Đã áp dụng ${id}`);
            log(applied.length === 0 ? 'Không có migration mới' : `Xong: ${applied.length} migration mới`);
            return 0;
        }
        finally {
            await pool.end();
        }
    }
    catch (error) {
        log(error instanceof Error ? error.message : String(error));
        return 1;
    }
}
if (typeof require !== 'undefined' && require.main === module) {
    void runMigrateCli(process.env, { log: (message) => console.error(message) }).then((code) => process.exit(code));
}
