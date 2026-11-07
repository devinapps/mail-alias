import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkMigration } from '../../../../tools/migration-lint/check.mjs';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';
import { runPreviousReleaseQueries, seedPreviousReleaseData } from './support/previous-release-queries';

// v2 giả lập: đổi định dạng dữ liệu theo kiểu expand (cột mới có thể NULL hoặc có mặc định, bảng mới, index).
const V2_MIGRATION = `
ALTER TABLE account ADD COLUMN display_name_v2 jsonb NULL;
ALTER TABLE message_index ADD COLUMN format_version int NOT NULL DEFAULT 2;
CREATE TABLE message_index_v2_extra (hub_id uuid NOT NULL, id text NOT NULL, extra jsonb NOT NULL, PRIMARY KEY (hub_id, id));
CREATE INDEX account_display_name_v2_idx ON account (display_name_v2);
`;

// SPEC-4/R-03, DSN-1/RZ-79: bản trước (v1, mã hiện tại) đọc được schema sau migration của bản mới (v2).
describe('tương thích bản trước sau migration mới (SPEC-4/R-03, DSN-1/RZ-79)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'previous-release-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql'))) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    writeFileSync(join(dir, '9999_v2_format.sql'), V2_MIGRATION);
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  it('SPEC-4/AC-11: v2 đổi định dạng dữ liệu rồi rollback về v1: v1 đọc được dữ liệu hiện có, đăng nhập và mở Inbox không lỗi', async () => {
    // Migration của v2 qua kiểm tĩnh expand-contract.
    expect(checkMigration(V2_MIGRATION)).toEqual([]);
    await runMigrations(pool, { dir });

    const seeded = await seedPreviousReleaseData(pool);
    // v2 ghi dữ liệu theo định dạng mới khi đang live.
    await pool.query(`UPDATE account SET display_name_v2 = '{"given":"Ten"}'::jsonb WHERE id = $1`, [seeded.aliasId]);
    await pool.query(`INSERT INTO message_index_v2_extra (hub_id, id, extra) VALUES ($1, $2, '{"v":2}'::jsonb)`, [seeded.hubId, seeded.messageId]);

    // Rollback về v1: chạy bộ truy vấn của v1 trên schema và dữ liệu đó.
    const result = await runPreviousReleaseQueries(pool, seeded);
    expect(result.loginAccountId).toBe(seeded.aliasId);
    expect(result.sessionAccountId).toBe(seeded.aliasId);
    expect(result.inboxThreadIds).toEqual([seeded.threadId]);
  });

  it('SPEC-4/AC-11: migration đổi tên cột bị từ chối', () => {
    expect(checkMigration('ALTER TABLE account RENAME COLUMN address TO email;').map((v: { rule: string }) => v.rule)).toEqual(['RENAME']);
  });
});
