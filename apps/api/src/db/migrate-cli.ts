import { MIGRATIONS_DIR, runMigrations } from './migrate';
import { createPoolFromEnv } from './pool';

export interface MigrateCliOptions {
  dir?: string;
  log?: (message: string) => void;
}

// Chạy mọi migration chưa áp dụng trên DATABASE_URL; trả mã thoát của tiến trình.
export async function runMigrateCli(
  env: Record<string, string | undefined>,
  { dir = MIGRATIONS_DIR, log = console.log }: MigrateCliOptions = {},
): Promise<number> {
  try {
    const pool = createPoolFromEnv(env);
    try {
      const applied = await runMigrations(pool, { dir });
      for (const id of applied) log(`Đã áp dụng ${id}`);
      log(applied.length === 0 ? 'Không có migration mới' : `Xong: ${applied.length} migration mới`);
      return 0;
    } finally {
      await pool.end();
    }
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (typeof require !== 'undefined' && require.main === module) {
  void runMigrateCli(process.env, { log: (message) => console.error(message) }).then((code) => process.exit(code));
}
