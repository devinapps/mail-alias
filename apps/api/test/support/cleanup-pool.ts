import type { Pool } from 'pg';
import { createPool } from '../../src/db/pool';

// Pool kết nối bằng role dọn audit thật (mailalias_audit_cleanup, chỉ SELECT và DELETE trên audit_entry): migration 0004 tạo role NOLOGIN, test cấp LOGIN và mật khẩu thử.
export async function createCleanupPool(ownerPool: Pool): Promise<{ pool: Pool; url: string }> {
  await ownerPool.query("ALTER ROLE mailalias_audit_cleanup LOGIN PASSWORD 'cleanup-test'");
  const url = new URL(process.env.DATABASE_URL!);
  url.username = 'mailalias_audit_cleanup';
  url.password = 'cleanup-test';
  return { pool: createPool(url.toString()), url: url.toString() };
}
